//go:build integration

package api_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"testing"
	"time"

	"keen/internal/geo"
	"keen/internal/goals"
	"keen/internal/jobs"
	"keen/internal/lifecycle"
	"keen/internal/revenue"
	"keen/internal/secretbox"
	"keen/internal/sites"
	"keen/internal/stripe"
)

// getRef asks the collector for an attribution ref for the visitor at ip.
func (in *ingest) getRef(origin, ip, body string) string {
	in.t.Helper()
	req, _ := http.NewRequest("POST", in.srv.URL+"/r", strings.NewReader(body))
	req.Header.Set("Origin", origin)
	req.Header.Set("User-Agent", testUA)
	req.Header.Set("X-Forwarded-For", ip)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		in.t.Fatal(err)
	}
	defer res.Body.Close()
	var out struct{ Ref string }
	if err := json.NewDecoder(res.Body).Decode(&out); err != nil || out.Ref == "" {
		in.t.Fatalf("no ref (status %d): %v", res.StatusCode, err)
	}
	return out.Ref
}

// startWorker runs the real job runner against the env's databases.
func (e *env) startWorker() {
	e.t.Helper()
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	box, _ := secretbox.New(e.cfg.MasterKey)
	store := e.objects()
	runner, err := jobs.NewRunner(jobs.RunnerDeps{
		Pool: e.pool, Log: log, PollInterval: 50 * time.Millisecond,
		Processor: &revenue.Processor{Pool: e.pool, CH: e.ch, Box: box, StripeBaseURL: e.cfg.StripeAPIURL, Log: log, Now: time.Now},
		Deleter: &lifecycle.Deleter{Pool: e.pool, CH: e.ch, Store: store, Log: log, Settle: -1,
			Stripe: &revenue.Connections{Pool: e.pool, Box: box, StripeBaseURL: e.cfg.StripeAPIURL, PublicAPIURL: e.cfg.PublicAPIURL}},
		Exporter: &lifecycle.Exporter{Pool: e.pool, CH: e.ch, Store: store, Sites: sites.NewService(e.pool, box),
			Goals: goals.NewService(e.pool), Log: log, Now: time.Now},
		Retention: &lifecycle.Retention{Pool: e.pool, CH: e.ch, Log: log, Now: time.Now},
	})
	if err != nil {
		e.t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	if err := runner.Start(ctx); err != nil {
		e.t.Fatal(err)
	}
	e.t.Cleanup(func() {
		cancel()
		stopCtx, c := context.WithTimeout(context.Background(), 5*time.Second)
		defer c()
		_ = runner.Stop(stopCtx)
	})
}

func (e *env) sendStripeEvent(siteID, id, typ string, object map[string]any) int {
	e.t.Helper()
	payload, _ := json.Marshal(map[string]any{
		"id": id, "type": typ, "created": time.Now().Unix(), "livemode": false,
		"data": map[string]any{"object": object},
	})
	return postWebhook(e.t, e, "/api/v1/stripe/webhook/"+siteID, payload, stripe.Sign(payload, fakeWebhookSecret, time.Now()))
}

// eventually polls fn until it returns true or the deadline passes.
func eventually(t *testing.T, what string, fn func() (bool, string)) {
	t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	var last string
	for time.Now().Before(deadline) {
		ok, state := fn()
		if ok {
			return
		}
		last = state
		time.Sleep(200 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for %s; last state: %s", what, last)
}

func TestRevenueAttributionEndToEnd(t *testing.T) {
	e := newEnv(t)
	u := e.signup("founder@example.com")
	site := u.createSite("shop.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)
	base := "/api/v1/sites/" + siteID

	// Connect Stripe: a secret key is refused, a restricted key registers the webhook.
	u.must(http.StatusUnprocessableEntity, "PUT", base+"/stripe", map[string]string{"api_key": "sk_test_full_access"})
	st := u.must(http.StatusOK, "PUT", base+"/stripe", map[string]string{"api_key": "rk_test_goodkey1234567"}).Body
	if st["connected"] != true || st["webhook"] != "managed" || strings.Contains(fmt.Sprint(st), "goodkey1234567") {
		t.Fatalf("status = %v", st)
	}

	// Visitors: 6 from Google, 5 from Reddit; each gets a ref at checkout.
	in := e.collector(fixedGeo{})
	type buyer struct{ ip, ref, customer, pi, charge string }
	var buyers []buyer
	for i := range 11 {
		ip, body := fmt.Sprintf("203.0.113.%d", i+1), `{"s":"`+publicID+`","p":"/","r":"www.google.com"}`
		if i >= 6 {
			body = `{"s":"` + publicID + `","p":"/blog","r":"old.reddit.com"}`
		}
		in.send("https://shop.example", ip, body)
		in.send("https://shop.example", ip, `{"s":"`+publicID+`","p":"/pricing"}`)
		ref := in.getRef("https://shop.example", ip, `{"s":"`+publicID+`","p":"/pricing"}`)
		buyers = append(buyers, buyer{ip, ref, fmt.Sprintf("cus_%d", i), fmt.Sprintf("pi_%d", i), fmt.Sprintf("ch_%d", i)})
	}
	in.flush()
	e.startWorker()

	for i, b := range buyers {
		e.stripe.addCharge(b.charge, fakeCharge{Customer: b.customer, PaymentIntent: b.pi, Amount: 4900, Created: time.Now().Unix()})
		// Checkout completes (carries the ref and personal data), then the charge succeeds.
		if code := e.sendStripeEvent(siteID, fmt.Sprintf("evt_cs_%d", i), "checkout.session.completed", map[string]any{
			"id": fmt.Sprintf("cs_%d", i), "client_reference_id": b.ref, "customer": b.customer, "payment_intent": b.pi,
			"customer_details": map[string]any{"email": fmt.Sprintf("buyer%d@example.com", i), "name": "Buyer Person"},
		}); code != http.StatusOK {
			t.Fatalf("webhook status %d", code)
		}
		e.sendStripeEvent(siteID, fmt.Sprintf("evt_ch_%d", i), "charge.succeeded", map[string]any{"id": b.charge, "customer": b.customer})
	}
	// Stripe retries: the duplicate must not double-count.
	e.sendStripeEvent(siteID, "evt_ch_0", "charge.succeeded", map[string]any{"id": "ch_0", "customer": "cus_0"})

	eventually(t, "revenue attributed to sources", func() (bool, string) {
		r := u.do("GET", base+"/stats/revenue/breakdown/source?period=today", nil)
		rows, _ := r.Body["rows"].([]any)
		got := map[string]float64{}
		for _, row := range rows {
			m := row.(map[string]any)
			got[m["value"].(string)] = m["revenue"].(float64)
		}
		return got["Google"] == 6*4900 && got["Reddit"] == 5*4900, r.Raw
	})

	ov := u.must(http.StatusOK, "GET", base+"/stats/revenue?period=today", nil).Body
	cur := ov["current"].(map[string]any)
	if cur["revenue"].(float64) != 11*4900 || cur["customers"].(float64) != 11 || cur["new_customers"].(float64) != 11 ||
		cur["payments"].(float64) != 11 || ov["currency"] != "EUR" {
		t.Fatalf("revenue overview = %v", ov)
	}
	products := u.must(http.StatusOK, "GET", base+"/stats/revenue/breakdown/product?period=today", nil).Body
	if rows := products["rows"].([]any); len(rows) != 1 || rows[0].(map[string]any)["value"] != "Pro plan" {
		t.Fatalf("products = %v", products)
	}

	// A refund reduces revenue.
	e.stripe.addCharge("ch_0", fakeCharge{Customer: "cus_0", PaymentIntent: "pi_0", Amount: 4900, Refunded: 4900, Created: time.Now().Unix()})
	e.sendStripeEvent(siteID, "evt_refund_0", "charge.refunded", map[string]any{"id": "ch_0", "customer": "cus_0"})
	eventually(t, "refund recorded", func() (bool, string) {
		r := u.do("GET", base+"/stats/revenue?period=today", nil)
		c, _ := r.Body["current"].(map[string]any)
		return c != nil && c["revenue"].(float64) == 10*4900 && c["refunds"].(float64) == 4900, r.Raw
	})

	// Purchases are events in the buyer's session: funnels and goals see them.
	funnel := u.must(http.StatusCreated, "POST", base+"/funnels", map[string]any{"name": "Buy", "steps": []map[string]string{
		{"name": "Pricing", "kind": "page", "match": "/pricing"}, {"name": "Purchase", "kind": "purchase"},
	}}).Body
	eventually(t, "funnel with purchases", func() (bool, string) {
		r := u.do("GET", base+"/stats/funnels/"+funnel["id"].(string)+"?period=today", nil)
		steps, _ := r.Body["steps"].([]any)
		if len(steps) != 2 {
			return false, r.Raw
		}
		a, _ := steps[0].(map[string]any)["sessions"].(float64)
		b, _ := steps[1].(map[string]any)["sessions"].(float64)
		return a == 11 && b == 11, r.Raw
	})
	u.must(http.StatusCreated, "POST", base+"/goals", map[string]string{"name": "Purchase", "kind": "purchase"})
	u.must(http.StatusCreated, "POST", base+"/goals", map[string]string{"name": "Blog", "kind": "page", "match": "/blog*"})
	goals := u.must(http.StatusOK, "GET", base+"/stats/goals?period=today", nil).Body
	byName := map[string]map[string]any{}
	for _, g := range goals["goals"].([]any) {
		byName[g.(map[string]any)["name"].(string)] = g.(map[string]any)
	}
	if byName["Purchase"]["visitors"].(float64) != 11 || byName["Blog"]["visitors"].(float64) != 5 {
		t.Fatalf("goals = %v", goals)
	}

	// Minimization: neither the job queue nor ClickHouse holds raw Stripe IDs
	// or the buyers' personal data.
	var leakyJobs int
	if err := e.pool.QueryRow(context.Background(), `SELECT count(*) FROM river_job
		WHERE args::text ~ '(cus_|pi_[0-9]|sub_|buyer|Buyer)'`).Scan(&leakyJobs); err != nil || leakyJobs != 0 {
		t.Fatalf("%d queued jobs contain raw Stripe IDs or personal data (err %v)", leakyJobs, err)
	}
	var leakyRows uint64
	if err := e.ch.QueryRow(context.Background(), `SELECT
		(SELECT count() FROM revenue_events WHERE customer_ref LIKE 'cus_%' OR customer_ref LIKE 'pi_%') +
		(SELECT count() FROM customer_attribution WHERE customer_ref LIKE 'cus_%' OR customer_ref LIKE 'pi_%')`).
		Scan(&leakyRows); err != nil || leakyRows != 0 {
		t.Fatalf("%d ClickHouse rows hold raw Stripe IDs (err %v)", leakyRows, err)
	}

	// Disconnecting deletes the Stripe webhook endpoint and stops ingestion.
	u.must(http.StatusNoContent, "DELETE", base+"/stripe", nil)
	if len(e.stripe.deleted) != 1 || e.stripe.deleted[0] != "we_1" {
		t.Fatalf("webhook endpoints deleted: %v", e.stripe.deleted)
	}
	if code := e.sendStripeEvent(siteID, "evt_after", "charge.succeeded", map[string]any{"id": "ch_1"}); code != http.StatusNotFound {
		t.Fatalf("webhook after disconnect: %d", code)
	}
	_ = geo.Location{}
}

func TestRevenueBreakdownSuppressesSmallGroups(t *testing.T) {
	e := newEnv(t)
	u := e.signup("small@example.com")
	site := u.createSite("small.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)
	base := "/api/v1/sites/" + siteID
	u.must(http.StatusOK, "PUT", base+"/stripe", map[string]string{"api_key": "rk_test_goodkey1234567"})

	// One buyer from a rare source: their purchase must not be shown by source.
	in := e.collector(fixedGeo{})
	in.send("https://small.example", "198.51.100.7", `{"s":"`+publicID+`","p":"/","r":"news.ycombinator.com"}`)
	ref := in.getRef("https://small.example", "198.51.100.7", `{"s":"`+publicID+`","p":"/"}`)
	in.flush()
	e.startWorker()
	e.stripe.addCharge("ch_solo", fakeCharge{Customer: "cus_solo", PaymentIntent: "pi_solo", Amount: 99900, Created: time.Now().Unix()})
	e.sendStripeEvent(siteID, "evt_1", "checkout.session.completed", map[string]any{"id": "cs_solo", "client_reference_id": ref, "customer": "cus_solo", "payment_intent": "pi_solo"})
	e.sendStripeEvent(siteID, "evt_2", "charge.succeeded", map[string]any{"id": "ch_solo", "customer": "cus_solo"})

	eventually(t, "revenue recorded", func() (bool, string) {
		r := u.do("GET", base+"/stats/revenue?period=today", nil)
		c, _ := r.Body["current"].(map[string]any)
		return c != nil && c["revenue"] == 99900.0, r.Raw
	})
	// Give attribution a moment, then check the breakdown hides the group.
	time.Sleep(time.Second)
	br := u.must(http.StatusOK, "GET", base+"/stats/revenue/breakdown/source?period=today", nil)
	if br.Body["suppressed"] != true || strings.Contains(br.Raw, "Hacker News") || strings.Contains(br.Raw, "99900") {
		t.Fatalf("single-customer revenue exposed by source: %s", br.Raw)
	}
	// Filtering to that source is a segment below k: redacted.
	f := u.must(http.StatusOK, "GET", base+"/stats/revenue?period=today&f.source=Hacker+News", nil).Body["current"].(map[string]any)
	if f["suppressed"] != true || f["revenue"] != nil {
		t.Fatalf("filtered small segment exposed: %v", f)
	}
}
