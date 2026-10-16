//go:build integration

package api_test

import (
	"bytes"
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"keen/internal/api"
	"keen/internal/stripe"
)

func postWebhook(t *testing.T, e *env, path string, payload []byte, signature string) int {
	t.Helper()
	req, _ := http.NewRequest("POST", e.srv.URL+path, bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	if signature != "" {
		req.Header.Set("Stripe-Signature", signature)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	return res.StatusCode
}

func TestSignupLoginLogout(t *testing.T) {
	e := newEnv(t)
	u := e.signup("alice@example.com")

	me := u.must(http.StatusOK, "GET", "/api/v1/auth/me", nil)
	if me.Body["user"].(map[string]any)["email"] != "alice@example.com" {
		t.Fatalf("unexpected me: %s", me.Raw)
	}
	u.must(http.StatusNoContent, "POST", "/api/v1/auth/logout", nil)
	u.must(http.StatusUnauthorized, "GET", "/api/v1/auth/me", nil)

	// Wrong password and unknown account give the same answer.
	c := e.client()
	bad := c.must(http.StatusUnauthorized, "POST", "/api/v1/auth/login", map[string]string{"email": "alice@example.com", "password": "wrong password!"})
	unknown := c.must(http.StatusUnauthorized, "POST", "/api/v1/auth/login", map[string]string{"email": "nobody@example.com", "password": "wrong password!"})
	if bad.Raw != unknown.Raw {
		t.Fatalf("login errors differ for unknown account: %q vs %q", bad.Raw, unknown.Raw)
	}
	c.must(http.StatusOK, "POST", "/api/v1/auth/login", map[string]string{"email": "Alice@Example.com", "password": "a long password 1"})
	c.must(http.StatusOK, "GET", "/api/v1/auth/me", nil)
}

func TestSignupDoesNotRevealExistingAccounts(t *testing.T) {
	e := newEnv(t)
	e.signup("bob@example.com")
	c := e.client()
	r := c.must(http.StatusAccepted, "POST", "/api/v1/auth/signup", map[string]any{"email": "bob@example.com", "accepted_terms": true, "birth_date": "1990-01-15"})
	if r.Body["status"] != "check_email" {
		t.Fatalf("unexpected body %s", r.Raw)
	}
	if subj := e.lastSubject("bob@example.com"); !strings.Contains(subj, "already have") {
		t.Fatalf("existing account should get an 'already have an account' email, got %q", subj)
	}
}

func TestSignupTokenIsSingleUse(t *testing.T) {
	e := newEnv(t)
	c := e.client()
	c.must(http.StatusAccepted, "POST", "/api/v1/auth/signup", map[string]any{"email": "carol@example.com", "accepted_terms": true, "birth_date": "1990-01-15"})
	tok := e.lastToken("carol@example.com")
	// A too-short password must not burn the token.
	c.must(http.StatusUnprocessableEntity, "POST", "/api/v1/auth/signup/complete", map[string]string{"token": tok, "password": "short"})
	c.must(http.StatusCreated, "POST", "/api/v1/auth/signup/complete", map[string]string{"token": tok, "password": "a long password 1"})
	e.client().must(http.StatusBadRequest, "POST", "/api/v1/auth/signup/complete", map[string]string{"token": tok, "password": "a long password 2"})
}

func TestPasswordResetRevokesSessions(t *testing.T) {
	e := newEnv(t)
	u := e.signup("dan@example.com")
	other := e.client()
	other.must(http.StatusOK, "POST", "/api/v1/auth/login", map[string]string{"email": "dan@example.com", "password": "a long password 1"})

	anon := e.client()
	anon.must(http.StatusAccepted, "POST", "/api/v1/auth/password/forgot", map[string]string{"email": "dan@example.com"})
	anon.must(http.StatusAccepted, "POST", "/api/v1/auth/password/forgot", map[string]string{"email": "ghost@example.com"})
	anon.must(http.StatusOK, "POST", "/api/v1/auth/password/reset", map[string]string{"token": e.lastToken("dan@example.com"), "password": "a brand new password"})

	u.must(http.StatusUnauthorized, "GET", "/api/v1/auth/me", nil)
	other.must(http.StatusUnauthorized, "GET", "/api/v1/auth/me", nil)
	anon.must(http.StatusOK, "GET", "/api/v1/auth/me", nil)
	e.client().must(http.StatusOK, "POST", "/api/v1/auth/login", map[string]string{"email": "dan@example.com", "password": "a brand new password"})
}

func TestCSRFProtection(t *testing.T) {
	e := newEnv(t)
	u := e.signup("erin@example.com")

	saved := u.csrf
	u.csrf = ""
	u.must(http.StatusForbidden, "POST", "/api/v1/orgs", map[string]string{"name": "No token"})
	u.csrf = "forged"
	u.must(http.StatusForbidden, "POST", "/api/v1/orgs", map[string]string{"name": "Bad token"})
	u.csrf = saved
	u.must(http.StatusCreated, "POST", "/api/v1/orgs", map[string]string{"name": "Good token"})

	// The login page has no token for a leftover session cookie; signing in
	// must still work (it doesn't act on the old session).
	u.csrf = ""
	u.must(http.StatusOK, "POST", "/api/v1/auth/login", map[string]string{"email": "erin@example.com", "password": "a long password 1"})
	u.csrf = ""
	u.must(http.StatusForbidden, "POST", "/api/v1/orgs", map[string]string{"name": "Still needs a token"})

	// A foreign Origin is rejected even with a valid token.
	req, _ := http.NewRequest("POST", e.srv.URL+"/api/v1/orgs", strings.NewReader(`{"name":"x"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "https://evil.example")
	req.Header.Set("X-CSRF-Token", u.csrf)
	res, err := u.http.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusForbidden {
		t.Fatalf("foreign origin: status %d, want 403", res.StatusCode)
	}
}

func TestSiteLifecycle(t *testing.T) {
	e := newEnv(t)
	u := e.signup("frank@example.com")
	site := u.createSite("https://www.Frank-Shop.com/pricing")
	if site["domains"].([]any)[0] != "frank-shop.com" || site["currency"] != "EUR" || site["identity_mode"] != "cookieless" {
		t.Fatalf("unexpected site: %v", site)
	}
	id := site["id"].(string)

	upd := u.must(http.StatusOK, "PATCH", "/api/v1/sites/"+id, map[string]any{"k_threshold": 10, "identity_mode": "first_party"}).Body
	if upd["k_threshold"].(float64) != 10 || upd["identity_mode"] != "first_party" {
		t.Fatalf("update not applied: %v", upd)
	}
	u.must(http.StatusUnprocessableEntity, "PATCH", "/api/v1/sites/"+id, map[string]any{"k_threshold": 0})
	u.must(http.StatusBadRequest, "PATCH", "/api/v1/sites/"+id, map[string]any{"unknown_field": true})

	u.must(http.StatusOK, "POST", "/api/v1/sites/"+id+"/domains", map[string]string{"domain": "shop.frank.io"})
	u.must(http.StatusOK, "DELETE", "/api/v1/sites/"+id+"/domains/frank-shop.com", nil)
	u.must(http.StatusConflict, "DELETE", "/api/v1/sites/"+id+"/domains/shop.frank.io", nil)

	// A hostname can belong to only one site, across all tenants.
	other := e.signup("grace@example.com")
	other.must(http.StatusUnprocessableEntity, "POST", "/api/v1/orgs/"+other.OrgID+"/sites", map[string]string{"domain": "shop.frank.io"})

	list := u.must(http.StatusOK, "GET", "/api/v1/orgs/"+u.OrgID+"/sites", nil).Body["sites"].([]any)
	if len(list) != 1 {
		t.Fatalf("expected 1 site, got %d", len(list))
	}
}

func TestInvitationFlowAndRoles(t *testing.T) {
	e := newEnv(t)
	owner := e.signup("owner@example.com")
	site := owner.createSite("roles.example")
	siteID := site["id"].(string)

	owner.must(http.StatusCreated, "POST", "/api/v1/orgs/"+owner.OrgID+"/invitations", map[string]string{"email": "viewer@example.com", "role": "viewer"})
	tok := e.lastToken("viewer@example.com")

	anon := e.client()
	prev := anon.must(http.StatusOK, "POST", "/api/v1/invitations/preview", map[string]string{"token": tok}).Body
	if prev["account_exists"] != false || prev["role"] != "viewer" {
		t.Fatalf("unexpected preview: %v", prev)
	}
	anon.must(http.StatusOK, "POST", "/api/v1/invitations/accept", map[string]string{"token": tok, "password": "viewer password 1"})
	// Invited users join the inviting org only; no personal workspace is created.
	orgs := anon.must(http.StatusOK, "GET", "/api/v1/orgs", nil).Body["organizations"].([]any)
	if len(orgs) != 1 || orgs[0].(map[string]any)["id"] != owner.OrgID {
		t.Fatalf("unexpected orgs for invited user: %v", orgs)
	}

	anon.must(http.StatusOK, "GET", "/api/v1/sites/"+siteID, nil)
	anon.must(http.StatusForbidden, "PATCH", "/api/v1/sites/"+siteID, map[string]any{"name": "nope"})
	anon.must(http.StatusForbidden, "POST", "/api/v1/orgs/"+owner.OrgID+"/invitations", map[string]string{"email": "x@example.com", "role": "viewer"})

	// Invitations are single-use.
	e.client().must(http.StatusBadRequest, "POST", "/api/v1/invitations/accept", map[string]string{"token": tok, "password": "another password"})

	// The last owner cannot leave or be demoted.
	owner.must(http.StatusConflict, "DELETE", "/api/v1/orgs/"+owner.OrgID+"/members/"+owner.ID, nil)
	owner.must(http.StatusConflict, "PATCH", "/api/v1/orgs/"+owner.OrgID+"/members/"+owner.ID, map[string]string{"role": "admin"})
}

func TestInvitationRequiresMatchingAccount(t *testing.T) {
	e := newEnv(t)
	owner := e.signup("o2@example.com")
	intruder := e.signup("intruder@example.com")
	owner.must(http.StatusCreated, "POST", "/api/v1/orgs/"+owner.OrgID+"/invitations", map[string]string{"email": "invitee@example.com", "role": "admin"})
	tok := e.lastToken("invitee@example.com")
	intruder.must(http.StatusForbidden, "POST", "/api/v1/invitations/accept", map[string]string{"token": tok})
	// The failed attempt must not consume the invitation.
	e.client().must(http.StatusOK, "POST", "/api/v1/invitations/accept", map[string]string{"token": tok, "password": "invitee password"})
}

// TestCrossTenantIsolation attacks every org- and site-scoped route with a
// user from another organization. New routes are covered automatically.
func TestCrossTenantIsolation(t *testing.T) {
	e := newEnv(t)
	victim := e.signup("victim@example.com")
	site := victim.createSite("victim.example")
	inv := victim.must(http.StatusCreated, "POST", "/api/v1/orgs/"+victim.OrgID+"/invitations",
		map[string]string{"email": "pending@example.com", "role": "viewer"}).Body

	siteID := site["id"].(string)
	goal := victim.must(http.StatusCreated, "POST", "/api/v1/sites/"+siteID+"/goals",
		map[string]string{"name": "Pricing", "kind": "page", "match": "/pricing"}).Body
	funnel := victim.must(http.StatusCreated, "POST", "/api/v1/sites/"+siteID+"/funnels", map[string]any{
		"name": "Buy", "steps": []map[string]string{{"name": "Home", "kind": "page", "match": "/"}, {"name": "Paid", "kind": "purchase"}},
	}).Body
	segment := victim.must(http.StatusCreated, "POST", "/api/v1/sites/"+siteID+"/segments", map[string]any{
		"name": "French", "filters": []map[string]any{{"dim": "country", "op": "is", "values": []string{"FR"}}},
	}).Body
	victim.must(http.StatusOK, "PUT", "/api/v1/sites/"+siteID+"/stripe", map[string]string{"api_key": "rk_test_victimkey123456"})
	apiKey := victim.must(http.StatusCreated, "POST", "/api/v1/sites/"+siteID+"/api-keys", map[string]string{"name": "Victim"}).Body
	exportID := uuid.Must(uuid.NewV7())
	if _, err := e.pool.Exec(context.Background(), `INSERT INTO exports (id, site_id, organization_id, status, object_key, expires_at)
		VALUES ($1, $2, $3, 'ready', 'exports/x.zip', now() + interval '1 day')`, exportID, siteID, victim.OrgID); err != nil {
		t.Fatal(err)
	}
	conversationID := uuid.Must(uuid.NewV7())
	if _, err := e.pool.Exec(context.Background(), `INSERT INTO ai_conversations (id, site_id, organization_id, user_id, title)
		VALUES ($1, $2, $3, $4, 'Revenue?')`, conversationID, siteID, victim.OrgID, victim.ID); err != nil {
		t.Fatal(err)
	}

	attacker := e.signup("attacker@example.com")
	attackerSite := attacker.createSite("attacker.example")
	attacker.must(http.StatusOK, "PUT", "/api/v1/sites/"+attackerSite["id"].(string)+"/stripe",
		map[string]string{"api_key": "rk_test_attackerkey123", "webhook_secret": "whsec_attacker_own"})
	anon := e.client()

	params := map[string]string{
		"orgID":          victim.OrgID,
		"siteID":         site["id"].(string),
		"userID":         victim.ID,
		"invitationID":   inv["id"].(string),
		"hostname":       "victim.example",
		"dim":            "source",
		"goalID":         goal["id"].(string),
		"funnelID":       funnel["id"].(string),
		"segmentID":      segment["id"].(string),
		"key":            "00000000000000ff",
		"conversationID": conversationID.String(),
		"exportID":       exportID.String(),
		"keyID":          apiKey["key"].(map[string]any)["id"].(string),
	}

	routes := e.api.Routes()
	checked := 0
	for _, rt := range routes {
		hasOrg := strings.Contains(rt.Pattern, "{orgID}")
		hasSite := strings.Contains(rt.Pattern, "{siteID}")
		// Guard: a route taking tenant IDs must be registered with tenant access.
		if (hasOrg && rt.Access != api.Org) || (hasSite && rt.Access != api.Site && rt.Access != api.Webhook) {
			t.Errorf("%s %s takes a tenant ID but is not registered as an Org/Site route", rt.Method, rt.Pattern)
		}
		if rt.Access == api.Webhook {
			// Webhooks for the victim site must reject unsigned requests and
			// requests signed with another tenant's secret.
			path := fillPattern(rt.Pattern, params)
			payload := []byte(`{"id":"evt_x","type":"charge.succeeded","created":1,"livemode":false,"data":{"object":{"id":"ch_x"}}}`)
			for name, sig := range map[string]string{"unsigned": "", "foreign secret": stripe.Sign(payload, "whsec_attacker_own", time.Now())} {
				if code := postWebhook(t, e, path, payload, sig); code < 400 {
					t.Errorf("webhook %s (%s): status %d, want rejection", path, name, code)
				}
			}
			checked++
			continue
		}
		if rt.Access != api.Org && rt.Access != api.Site {
			continue
		}
		for _, p := range strings.Split(rt.Pattern, "{")[1:] {
			name := p[:strings.Index(p, "}")]
			if _, ok := params[name]; !ok {
				t.Errorf("%s %s: no test value for path parameter {%s}; add one to params", rt.Method, rt.Pattern, name)
			}
		}
		path := fillPattern(rt.Pattern, params)
		var body any
		if rt.Method != "GET" && rt.Method != "DELETE" {
			body = map[string]any{}
		}
		if r := attacker.do(rt.Method, path, body); r.Status != http.StatusNotFound {
			t.Errorf("cross-tenant %s %s: status %d, want 404: %s", rt.Method, path, r.Status, r.Raw)
		}
		if r := anon.do(rt.Method, path, body); r.Status != http.StatusUnauthorized {
			t.Errorf("anonymous %s %s: status %d, want 401", rt.Method, path, r.Status)
		}
		checked++
	}
	if checked < 10 {
		t.Fatalf("only %d tenant routes checked; route registry looks wrong", checked)
	}

	// No job was queued for the victim site by the forged webhooks.
	var jobsQueued int
	if err := e.pool.QueryRow(context.Background(), `SELECT count(*) FROM river_job WHERE kind = 'stripe_event'`).Scan(&jobsQueued); err != nil || jobsQueued != 0 {
		t.Fatalf("forged webhooks queued %d jobs (err %v)", jobsQueued, err)
	}

	// The victim's data is unchanged and still reachable by the victim.
	got := victim.must(http.StatusOK, "GET", "/api/v1/sites/"+params["siteID"], nil).Body
	if got["name"] != "victim.example" || len(got["domains"].([]any)) != 1 {
		t.Fatalf("victim site was modified: %v", got)
	}
	if n := len(victim.must(http.StatusOK, "GET", "/api/v1/orgs/"+victim.OrgID+"/members", nil).Body["members"].([]any)); n != 1 {
		t.Fatalf("victim org membership changed: %d members", n)
	}
}
