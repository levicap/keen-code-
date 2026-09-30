//go:build integration

package api_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

func (e *env) sendRevenueCatEvent(siteID, authorization string, event map[string]any) int {
	e.t.Helper()
	payload, _ := json.Marshal(map[string]any{"api_version": "1.0", "event": event})
	req, _ := http.NewRequest("POST", e.srv.URL+"/api/v1/revenuecat/webhook/"+siteID, bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	if authorization != "" {
		req.Header.Set("Authorization", authorization)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		e.t.Fatal(err)
	}
	res.Body.Close()
	return res.StatusCode
}

func TestRevenueCatEndToEnd(t *testing.T) {
	e := newEnv(t)
	u := e.signup("app@example.com")
	site := u.createSite("app.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)
	base := "/api/v1/sites/" + siteID

	st := u.must(http.StatusOK, "PUT", base+"/revenuecat", map[string]any{"sandbox": false}).Body
	auth, _ := st["authorization"].(string)
	if st["connected"] != true || !strings.HasPrefix(auth, "Bearer rcwh_") ||
		!strings.HasSuffix(st["webhook_url"].(string), "/api/v1/revenuecat/webhook/"+siteID) {
		t.Fatalf("status = %v", st)
	}
	// Updating the sandbox setting keeps the secret; rotating replaces it.
	if again := u.must(http.StatusOK, "PUT", base+"/revenuecat", map[string]any{"sandbox": false}).Body; again["authorization"] != auth {
		t.Fatal("secret changed without rotate")
	}

	// Visitors: 6 from Google, 5 from Reddit; each gets a ref the app stores in RevenueCat.
	in := e.collector(fixedGeo{})
	type buyer struct{ ref, user string }
	var buyers []buyer
	for i := range 11 {
		ip, body := fmt.Sprintf("198.51.100.%d", i+1), `{"s":"`+publicID+`","p":"/","r":"www.google.com"}`
		if i >= 6 {
			body = `{"s":"` + publicID + `","p":"/","r":"old.reddit.com"}`
		}
		in.send("https://app.example", ip, body)
		ref := in.getRef("https://app.example", ip, `{"s":"`+publicID+`","p":"/download"}`)
		buyers = append(buyers, buyer{ref, fmt.Sprintf("user_%d", i)})
	}
	in.flush()
	e.startWorker()

	now := time.Now()
	ms := func(t time.Time) int64 { return t.UnixMilli() }
	event := func(id, typ, user, ref string, price float64) map[string]any {
		ev := map[string]any{
			"id": id, "type": typ, "event_timestamp_ms": ms(now), "environment": "PRODUCTION",
			"app_user_id": user, "original_app_user_id": user, "product_id": "pro_monthly", "period_type": "NORMAL",
			"purchased_at_ms": ms(now), "expiration_at_ms": ms(now.AddDate(0, 1, 0)),
			"price": price, "price_in_purchased_currency": price, "currency": "EUR", "country_code": "DE",
			"transaction_id": "tx_" + id, "original_transaction_id": "otx_" + user,
			"subscriber_attributes": map[string]any{"$email": map[string]any{"value": user + "@example.com"}},
		}
		if ref != "" {
			ev["subscriber_attributes"].(map[string]any)["keen_ref"] = map[string]any{"value": ref, "updated_at_ms": ms(now)}
		}
		return ev
	}

	// Wrong or missing authorization is refused.
	if code := e.sendRevenueCatEvent(siteID, "Bearer nope", event("x", "TEST", "u", "", 0)); code != http.StatusUnauthorized {
		t.Fatalf("bad authorization: %d", code)
	}
	if code := e.sendRevenueCatEvent(siteID, "", event("x", "TEST", "u", "", 0)); code != http.StatusUnauthorized {
		t.Fatalf("missing authorization: %d", code)
	}

	for i, b := range buyers {
		if code := e.sendRevenueCatEvent(siteID, auth, event(fmt.Sprintf("evt_%d", i), "INITIAL_PURCHASE", b.user, b.ref, 9.99)); code != http.StatusOK {
			t.Fatalf("webhook status %d", code)
		}
	}
	// RevenueCat retries: the duplicate must not double-count.
	e.sendRevenueCatEvent(siteID, auth, event("evt_0", "INITIAL_PURCHASE", "user_0", buyers[0].ref, 9.99))
	// Sandbox purchases are ignored unless the site opted in.
	sandbox := event("evt_sandbox", "INITIAL_PURCHASE", "tester", "", 9.99)
	sandbox["environment"] = "SANDBOX"
	e.sendRevenueCatEvent(siteID, auth, sandbox)

	eventually(t, "revenue attributed to sources", func() (bool, string) {
		r := u.do("GET", base+"/stats/revenue/breakdown/source?period=today", nil)
		rows, _ := r.Body["rows"].([]any)
		got := map[string]float64{}
		for _, row := range rows {
			m := row.(map[string]any)
			got[m["value"].(string)] = m["revenue"].(float64)
		}
		return got["Google"] == 6*999 && got["Reddit"] == 5*999, r.Raw
	})
	ov := u.must(http.StatusOK, "GET", base+"/stats/revenue?period=today", nil).Body
	cur := ov["current"].(map[string]any)
	if cur["revenue"].(float64) != 11*999 || cur["customers"].(float64) != 11 || ov["mrr"].(float64) != 11*999 ||
		ov["subscribers"].(float64) != 11 {
		t.Fatalf("revenue overview = %v", ov)
	}

	// A refund reduces revenue and ends the subscription.
	refund := event("evt_refund", "CANCELLATION", "user_0", "", -9.99)
	refund["cancel_reason"], refund["transaction_id"] = "CUSTOMER_SUPPORT", "tx_evt_0"
	refund["event_timestamp_ms"] = ms(now.Add(time.Second))
	e.sendRevenueCatEvent(siteID, auth, refund)
	eventually(t, "refund recorded", func() (bool, string) {
		r := u.do("GET", base+"/stats/revenue?period=today", nil)
		c, _ := r.Body["current"].(map[string]any)
		return c != nil && c["revenue"].(float64) == 10*999 && c["refunds"].(float64) == 999 &&
			r.Body["subscribers"] == float64(10), r.Raw
	})

	// The TEST event from RevenueCat's dashboard confirms the setup.
	e.sendRevenueCatEvent(siteID, auth, event("evt_test", "TEST", "", "", 0))
	eventually(t, "test event seen", func() (bool, string) {
		r := u.do("GET", base+"/revenuecat", nil)
		return r.Body["last_event_at"] != nil, r.Raw
	})

	// Minimization: no raw app user IDs, transaction IDs or emails in the
	// job queue or ClickHouse.
	var leakyJobs int
	if err := e.pool.QueryRow(context.Background(), `SELECT count(*) FROM river_job
		WHERE kind = 'revenuecat_event' AND args::text ~ '(user_[0-9]|tx_evt|otx_|example\.com)'`).Scan(&leakyJobs); err != nil || leakyJobs != 0 {
		t.Fatalf("%d queued jobs contain raw RevenueCat IDs or personal data (err %v)", leakyJobs, err)
	}
	var leakyRows uint64
	if err := e.ch.QueryRow(context.Background(), `SELECT
		(SELECT count() FROM revenue_events WHERE customer_ref LIKE 'user_%' OR stripe_object_id LIKE '%tx_evt%') +
		(SELECT count() FROM subscriptions WHERE subscription_ref LIKE 'otx_%')`).Scan(&leakyRows); err != nil || leakyRows != 0 {
		t.Fatalf("%d ClickHouse rows hold raw RevenueCat IDs (err %v)", leakyRows, err)
	}

	// Rotating the secret invalidates the old one; disconnecting stops ingestion.
	rotated := u.must(http.StatusOK, "PUT", base+"/revenuecat", map[string]any{"sandbox": false, "rotate": true}).Body
	if rotated["authorization"] == auth {
		t.Fatal("rotate kept the secret")
	}
	if code := e.sendRevenueCatEvent(siteID, auth, event("evt_old", "TEST", "", "", 0)); code != http.StatusUnauthorized {
		t.Fatalf("old secret after rotate: %d", code)
	}
	u.must(http.StatusNoContent, "DELETE", base+"/revenuecat", nil)
	if code := e.sendRevenueCatEvent(siteID, rotated["authorization"].(string), event("evt_after", "TEST", "", "", 0)); code != http.StatusNotFound {
		t.Fatalf("webhook after disconnect: %d", code)
	}
}

// stream opens a server-sent events response; the caller closes the body.
func (c *client) stream(path string) *http.Response {
	c.e.t.Helper()
	req, _ := http.NewRequest("GET", c.e.srv.URL+path, nil)
	req.Header.Set("Origin", appOrigin)
	req.Header.Set("Accept", "text/event-stream")
	res, err := c.http.Do(req)
	if err != nil {
		c.e.t.Fatal(err)
	}
	if res.StatusCode != http.StatusOK {
		res.Body.Close()
		c.e.t.Fatalf("GET %s: status %d", path, res.StatusCode)
	}
	return res
}

func TestOnlineStream(t *testing.T) {
	e := newEnv(t)
	u := e.signup("live@example.com")
	site := u.createSite("live.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)

	res := u.stream("/api/v1/sites/" + siteID + "/stats/online/stream")
	defer res.Body.Close()
	if ct := res.Header.Get("Content-Type"); ct != "text/event-stream" {
		t.Fatalf("content type %q", ct)
	}
	lines := make(chan string, 16)
	go func() {
		buf := make([]byte, 4096)
		for {
			n, err := res.Body.Read(buf)
			if n > 0 {
				lines <- string(buf[:n])
			}
			if err != nil {
				close(lines)
				return
			}
		}
	}()
	next := func(want string) {
		t.Helper()
		timeout := time.After(10 * time.Second)
		var got string
		for {
			select {
			case chunk, ok := <-lines:
				got += chunk
				if strings.Contains(got, want) {
					return
				}
				if !ok {
					t.Fatalf("stream ended; got %q", got)
				}
			case <-timeout:
				t.Fatalf("waiting for %q; got %q", want, got)
			}
		}
	}
	next("event: online\ndata: 0\n\n")

	in := e.collector(fixedGeo{})
	in.send("https://live.example", "192.0.2.10", `{"s":"`+publicID+`","p":"/"}`)
	in.flush()
	next("event: online\ndata: 1\n\n")
}
