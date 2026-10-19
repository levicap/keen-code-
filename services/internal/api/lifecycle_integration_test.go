//go:build integration

package api_test

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"keen/internal/lifecycle"
	"keen/internal/objstore"
)

// seedEverything puts data for a site in every ClickHouse table and in the
// Postgres tables that hold site data, and returns how many rows each CH table got.
func seedEverything(t *testing.T, e *env, u *user, site map[string]any) {
	t.Helper()
	ctx := context.Background()
	siteID := uuid.MustParse(site["id"].(string))
	publicID := site["public_id"].(string)
	domain := site["domains"].([]any)[0].(string)
	base := "/api/v1/sites/" + siteID.String()

	in := e.collector(fixedGeo{})
	for i := range 6 {
		in.send("https://"+domain, fmt.Sprintf("192.0.2.%d", i+1), `{"s":"`+publicID+`","p":"/pricing","r":"www.google.com"}`)
	}
	in.flush()

	now := time.Now().UTC()
	exec := func(sql string, args ...any) {
		b, err := e.ch.PrepareBatch(ctx, sql)
		if err != nil {
			t.Fatal(err)
		}
		if err := b.Append(args...); err != nil {
			t.Fatal(err)
		}
		if err := b.Send(); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO revenue_events (site_id, ts, stripe_object_id, type, amount_minor, currency, customer_ref, subscription_ref, product_id, product_name, version)`,
		siteID, now, "ch_1", "payment", int64(4900), "EUR", "cref", "", "", "", uint64(1))
	exec(`INSERT INTO customer_attribution (site_id, customer_ref, session_id, visitor_id, touched_at, source, medium, campaign, referrer_domain, landing_page, country, region, device_type, model, version)`,
		siteID, "cref", uint64(1), uint64(1), now, "Google", "organic", "", "google.com", "/pricing", "DE", "", "desktop", "first_touch", uint64(1))
	exec(`INSERT INTO subscriptions (site_id, subscription_ref, customer_ref, status, mrr_minor, currency, started_at, ended_at, version)`,
		siteID, "sref", "cref", "active", int64(4900), "EUR", now, nil, uint64(1))
	lcp := float32(1800)
	exec(`INSERT INTO web_vitals (site_id, ts, session_id, pathname, device_type, country, lcp, inp, cls, fcp, ttfb)`,
		siteID, now, uint64(1), "/pricing", "desktop", "DE", &lcp, nil, nil, nil, nil)
	exec(`INSERT INTO bot_requests (site_id, ts, pathname, crawler, category, verified, requests)`,
		siteID, now.Truncate(time.Minute), "/pricing", "GPTBot", "ai_training", uint8(0), uint64(6))

	for _, q := range []string{
		`INSERT INTO insights (id, site_id, organization_id, kind, dedupe_key, severity, title, body, evidence, period_start, period_end)
			VALUES (gen_random_uuid(), $1, $2, 'test', 'k', 'info', 'T', 'B', '{}', now(), now())`,
		`INSERT INTO ai_conversations (id, site_id, organization_id, user_id, title) VALUES (gen_random_uuid(), $1, $2, NULL, 'Q')`,
		`INSERT INTO attribution_links (site_id, organization_id, customer_ref, session_id, visitor_id, touched_at) VALUES ($1, $2, 'cref', 1, 1, now())`,
	} {
		if _, err := e.pool.Exec(ctx, q, siteID, u.OrgID); err != nil {
			t.Fatal(err)
		}
	}
	u.must(http.StatusCreated, "POST", base+"/goals", map[string]string{"name": "Pricing", "kind": "page", "match": "/pricing"})
	u.must(http.StatusCreated, "POST", base+"/api-keys", map[string]string{"name": "Backend"})
	for _, table := range []string{"events", "stats_hourly", "web_vitals", "revenue_events", "customer_attribution", "subscriptions", "bot_requests"} {
		if n := chCount(t, e, table, siteID); n == 0 {
			t.Fatalf("seeding left %s empty", table)
		}
	}
}

func chCount(t *testing.T, e *env, table string, siteID uuid.UUID) uint64 {
	t.Helper()
	var n uint64
	if err := e.ch.QueryRow(context.Background(), "SELECT count() FROM "+table+" WHERE site_id = ?", siteID).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func pgCount(t *testing.T, e *env, sql string, args ...any) int {
	t.Helper()
	var n int
	if err := e.pool.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func waitDeletion(t *testing.T, e *env, id string) {
	t.Helper()
	eventually(t, "deletion "+id+" done", func() (bool, string) {
		var status, lastErr string
		_ = e.pool.QueryRow(context.Background(), `SELECT status, last_error FROM deletion_requests WHERE id = $1`, id).Scan(&status, &lastErr)
		return status == "done", status + " " + lastErr
	})
}

func exportFor(t *testing.T, e *env, u *user, base string) (string, map[string][]byte) {
	t.Helper()
	id := u.must(http.StatusAccepted, "POST", base+"/exports", nil).Body["id"].(string)
	eventually(t, "export ready", func() (bool, string) {
		r := u.do("GET", base+"/exports", nil)
		for _, x := range r.Body["exports"].([]any) {
			if m := x.(map[string]any); m["id"] == id {
				return m["status"] == "ready", r.Raw
			}
		}
		return false, r.Raw
	})
	r := u.do("GET", base+"/exports/"+id+"/download", nil)
	if r.Status != http.StatusOK {
		t.Fatalf("download: %d %s", r.Status, r.Raw)
	}
	zr, err := zip.NewReader(bytes.NewReader([]byte(r.Raw)), int64(len(r.Raw)))
	if err != nil {
		t.Fatalf("export is not a zip: %v", err)
	}
	files := map[string][]byte{}
	for _, f := range zr.File {
		rc, _ := f.Open()
		files[f.Name], _ = io.ReadAll(rc)
		rc.Close()
	}
	return id, files
}

func TestExport(t *testing.T) {
	e := newEnv(t)
	e.startWorker()
	u := e.signup("export@example.com")
	site := u.createSite("export.example")
	base := "/api/v1/sites/" + site["id"].(string)
	seedEverything(t, e, u, site)

	id, files := exportFor(t, e, u, base)
	for _, name := range []string{"README.txt", "events.csv", "web_vitals.csv", "daily_stats.csv", "revenue_events.csv",
		"customer_attribution.csv", "subscriptions.csv", "bot_requests.csv", "site.json", "insights.json"} {
		if _, ok := files[name]; !ok {
			t.Errorf("export lacks %s", name)
		}
	}
	events := string(files["events.csv"])
	if lines := strings.Count(events, "\n"); lines != 7 || !strings.HasPrefix(events, "ts,event_id,name,visitor_id") || !strings.Contains(events, "/pricing") {
		t.Fatalf("events.csv (%d lines):\n%s", lines, events)
	}
	if strings.Contains(events, site["id"].(string)) {
		t.Error("events.csv repeats the internal site id")
	}
	if !strings.Contains(string(files["revenue_events.csv"]), "4900") || !strings.Contains(string(files["site.json"]), `"Pricing"`) {
		t.Fatalf("revenue or site config missing:\n%s\n%s", files["revenue_events.csv"], files["site.json"])
	}
	var sitejson map[string]any
	if err := json.Unmarshal(files["site.json"], &sitejson); err != nil {
		t.Fatal(err)
	}

	// Only one export at a time; downloads are audited.
	if n := pgCount(t, e, `SELECT count(*) FROM audit_log WHERE action = 'export.download'`); n != 1 {
		t.Fatalf("%d download audit entries", n)
	}
	// Expired exports are deleted and can no longer be downloaded.
	if _, err := e.pool.Exec(context.Background(), `UPDATE exports SET expires_at = now() - interval '1 minute' WHERE id = $1`, id); err != nil {
		t.Fatal(err)
	}
	u.must(http.StatusNotFound, "GET", base+"/exports/"+id+"/download", nil)
	ex := &lifecycle.Exporter{Pool: e.pool, Store: e.objects(), Now: time.Now}
	if n, err := ex.ExpireExports(context.Background()); err != nil || n != 1 {
		t.Fatalf("expire: %d %v", n, err)
	}
	orgID := uuid.MustParse(u.OrgID)
	if _, _, err := e.objects().Get(context.Background(), lifecycle.ExportPrefix(orgID, uuid.MustParse(site["id"].(string)))+id+".zip"); !errors.Is(err, objstore.ErrNotFound) {
		t.Fatalf("expired export file still stored: %v", err)
	}
}

// TestSiteDeletionPurgesEverything is the deletion guarantee: after a site
// is deleted, no store holds anything about it.
func TestSiteDeletionPurgesEverything(t *testing.T) {
	e := newEnv(t)
	e.startWorker()
	u := e.signup("delete@example.com")
	site := u.createSite("delete.example")
	keep := u.createSite("keep.example") // another site in the same org must be untouched
	siteID := uuid.MustParse(site["id"].(string))
	base := "/api/v1/sites/" + siteID.String()
	seedEverything(t, e, u, site)
	seedEverything(t, e, u, keep)
	u.must(http.StatusOK, "PUT", base+"/stripe", map[string]string{"api_key": "rk_test_deletekey12345"})
	exportID, _ := exportFor(t, e, u, base)
	exportKey := lifecycle.ExportPrefix(uuid.MustParse(u.OrgID), siteID) + exportID + ".zip"
	if r, _, err := e.objects().Get(context.Background(), exportKey); err != nil {
		t.Fatalf("export not stored at %s: %v", exportKey, err)
	} else {
		r.Close()
	}

	u.must(http.StatusUnprocessableEntity, "DELETE", base, map[string]string{"confirm": "wrong name"})
	id := u.must(http.StatusAccepted, "DELETE", base, map[string]string{"confirm": "delete.example"}).Body["request_id"].(string)
	// Hidden at once, before the purge finishes.
	u.must(http.StatusNotFound, "GET", base, nil)
	waitDeletion(t, e, id)

	for _, table := range []string{"events", "stats_hourly", "web_vitals", "revenue_events", "customer_attribution", "subscriptions", "bot_requests"} {
		if n := chCount(t, e, table, siteID); n != 0 {
			t.Errorf("%d rows remain in ClickHouse %s", n, table)
		}
		if n := chCount(t, e, table, uuid.MustParse(keep["id"].(string))); n == 0 {
			t.Errorf("other site's %s was deleted", table)
		}
	}
	for _, table := range []string{"sites", "site_domains", "site_keys", "stripe_connections", "attribution_links", "goals",
		"insights", "ai_conversations", "exports", "api_keys"} {
		col := "site_id"
		if table == "sites" {
			col = "id"
		}
		if n := pgCount(t, e, "SELECT count(*) FROM "+table+" WHERE "+col+" = $1", siteID); n != 0 {
			t.Errorf("%d rows remain in Postgres %s", n, table)
		}
	}
	if len(e.stripe.deletedWebhooks()) == 0 {
		t.Error("Stripe webhook endpoint not removed")
	}
	if _, _, err := e.objects().Get(context.Background(), exportKey); !errors.Is(err, objstore.ErrNotFound) {
		t.Errorf("export file remains: %v", err)
	}
	if n := pgCount(t, e, `SELECT count(*) FROM audit_log WHERE action IN ('deletion.request', 'deletion.complete') AND target_id = $1`, siteID.String()); n != 2 {
		t.Errorf("%d deletion audit entries, want 2", n)
	}
	// A collector that reloads no longer knows the site.
	in := e.collector(fixedGeo{})
	in.send("https://delete.example", "192.0.2.50", `{"s":"`+site["public_id"].(string)+`","p":"/"}`)
	in.flush()
	if n := chCount(t, e, "events", siteID); n != 0 {
		t.Fatalf("deleted site accepted %d events", n)
	}
}

func TestSiteDataDeletionKeepsTheSite(t *testing.T) {
	e := newEnv(t)
	e.startWorker()
	u := e.signup("purge@example.com")
	site := u.createSite("purge.example")
	siteID := uuid.MustParse(site["id"].(string))
	base := "/api/v1/sites/" + siteID.String()
	seedEverything(t, e, u, site)

	id := u.must(http.StatusAccepted, "POST", base+"/data/delete", map[string]string{"confirm": "purge.example"}).Body["request_id"].(string)
	waitDeletion(t, e, id)
	for _, table := range []string{"events", "stats_hourly", "web_vitals", "revenue_events", "customer_attribution", "subscriptions", "bot_requests"} {
		if n := chCount(t, e, table, siteID); n != 0 {
			t.Errorf("%d rows remain in %s", n, table)
		}
	}
	for _, table := range []string{"insights", "ai_conversations", "attribution_links"} {
		if n := pgCount(t, e, "SELECT count(*) FROM "+table+" WHERE site_id = $1", siteID); n != 0 {
			t.Errorf("%d rows remain in %s", n, table)
		}
	}
	// Settings, goals and keys stay; the site keeps collecting.
	u.must(http.StatusOK, "GET", base, nil)
	if n := len(u.must(http.StatusOK, "GET", base+"/goals", nil).Body["goals"].([]any)); n != 1 {
		t.Fatalf("goals: %d", n)
	}
	in := e.collector(fixedGeo{})
	in.send("https://purge.example", "192.0.2.60", `{"s":"`+site["public_id"].(string)+`","p":"/"}`)
	in.flush()
	if n := chCount(t, e, "events", siteID); n != 1 {
		t.Fatalf("site stopped collecting after a data purge: %d events", n)
	}
}

func TestOrgAndAccountDeletion(t *testing.T) {
	e := newEnv(t)
	e.startWorker()
	owner := e.signup("orgowner@example.com")
	site := owner.createSite("org.example")
	seedEverything(t, e, owner, site)
	orgID := owner.OrgID

	// A viewer joins; the owner can't delete their account while the org depends on them.
	owner.must(http.StatusCreated, "POST", "/api/v1/orgs/"+orgID+"/invitations", map[string]string{"email": "member@example.com", "role": "viewer"})
	member := e.client()
	member.must(http.StatusOK, "POST", "/api/v1/invitations/accept", map[string]string{"token": e.lastToken("member@example.com"), "password": "member password"})
	owner.must(http.StatusUnprocessableEntity, "DELETE", "/api/v1/auth/me", map[string]string{"password": "not my password"})
	if r := owner.do("DELETE", "/api/v1/auth/me", map[string]string{"password": "a long password 1"}); r.Status != http.StatusConflict {
		t.Fatalf("sole owner deleted their account: %d %s", r.Status, r.Raw)
	}

	// Only owners can delete the organization.
	member.must(http.StatusForbidden, "DELETE", "/api/v1/orgs/"+orgID, map[string]string{"confirm": "x"})
	var orgName string
	_ = e.pool.QueryRow(context.Background(), `SELECT name FROM organizations WHERE id = $1`, orgID).Scan(&orgName)
	id := owner.must(http.StatusAccepted, "DELETE", "/api/v1/orgs/"+orgID, map[string]string{"confirm": orgName}).Body["request_id"].(string)
	// Gone for everyone at once.
	member.must(http.StatusNotFound, "GET", "/api/v1/orgs/"+orgID, nil)
	member.must(http.StatusNotFound, "GET", "/api/v1/sites/"+site["id"].(string), nil)
	for _, o := range member.must(http.StatusOK, "GET", "/api/v1/orgs", nil).Body["organizations"].([]any) {
		if o.(map[string]any)["id"] == orgID {
			t.Fatal("deleted org still listed")
		}
	}
	waitDeletion(t, e, id)
	if n := pgCount(t, e, `SELECT count(*) FROM organizations WHERE id = $1`, orgID); n != 0 {
		t.Fatal("organization row remains")
	}
	if n := chCount(t, e, "events", uuid.MustParse(site["id"].(string))); n != 0 {
		t.Fatalf("%d events remain", n)
	}
	// The request row is the lasting record of the deletion.
	if n := pgCount(t, e, `SELECT count(*) FROM deletion_requests WHERE organization_id = $1 AND status = 'done'`, orgID); n != 1 {
		t.Fatal("deletion record missing")
	}

	// With no org depending on them, the owner can delete their account; their
	// personal workspace (sole member) is deleted with it.
	owner.must(http.StatusNoContent, "DELETE", "/api/v1/auth/me", map[string]string{"password": "a long password 1"})
	if n := pgCount(t, e, `SELECT count(*) FROM users WHERE email = 'orgowner@example.com'`); n != 0 {
		t.Fatal("user remains")
	}
	owner.must(http.StatusUnauthorized, "GET", "/api/v1/auth/me", nil)
	eventually(t, "account's workspaces deleted", func() (bool, string) {
		n := pgCount(t, e, `SELECT count(*) FROM deletion_requests WHERE requested_by = $1 AND status <> 'done'`, uuid.MustParse(owner.ID))
		return n == 0, fmt.Sprint(n, " pending")
	})
}

func TestRetention(t *testing.T) {
	e := newEnv(t)
	u := e.signup("retention@example.com")
	site := u.createSite("retention.example")
	siteID := uuid.MustParse(site["id"].(string))
	u.must(http.StatusOK, "PATCH", "/api/v1/sites/"+siteID.String(), map[string]any{"raw_retention_days": 30, "agg_retention_months": 12})
	seedDailyVisitors(t, e, siteID, func(int) int { return 2 }) // days 1..29 ago
	old := time.Now().UTC().AddDate(0, 0, -45)
	b, _ := e.ch.PrepareBatch(context.Background(), `INSERT INTO events (site_id, ts, event_id, name, visitor_id, session_id, pathname, props,
		source, medium, campaign, referrer_domain, landing_page, country, region, device_type, browser, os)`)
	_ = b.Append(siteID, old, uuid.New(), "pageview", uint64(9), uint64(9), "/old", map[string]string{}, "", "", "", "", "/old", "", "", "", "", "")
	if err := b.Send(); err != nil {
		t.Fatal(err)
	}
	before := chCount(t, e, "events", siteID)
	hourlyBefore := chCount(t, e, "stats_hourly", siteID)
	botBatch, err := e.ch.PrepareBatch(context.Background(), `INSERT INTO bot_requests (site_id, ts, pathname, crawler, category, verified, requests)`)
	if err != nil {
		t.Fatal(err)
	}
	for _, ts := range []time.Time{old, time.Now().UTC().AddDate(0, -13, 0)} {
		if err := botBatch.Append(siteID, ts.Truncate(time.Minute), "/", "GPTBot", "ai_training", uint8(0), uint64(6)); err != nil {
			t.Fatal(err)
		}
	}
	if err := botBatch.Send(); err != nil {
		t.Fatal(err)
	}

	r := &lifecycle.Retention{Pool: e.pool, CH: e.ch, Now: time.Now}
	if _, err := r.Run(context.Background()); err != nil {
		t.Fatal(err)
	}
	if after := chCount(t, e, "events", siteID); after != before-1 {
		t.Fatalf("events %d → %d, want exactly the 45-day-old one removed", before, after)
	}
	// Aggregates of old days are kept for the (longer) aggregate period.
	if got := chCount(t, e, "stats_hourly", siteID); got != hourlyBefore {
		t.Fatalf("hourly aggregates %d → %d", hourlyBefore, got)
	}
	if got := chCount(t, e, "bot_requests", siteID); got != 1 {
		t.Fatalf("bot aggregates should retain the 45-day row but delete the 13-month row; got %d", got)
	}
	// A second run finds nothing to do.
	if n, err := r.Run(context.Background()); err != nil || n != 0 {
		t.Fatalf("second run issued %d deletes (%v)", n, err)
	}
}

func TestServerSideEvents(t *testing.T) {
	e := newEnv(t)
	u := e.signup("server@example.com")
	site := u.createSite("server.example")
	siteID := uuid.MustParse(site["id"].(string))
	publicID := site["public_id"].(string)
	base := "/api/v1/sites/" + siteID.String()
	created := u.must(http.StatusCreated, "POST", base+"/api-keys", map[string]string{"name": "Backend"}).Body
	secret := created["secret"].(string)
	keyID := created["key"].(map[string]any)["id"].(string)
	if list := u.must(http.StatusOK, "GET", base+"/api-keys", nil).Raw; strings.Contains(list, secret) {
		t.Fatal("key listing reveals the secret")
	}

	in := e.collector(fixedGeo{})
	in.send("https://server.example", "192.0.2.9", `{"s":"`+publicID+`","p":"/pricing","r":"reddit.com"}`)
	ref := in.getRef("https://server.example", "192.0.2.9", `{"s":"`+publicID+`","p":"/pricing"}`)

	post := func(key, origin, body string) int {
		req, _ := http.NewRequest("POST", in.srv.URL+"/api/v1/events", strings.NewReader(body))
		if key != "" {
			req.Header.Set("Authorization", "Bearer "+key)
		}
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res.StatusCode
	}
	ev := `{"name":"trial_started","ref":"` + ref + `","props":{"plan":"pro"}}`
	for name, c := range map[string]struct {
		key, origin, body string
		want              int
	}{
		"no key":       {"", "", ev, 401},
		"wrong key":    {"keen_sk_" + strings.Repeat("a", 52), "", ev, 401},
		"from browser": {secret, "https://server.example", ev, 403},
		"pageview":     {secret, "", `{"name":"pageview","ref":"` + ref + `"}`, 422},
		"forged ref":   {secret, "", `{"name":"x","ref":"abc"}`, 422},
		"valid":        {secret, "", ev, 202},
	} {
		if got := post(c.key, c.origin, c.body); got != c.want {
			t.Errorf("%s: status %d, want %d", name, got, c.want)
		}
	}
	in.flush()
	var source, landing, path string
	if err := e.ch.QueryRow(context.Background(), `SELECT source, landing_page, pathname FROM events WHERE site_id = ? AND name = 'trial_started'`, siteID).
		Scan(&source, &landing, &path); err != nil {
		t.Fatal(err)
	}
	if source != "Reddit" || landing != "/pricing" {
		t.Fatalf("server event not joined to the visit: source=%q landing=%q", source, landing)
	}

	// A ref from another site is rejected even with a valid key.
	other := u.createSite("other.example")
	in2 := e.collector(fixedGeo{})
	otherRef := in2.getRef("https://other.example", "192.0.2.10", `{"s":"`+other["public_id"].(string)+`","p":"/"}`)
	if got := post(secret, "", `{"name":"x","ref":"`+otherRef+`"}`); got != 422 {
		t.Fatalf("cross-site ref: %d", got)
	}

	// After revocation the key stops working once collectors reload.
	u.must(http.StatusNoContent, "DELETE", base+"/api-keys/"+keyID, nil)
	in3 := e.collector(fixedGeo{})
	req, _ := http.NewRequest("POST", in3.srv.URL+"/api/v1/events", strings.NewReader(ev))
	req.Header.Set("Authorization", "Bearer "+secret)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != 401 {
		t.Fatalf("revoked key: %d", res.StatusCode)
	}
}

func TestAuditLog(t *testing.T) {
	e := newEnv(t)
	u := e.signup("audit@example.com")
	site := u.createSite("audit.example")
	u.must(http.StatusCreated, "POST", "/api/v1/sites/"+site["id"].(string)+"/api-keys", map[string]string{"name": "CI"})
	entries := u.must(http.StatusOK, "GET", "/api/v1/orgs/"+u.OrgID+"/audit-log", nil).Body["entries"].([]any)
	if len(entries) < 3 {
		t.Fatalf("entries: %v", entries)
	}
	first := entries[0].(map[string]any)
	if first["action"] != "api_key.create" || first["actor_email"] != "audit@example.com" {
		t.Fatalf("newest entry: %v", first)
	}
	// Paging.
	older := u.must(http.StatusOK, "GET", fmt.Sprintf("/api/v1/orgs/%s/audit-log?before=%v&limit=1", u.OrgID, first["id"]), nil).Body["entries"].([]any)
	if len(older) != 1 || older[0].(map[string]any)["id"] == first["id"] {
		t.Fatalf("paging: %v", older)
	}
	if strings.Contains(fmt.Sprint(entries), "192.0.2") {
		t.Fatal("audit log contains an IP address")
	}
}
