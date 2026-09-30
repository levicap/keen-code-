package revenuecat

import (
	"strings"
	"testing"
	"time"
)

const purchase = `{"api_version":"1.0","event":{
	"id":"evt_1","type":"INITIAL_PURCHASE","event_timestamp_ms":1767225600000,"environment":"PRODUCTION",
	"app_user_id":"$RCAnonymousID:abc","original_app_user_id":"user_42","aliases":["user_42"],
	"product_id":"pro_monthly","period_type":"NORMAL",
	"purchased_at_ms":1767225600000,"expiration_at_ms":1769904000000,
	"price":10.83,"price_in_purchased_currency":9.99,"currency":"eur","country_code":"fr",
	"transaction_id":"t_1","original_transaction_id":"ot_1",
	"subscriber_email":"someone@example.com",
	"subscriber_attributes":{"keen_ref":{"value":" ref-token ","updated_at_ms":1},"$email":{"value":"someone@example.com"}}}}`

func TestParseEvent(t *testing.T) {
	ev, handled, err := ParseEvent([]byte(purchase))
	if err != nil || !handled {
		t.Fatalf("handled=%v err=%v", handled, err)
	}
	if ev.AppUserID != "user_42" || ev.Currency != "EUR" || ev.Country != "FR" || ev.Ref != "ref-token" || ev.Sandbox {
		t.Fatalf("unexpected event: %+v", ev)
	}
	if !ev.IsCharge() || ev.IsRefund() {
		t.Fatal("initial purchase should be a charge")
	}
	if strings.Contains(strings.ToLower(ev.AppUserID+ev.Ref+ev.ProductID), "example.com") {
		t.Fatal("personal data leaked into the event")
	}
}

func TestParseEventIgnoresOtherTypes(t *testing.T) {
	_, handled, err := ParseEvent([]byte(`{"event":{"id":"e","type":"SUBSCRIBER_ALIAS"}}`))
	if err != nil || handled {
		t.Fatalf("handled=%v err=%v", handled, err)
	}
	if _, _, err := ParseEvent([]byte(`{"event":{}}`)); err == nil {
		t.Fatal("expected an error for an event without id")
	}
}

func TestAmount(t *testing.T) {
	ev, _, _ := ParseEvent([]byte(purchase))
	if m, c := ev.Amount("EUR"); m != 999 || c != "EUR" {
		t.Errorf("EUR site: %d %s", m, c)
	}
	if m, c := ev.Amount("USD"); m != 1083 || c != "USD" {
		t.Errorf("USD site: %d %s", m, c)
	}
	if m, c := ev.Amount("GBP"); m != 999 || c != "EUR" {
		t.Errorf("GBP site keeps purchase currency: %d %s", m, c)
	}
	if ToMinor(1200, "JPY") != 1200 || ToMinor(1.234, "KWD") != 1234 {
		t.Error("minor units")
	}
}

func TestRefund(t *testing.T) {
	ev, _, _ := ParseEvent([]byte(`{"event":{"id":"e","type":"CANCELLATION","cancel_reason":"CUSTOMER_SUPPORT",
		"price":-10.83,"price_in_purchased_currency":-9.99,"currency":"EUR"}}`))
	if !ev.IsRefund() || ev.IsCharge() {
		t.Fatal("negative cancellation is a refund")
	}
	if m, _ := ev.Amount("EUR"); m != -999 {
		t.Fatalf("refund amount %d", m)
	}
}

func TestMRR(t *testing.T) {
	start := time.Date(2026, 2, 1, 0, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		end  time.Time
		want int64
	}{
		{start.AddDate(0, 1, 0), 999},  // 28-day February is still one month
		{start.AddDate(1, 0, 0), 83},   // yearly: 9.99 / 12
		{start.AddDate(0, 0, 7), 4329}, // weekly: 9.99 * 52 / 12
	} {
		ev := Event{PurchasedAt: start, ExpiresAt: tc.end, PurchasedPrice: 9.99, Price: 9.99, Currency: "EUR"}
		if got, _, ok := ev.MRRMinor("EUR"); !ok || got != tc.want {
			t.Errorf("period to %s: got %d want %d", tc.end.Format(time.DateOnly), got, tc.want)
		}
	}
	if _, _, ok := (Event{}).MRRMinor("EUR"); ok {
		t.Error("unknown period")
	}
}

func TestAuthorized(t *testing.T) {
	s := NewSecret()
	if !Authorized(s, s) || !Authorized("Bearer "+s, s) || Authorized("Bearer x", s) || Authorized("", "") {
		t.Fatal("authorization check")
	}
}
