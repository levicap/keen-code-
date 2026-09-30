// Package revenuecat parses RevenueCat webhooks: in-app purchases and
// subscriptions from the App Store, Google Play, Stripe and RevenueCat Web
// Billing, reported by RevenueCat.
//
// RevenueCat has no signatures; each webhook carries the Authorization header
// value configured in its dashboard, which Keen Analytics generates per site.
package revenuecat

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"math"
	"strings"
	"time"
)

// RefAttribute is the subscriber attribute apps set to the attribution ref
// from keen.ref(), linking the purchase to the visit that brought the user.
const RefAttribute = "keen_ref"

// NewSecret returns a random webhook authorization secret.
func NewSecret() string {
	b := make([]byte, 24)
	_, _ = rand.Read(b)
	return "rcwh_" + base64.RawURLEncoding.EncodeToString(b)
}

// Authorized reports whether the Authorization header carries secret, either
// bare or as a bearer token.
func Authorized(header, secret string) bool {
	header = strings.TrimSpace(header)
	if after, ok := strings.CutPrefix(header, "Bearer "); ok {
		header = strings.TrimSpace(after)
	}
	return secret != "" && subtle.ConstantTimeCompare([]byte(header), []byte(secret)) == 1
}

// Event is the part of a RevenueCat webhook event Keen Analytics uses.
// Personal data RevenueCat may send (emails, display names, other subscriber
// attributes) is never read.
type Event struct {
	ID                 string
	Type               string
	At                 time.Time
	Sandbox            bool
	AppUserID          string // original_app_user_id: stable across aliases
	ProductID          string
	PeriodType         string // NORMAL, TRIAL, INTRO, PROMOTIONAL, PREPAID
	PurchasedAt        time.Time
	ExpiresAt          time.Time // zero for non-subscription purchases
	Price              float64   // in USD; negative for refunds
	PurchasedPrice     float64   // in Currency; negative for refunds
	Currency           string    // upper-case ISO code
	Country            string    // store country, two letters
	TransactionID      string
	OriginalTransactID string // identifies the subscription
	CancelReason       string
	Ref                string    // keen_ref subscriber attribute
	RefAt              time.Time // when the app set keen_ref
}

type msTime int64

func (m msTime) time() time.Time {
	if m <= 0 {
		return time.Time{}
	}
	return time.UnixMilli(int64(m)).UTC()
}

type wire struct {
	Event struct {
		ID                       string   `json:"id"`
		Type                     string   `json:"type"`
		EventTimestampMs         msTime   `json:"event_timestamp_ms"`
		Environment              string   `json:"environment"`
		AppUserID                string   `json:"app_user_id"`
		OriginalAppUserID        string   `json:"original_app_user_id"`
		ProductID                string   `json:"product_id"`
		PeriodType               string   `json:"period_type"`
		PurchasedAtMs            msTime   `json:"purchased_at_ms"`
		ExpirationAtMs           msTime   `json:"expiration_at_ms"`
		Price                    *float64 `json:"price"`
		PriceInPurchasedCurrency *float64 `json:"price_in_purchased_currency"`
		Currency                 string   `json:"currency"`
		CountryCode              string   `json:"country_code"`
		TransactionID            string   `json:"transaction_id"`
		OriginalTransactionID    string   `json:"original_transaction_id"`
		CancelReason             string   `json:"cancel_reason"`
		SubscriberAttributes     map[string]struct {
			Value       string `json:"value"`
			UpdatedAtMs msTime `json:"updated_at_ms"`
		} `json:"subscriber_attributes"`
	} `json:"event"`
}

// handled are the event types that change revenue, subscriptions or
// attribution. TEST is accepted so the dashboard can confirm the setup.
var handled = map[string]bool{
	"TEST": true, "INITIAL_PURCHASE": true, "RENEWAL": true, "NON_RENEWING_PURCHASE": true,
	"PRODUCT_CHANGE": true, "UNCANCELLATION": true, "CANCELLATION": true, "EXPIRATION": true,
}

