package stripe

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"
)

// SignatureTolerance is the maximum age of a webhook signature.
const SignatureTolerance = 5 * time.Minute

var (
	ErrBadSignature = errors.New("stripe: invalid webhook signature")
	ErrStale        = errors.New("stripe: webhook timestamp outside tolerance")
)

// VerifySignature checks a Stripe-Signature header ("t=…,v1=…") against the
// raw payload and endpoint secret.
func VerifySignature(payload []byte, header, secret string, now time.Time) error {
	var ts int64
	var sigs [][]byte
	for _, part := range strings.Split(header, ",") {
		k, v, ok := strings.Cut(strings.TrimSpace(part), "=")
		if !ok {
			continue
		}
		switch k {
		case "t":
			ts, _ = strconv.ParseInt(v, 10, 64)
		case "v1":
			if b, err := hex.DecodeString(v); err == nil {
				sigs = append(sigs, b)
			}
		}
	}
	if ts == 0 || len(sigs) == 0 {
		return ErrBadSignature
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(strconv.FormatInt(ts, 10)))
	mac.Write([]byte("."))
	mac.Write(payload)
	want := mac.Sum(nil)
	valid := false
	for _, s := range sigs {
		valid = valid || hmac.Equal(s, want)
	}
	if !valid {
		return ErrBadSignature
	}
	if d := now.Sub(time.Unix(ts, 0)); d > SignatureTolerance || d < -SignatureTolerance {
		return ErrStale
	}
	return nil
}

// Sign produces a Stripe-Signature header; used by tests and dev tooling.
func Sign(payload []byte, secret string, at time.Time) string {
	ts := strconv.FormatInt(at.Unix(), 10)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(ts + "."))
	mac.Write(payload)
	return "t=" + ts + ",v1=" + hex.EncodeToString(mac.Sum(nil))
}

// RefKey is the metadata key sites use to pass Keen Analytics' attribution ref.
const RefKey = "keen_ref"

// Event is the minimal, personal-data-free form of a webhook event that is
// queued for processing.
type Event struct {
	ID       string    `json:"id"`
	Type     string    `json:"type"`
	Created  time.Time `json:"created"`
	Livemode bool      `json:"livemode"`
	// ObjectID is the ID of the event's object (charge, session, ...).
	ObjectID string `json:"object_id"`
	// Ref is the attribution token found on the object, if any.
	Ref string `json:"ref,omitempty"`
	// Customer and PaymentIntent are Stripe IDs; they are only used to derive
	// site-scoped customer references and are not stored.
	Customer      string             `json:"customer,omitempty"`
	PaymentIntent string             `json:"payment_intent,omitempty"`
	Subscription  *SubscriptionState `json:"subscription,omitempty"`
}

// SubscriptionState is what Keen Analytics keeps of a subscription.
type SubscriptionState struct {
	Status    string     `json:"status"`
	MRRMinor  int64      `json:"mrr_minor"`
	Currency  string     `json:"currency"`
	StartedAt time.Time  `json:"started_at"`
	EndedAt   *time.Time `json:"ended_at,omitempty"`
}

type rawEvent struct {
	ID       string `json:"id"`
	Type     string `json:"type"`
	Created  int64  `json:"created"`
	Livemode bool   `json:"livemode"`
	Data     struct {
		Object json.RawMessage `json:"object"`
	} `json:"data"`
}

// object lists the union of the few fields read from any object type.
type object struct {
	ID                string            `json:"id"`
	ClientReferenceID string            `json:"client_reference_id"`
	Customer          Expandable        `json:"customer"`
	PaymentIntent     Expandable        `json:"payment_intent"`
	Metadata          map[string]string `json:"metadata"`
	// Subscriptions
	Status    string `json:"status"`
	StartDate int64  `json:"start_date"`
	EndedAt   int64  `json:"ended_at"`
	Currency  string `json:"currency"`
	Items     struct {
		Data []struct {
			Quantity int64 `json:"quantity"`
			Price    struct {
				UnitAmount int64 `json:"unit_amount"`
				Recurring  struct {
					Interval      string `json:"interval"`
					IntervalCount int64  `json:"interval_count"`
				} `json:"recurring"`
			} `json:"price"`
		} `json:"data"`
	} `json:"items"`
}

// ParseEvent reduces a verified webhook payload to an Event. Unhandled event
// types return ok=false.
func ParseEvent(payload []byte) (Event, bool, error) {
	var raw rawEvent
	if err := json.Unmarshal(payload, &raw); err != nil {
		return Event{}, false, err
	}
	handled := false
	for _, t := range WebhookEvents {
		handled = handled || t == raw.Type
	}
	if !handled || raw.ID == "" {
		return Event{}, false, nil
	}
	var obj object
	if err := json.Unmarshal(raw.Data.Object, &obj); err != nil {
		return Event{}, false, err
	}
	ev := Event{
		ID: raw.ID, Type: raw.Type, Created: time.Unix(raw.Created, 0).UTC(), Livemode: raw.Livemode,
		ObjectID: obj.ID, Ref: obj.Metadata[RefKey], PaymentIntent: obj.PaymentIntent.ID,
	}
	switch {
	case strings.HasPrefix(raw.Type, "customer.subscription."):
		ev.Customer = obj.Customer.ID
		ev.Subscription = subscriptionState(obj)
	case strings.HasPrefix(raw.Type, "customer."):
		ev.Customer = obj.ID
	default:
		ev.Customer = obj.Customer.ID
	}
	if raw.Type == "payment_intent.succeeded" {
		ev.PaymentIntent = obj.ID
	}
	if raw.Type == "checkout.session.completed" && obj.ClientReferenceID != "" {
		ev.Ref = obj.ClientReferenceID
	}
	return ev, true, nil
}

func subscriptionState(o object) *SubscriptionState {
	s := &SubscriptionState{Status: o.Status, Currency: strings.ToUpper(o.Currency), StartedAt: time.Unix(o.StartDate, 0).UTC()}
	if o.EndedAt > 0 {
		t := time.Unix(o.EndedAt, 0).UTC()
		s.EndedAt = &t
	}
	for _, it := range o.Items.Data {
		qty := max(it.Quantity, 1)
		n := max(it.Price.Recurring.IntervalCount, 1)
		amount := float64(it.Price.UnitAmount*qty) / float64(n)
		switch it.Price.Recurring.Interval {
		case "year":
			amount /= 12
		case "week":
			amount = amount * 52 / 12
		case "day":
			amount = amount * 365 / 12
		}
		s.MRRMinor += int64(amount + 0.5)
	}
	return s
}
