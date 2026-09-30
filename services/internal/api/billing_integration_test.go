//go:build integration

package api_test

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"keen/internal/billing"
)

const billingWebhookSecret = "whsec_billing_test"

// fakeBillingStripe serves the Stripe endpoints billing uses. The one
// subscription it knows is on the Growth plan, monthly in EUR.
func fakeBillingStripe(t *testing.T, orgID *string) (*httptest.Server, *[]string) {
	var prices []string
	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/customers", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"id":"cus_billing_1"}`))
	})
	mux.HandleFunc("POST /v1/checkout/sessions", func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		prices = append(prices, r.Form.Get("line_items[0][price]"))
		if r.Form.Get("mode") != "subscription" || r.Form.Get("customer") != "cus_billing_1" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		_, _ = w.Write([]byte(`{"url":"https://checkout.stripe.test/c/1"}`))
	})
	mux.HandleFunc("POST /v1/billing_portal/sessions", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"url":"https://billing.stripe.test/p/1"}`))
	})
	mux.HandleFunc("GET /v1/subscriptions/sub_1", func(w http.ResponseWriter, r *http.Request) {
		end := time.Now().Add(30 * 24 * time.Hour).Unix()
		_, _ = fmt.Fprintf(w, `{"id":"sub_1","customer":"cus_billing_1","status":"active","metadata":{"org_id":%q},
			"items":{"data":[{"current_period_end":%d,"price":{"id":"price_growth_m_eur","currency":"eur","recurring":{"interval":"month"}}}]}}`,
			*orgID, end)
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return srv, &prices
}

func signedPost(t *testing.T, url string, payload []byte, secret string) int {
	ts := fmt.Sprint(time.Now().Unix())
	m := hmac.New(sha256.New, []byte(secret))
	m.Write([]byte(ts + "." + string(payload)))
	req, _ := http.NewRequest("POST", url, strings.NewReader(string(payload)))
	req.Header.Set("Stripe-Signature", "t="+ts+",v1="+hex.EncodeToString(m.Sum(nil)))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	return res.StatusCode
}

func TestBillingPlansTrialAndSubscription(t *testing.T) {
	e := newEnv(t)
	u := e.signup("billing@example.com")
	orgID := u.OrgID
	fake, prices := fakeBillingStripe(t, &orgID)
	e.api.UseBilling(billing.NewService(e.pool, e.ch, billing.Config{
		StripeKey: "sk_test_billing", WebhookSecret: billingWebhookSecret, StripeBaseURL: fake.URL,
		AppOrigin: e.cfg.AppOrigin, Prices: map[string]string{"growth_month_eur": "price_growth_m_eur"},
	}))
	org := "/api/v1/orgs/" + orgID
	site := u.createSite("billing.example")
	base := "/api/v1/sites/" + site["id"].(string)

	st := u.must(http.StatusOK, "GET", org+"/billing", nil).Body
	if st["status"] != "trial" || st["plan"] != "trial" || st["trial_days_left"].(float64) < 13 || st["tracking"] != true {
		t.Fatalf("new workspace should be on a trial: %v", st)
	}

	// Trial ends without a plan: paid features stop, reports stay readable.
	if _, err := e.pool.Exec(t.Context(), `UPDATE organizations SET trial_ends_at = now() - interval '1 hour' WHERE id = $1`, orgID); err != nil {
		t.Fatal(err)
	}
	if st := u.must(http.StatusOK, "GET", org+"/billing", nil).Body; st["status"] != "expired" || st["tracking"] != false {
		t.Fatalf("expired state = %v", st)
	}
	r := u.must(http.StatusPaymentRequired, "GET", base+"/stats/journeys?period=today", nil)
	if !strings.Contains(r.Raw, "plan_required") || !strings.Contains(r.Raw, "trial has ended") {
		t.Fatalf("expired: %s", r.Raw)
	}
	u.must(http.StatusOK, "GET", base+"/stats/overview?period=today", nil)
	u.must(http.StatusPaymentRequired, "POST", org+"/sites", map[string]string{"name": "x", "domain": "two.example"})

	// Subscribe to Growth.
	c := u.must(http.StatusOK, "POST", org+"/billing/checkout", map[string]string{"plan": "growth", "interval": "month", "currency": "eur"}).Body
	if c["url"] != "https://checkout.stripe.test/c/1" || len(*prices) != 1 || (*prices)[0] != "price_growth_m_eur" {
		t.Fatalf("checkout = %v, prices %v", c, *prices)
	}
	u.must(http.StatusUnprocessableEntity, "POST", org+"/billing/checkout", map[string]string{"plan": "pro", "interval": "year", "currency": "usd"})
	payload, _ := json.Marshal(map[string]any{"id": "evt_b1", "type": "customer.subscription.updated", "data": map[string]any{"object": map[string]any{"id": "sub_1"}}})
	if code := signedPost(t, e.srv.URL+"/api/v1/billing/webhook", payload, "wrong_secret"); code != http.StatusBadRequest {
		t.Fatalf("unsigned webhook accepted: %d", code)
	}
	if code := signedPost(t, e.srv.URL+"/api/v1/billing/webhook", payload, billingWebhookSecret); code != http.StatusNoContent {
		t.Fatalf("webhook: %d", code)
	}
	st = u.must(http.StatusOK, "GET", org+"/billing", nil).Body
	if st["plan"] != "growth" || st["status"] != "active" || st["currency"] != "eur" || st["interval"] != "month" || st["portal"] != true {
		t.Fatalf("after subscribing: %v", st)
	}
	u.must(http.StatusOK, "GET", base+"/stats/journeys?period=today", nil)
	r = u.must(http.StatusPaymentRequired, "POST", base+"/ai/ask", map[string]string{"question": "hi"})
	if !strings.Contains(r.Raw, "Pro plan") {
		t.Fatalf("AI should need Pro: %s", r.Raw)
	}
	// Growth allows 5 sites.
	for i := 2; i <= 5; i++ {
		u.createSite(fmt.Sprintf("site%d.example", i))
	}
	r = u.must(http.StatusPaymentRequired, "POST", org+"/sites", map[string]string{"name": "six", "domain": "six.example"})
	if !strings.Contains(r.Raw, "Upgrade to Pro") {
		t.Fatalf("site limit: %s", r.Raw)
	}
	if p := u.must(http.StatusOK, "POST", org+"/billing/portal", nil).Body; p["url"] != "https://billing.stripe.test/p/1" {
		t.Fatalf("portal = %v", p)
	}
}
