package stripe

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestVerifySignature(t *testing.T) {
	payload := []byte(`{"id":"evt_1"}`)
	now := time.Unix(1_790_000_000, 0)
	header := Sign(payload, "whsec_abc", now)

	if err := VerifySignature(payload, header, "whsec_abc", now.Add(time.Minute)); err != nil {
		t.Fatalf("valid signature rejected: %v", err)
	}
	if err := VerifySignature(payload, header, "whsec_other", now); err != ErrBadSignature {
		t.Errorf("wrong secret: %v", err)
	}
	if err := VerifySignature([]byte(`{"id":"evt_2"}`), header, "whsec_abc", now); err != ErrBadSignature {
		t.Errorf("tampered payload: %v", err)
	}
	if err := VerifySignature(payload, header, "whsec_abc", now.Add(10*time.Minute)); err != ErrStale {
		t.Errorf("stale signature: %v", err)
	}
	for _, h := range []string{"", "t=abc", "v1=deadbeef", "t=1,v1=zz"} {
		if VerifySignature(payload, h, "whsec_abc", now) == nil {
			t.Errorf("accepted header %q", h)
		}
	}
	// Multiple v1 signatures (secret rotation): any match is enough.
	multi := header + ",v1=" + strings.Repeat("0", 64)
	if err := VerifySignature(payload, multi, "whsec_abc", now); err != nil {
		t.Errorf("rotation header rejected: %v", err)
	}
}

// A realistic checkout.session.completed payload, including personal data
// that must not survive parsing.
const checkoutPayload = `{
  "id": "evt_cs", "type": "checkout.session.completed", "created": 1790000000, "livemode": false,
  "data": {"object": {
    "id": "cs_test_1", "object": "checkout.session", "client_reference_id": "REFTOKEN",
    "customer": "cus_123", "payment_intent": "pi_456", "subscription": null,
    "customer_details": {"email": "jane@example.com", "name": "Jane Doe", "address": {"city": "Lyon"}},
    "metadata": {"order_note": "call me at +33612345678"}
  }}
}`

func TestParseEventKeepsOnlyNeededFields(t *testing.T) {
	ev, ok, err := ParseEvent([]byte(checkoutPayload))
	if err != nil || !ok {
		t.Fatalf("parse: %v %v", ok, err)
	}
	if ev.ObjectID != "cs_test_1" || ev.Ref != "REFTOKEN" || ev.Customer != "cus_123" || ev.PaymentIntent != "pi_456" {
		t.Fatalf("unexpected event %+v", ev)
	}
	b, _ := json.Marshal(ev)
	for _, leak := range []string{"jane", "Jane", "Lyon", "+336", "order_note"} {
		if strings.Contains(string(b), leak) {
			t.Fatalf("personal data %q survived parsing: %s", leak, b)
		}
	}
}

func TestParseEventTypes(t *testing.T) {
	cases := map[string]func(Event) bool{
		`{"id":"e1","type":"customer.created","created":1,"data":{"object":{"id":"cus_9","email":"x@y.z","metadata":{"keen_ref":"R"}}}}`: func(e Event) bool {
			return e.Customer == "cus_9" && e.Ref == "R"
		},
		`{"id":"e2","type":"payment_intent.succeeded","created":1,"data":{"object":{"id":"pi_9","customer":null,"metadata":{"keen_ref":"R2"}}}}`: func(e Event) bool {
			return e.PaymentIntent == "pi_9" && e.Customer == "" && e.Ref == "R2"
		},
		`{"id":"e3","type":"customer.subscription.updated","created":1,"data":{"object":{"id":"sub_1","customer":"cus_1","status":"active","start_date":1700000000,"currency":"eur","items":{"data":[{"quantity":2,"price":{"unit_amount":1200,"recurring":{"interval":"year","interval_count":1}}}]}}}}`: func(e Event) bool {
			return e.Subscription != nil && e.Subscription.MRRMinor == 200 && e.Subscription.Currency == "EUR" && e.Customer == "cus_1"
		},
	}
	for payload, check := range cases {
		ev, ok, err := ParseEvent([]byte(payload))
		if err != nil || !ok || !check(ev) {
			t.Errorf("payload %.60s…: got %+v (ok=%v err=%v)", payload, ev, ok, err)
		}
	}
	if _, ok, _ := ParseEvent([]byte(`{"id":"e4","type":"invoice.created","data":{"object":{}}}`)); ok {
		t.Error("unsubscribed event types must be ignored")
	}
}

func TestChargeSettlement(t *testing.T) {
	var ch Charge
	_ = json.Unmarshal([]byte(`{"id":"ch_1","amount":5000,"currency":"usd","balance_transaction":{"id":"txn_1","amount":4630,"currency":"eur"}}`), &ch)
	if a, c := ch.Settlement(); a != 4630 || c != "EUR" {
		t.Fatalf("settlement = %d %s", a, c)
	}
	_ = json.Unmarshal([]byte(`{"id":"ch_2","amount":5000,"currency":"usd","balance_transaction":"txn_2"}`), &ch)
	if a, c := ch.Settlement(); a != 5000 || c != "USD" {
		t.Fatalf("unexpanded fallback = %d %s", a, c)
	}
}

func TestPaymentCountryReadsOnlyTheCode(t *testing.T) {
	var c Charge
	raw := `{"id":"ch_1","billing_details":{"name":"Ann","email":"a@b.c","address":{"line1":"1 Rue X","country":"fr"}},
		"payment_method_details":{"card":{"last4":"4242","country":"DE"}}}`
	if err := json.Unmarshal([]byte(raw), &c); err != nil {
		t.Fatal(err)
	}
	if got := c.PaymentCountry(); got != "FR" {
		t.Fatalf("billing country first: got %q", got)
	}
	c.BillingDetails.Address.Country = ""
	if got := c.PaymentCountry(); got != "DE" {
		t.Fatalf("card country fallback: got %q", got)
	}
	c.PaymentMethodDetails.Card.Country = "Germany"
	if got := c.PaymentCountry(); got != "" {
		t.Fatalf("non-codes ignored: got %q", got)
	}
	if b, _ := json.Marshal(c); strings.Contains(string(b), "Rue") || strings.Contains(string(b), "4242") || strings.Contains(string(b), "Ann") {
		t.Fatalf("personal details decoded: %s", b)
	}
}