// ParseEvent decodes a webhook body. handled is false for event types Keen
// Analytics doesn't use.
func ParseEvent(payload []byte) (ev Event, isHandled bool, err error) {
	var w wire
	if err := json.Unmarshal(payload, &w); err != nil {
		return ev, false, err
	}
	e := w.Event
	if e.ID == "" || e.Type == "" {
		return ev, false, errMissing
	}
	ev = Event{
		ID: e.ID, Type: e.Type, At: e.EventTimestampMs.time(), Sandbox: strings.EqualFold(e.Environment, "SANDBOX"),
		AppUserID: e.OriginalAppUserID, ProductID: e.ProductID, PeriodType: strings.ToUpper(e.PeriodType),
		PurchasedAt: e.PurchasedAtMs.time(), ExpiresAt: e.ExpirationAtMs.time(),
		Currency: strings.ToUpper(e.Currency), Country: strings.ToUpper(e.CountryCode),
		TransactionID: e.TransactionID, OriginalTransactID: e.OriginalTransactionID, CancelReason: e.CancelReason,
	}
	if ev.AppUserID == "" {
		ev.AppUserID = e.AppUserID
	}
	if ev.At.IsZero() {
		ev.At = time.Now().UTC()
	}
	if len(ev.Country) != 2 {
		ev.Country = ""
	}
	if e.Price != nil {
		ev.Price = *e.Price
	}
	if e.PriceInPurchasedCurrency != nil {
		ev.PurchasedPrice = *e.PriceInPurchasedCurrency
	} else if ev.Currency == "" || ev.Currency == "USD" {
		ev.PurchasedPrice, ev.Currency = ev.Price, "USD"
	}
	if a, ok := e.SubscriberAttributes[RefAttribute]; ok {
		ev.Ref, ev.RefAt = strings.TrimSpace(a.Value), a.UpdatedAtMs.time()
	}
	return ev, handled[ev.Type], nil
}

type parseError string

func (e parseError) Error() string { return string(e) }

const errMissing = parseError("revenuecat: event id or type missing")

// IsRefund reports whether the event takes money back: RevenueCat sends
// refunds as a CANCELLATION with a negative price.
func (ev Event) IsRefund() bool {
	return ev.Type == "CANCELLATION" && (ev.Price < 0 || ev.PurchasedPrice < 0)
}

// IsCharge reports whether the event is money coming in.
func (ev Event) IsCharge() bool {
	switch ev.Type {
	case "INITIAL_PURCHASE", "RENEWAL", "NON_RENEWING_PURCHASE", "PRODUCT_CHANGE", "UNCANCELLATION":
		return ev.Price > 0 || ev.PurchasedPrice > 0
	}
	return false
}

// Amount returns the event's amount in minor units of the currency that
// matches the site's currency when possible: the purchase currency, else
// USD (RevenueCat always reports a USD price), else the purchase currency.
func (ev Event) Amount(siteCurrency string) (minor int64, currency string) {
	siteCurrency = strings.ToUpper(siteCurrency)
	price, cur := ev.PurchasedPrice, ev.Currency
	if cur != siteCurrency && siteCurrency == "USD" {
		price, cur = ev.Price, "USD"
	}
	if cur == "" {
		price, cur = ev.Price, "USD"
	}
	return ToMinor(price, cur), cur
}

// ToMinor converts a decimal amount to the currency's minor units.
func ToMinor(amount float64, currency string) int64 {
	return int64(math.Round(amount * math.Pow10(exponent(currency))))
}

func exponent(currency string) int {
	switch strings.ToUpper(currency) {
	case "BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF":
		return 0
	case "BHD", "JOD", "KWD", "OMR", "TND":
		return 3
	}
	return 2
}

// MRRMinor normalizes a subscription price to a monthly amount, from the
// length of the period it paid for. Common store periods (week, month,
// 2/3/6 months, year) are recognized exactly so month lengths don't make MRR
// wobble; anything else is scaled by days. ok is false when the period is
// unknown.
func (ev Event) MRRMinor(siteCurrency string) (mrr int64, currency string, ok bool) {
	if ev.ExpiresAt.IsZero() || ev.PurchasedAt.IsZero() || !ev.ExpiresAt.After(ev.PurchasedAt) {
		return 0, "", false
	}
	amount, cur := ev.Amount(siteCurrency)
	days := ev.ExpiresAt.Sub(ev.PurchasedAt).Hours() / 24
	const monthDays = 365.25 / 12
	perMonth := monthDays / days
	for _, p := range []struct{ days, perMonth float64 }{
		{7, 52.0 / 12}, {monthDays, 1}, {2 * monthDays, 1.0 / 2}, {3 * monthDays, 1.0 / 3},
		{6 * monthDays, 1.0 / 6}, {12 * monthDays, 1.0 / 12},
	} {
		if math.Abs(days-p.days) <= p.days*0.1 {
			perMonth = p.perMonth
			break
		}
	}
	return int64(math.Round(float64(amount) * perMonth)), cur, true
}
