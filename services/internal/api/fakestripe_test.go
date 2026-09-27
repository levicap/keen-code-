//go:build integration

package api_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// fakeStripe implements the few Stripe API endpoints Keen Analytics calls.
type fakeStripe struct {
	srv *httptest.Server
	mu  sync.Mutex
	// charges by ID: customer, payment intent, amount (settlement EUR)
	charges map[string]fakeCharge
	deleted []string
}

type fakeCharge struct {
	Customer, PaymentIntent string
	Amount, Refunded        int64
	Created                 int64
}

const fakeWebhookSecret = "whsec_fake_secret"

func newFakeStripe(t *testing.T) *fakeStripe {
	f := &fakeStripe{charges: map[string]fakeCharge{}}
	mux := http.NewServeMux()
	auth := func(h http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if !strings.HasPrefix(r.Header.Get("Authorization"), "Bearer rk_test_") {
				w.WriteHeader(http.StatusUnauthorized)
				_, _ = w.Write([]byte(`{"error":{"type":"invalid_request_error","message":"Invalid API Key"}}`))
				return
			}
			h(w, r)
		}
	}
	mux.HandleFunc("GET /v1/charges", auth(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"data":[]}`))
	}))
	mux.HandleFunc("POST /v1/webhook_endpoints", auth(func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		if len(r.Form["enabled_events[]"]) == 0 || !strings.Contains(r.Form.Get("url"), "/api/v1/stripe/webhook/") {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		_, _ = w.Write([]byte(`{"id":"we_1","secret":"` + fakeWebhookSecret + `"}`))
	}))
	mux.HandleFunc("DELETE /v1/webhook_endpoints/{id}", auth(func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		f.deleted = append(f.deleted, r.PathValue("id"))
		f.mu.Unlock()
		_, _ = w.Write([]byte(`{"deleted":true}`))
	}))
	mux.HandleFunc("GET /v1/charges/{id}", auth(func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		c, ok := f.charges[r.PathValue("id")]
		f.mu.Unlock()
		if !ok {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		// Includes personal data, as real Stripe does; Keen Analytics must ignore it.
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id": r.PathValue("id"), "amount": c.Amount, "amount_refunded": c.Refunded, "currency": "eur",
			"created": c.Created, "customer": c.Customer, "payment_intent": c.PaymentIntent, "invoice": nil,
			"balance_transaction": map[string]any{"id": "txn_1", "amount": c.Amount, "currency": "eur"},
			"billing_details":     map[string]any{"email": "buyer@example.com", "name": "Buyer Person"},
			"metadata":            map[string]any{},
		})
	}))
	mux.HandleFunc("GET /v1/checkout/sessions", auth(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, `{"data":[{"id":"cs_for_%s"}]}`, r.URL.Query().Get("payment_intent"))
	}))
	mux.HandleFunc("GET /v1/checkout/sessions/{id}/line_items", auth(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"data":[{"price":{"product":{"id":"prod_pro","name":"Pro plan"}}}]}`))
	}))
	f.srv = httptest.NewServer(mux)
	t.Cleanup(f.srv.Close)
	return f
}

func (f *fakeStripe) addCharge(id string, c fakeCharge) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.charges[id] = c
}

func (f *fakeStripe) deletedWebhooks() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.deleted...)
}
