// Package revenue turns Stripe webhook events into revenue rows and
// first-touch attribution, keeping customer data separate from traffic data.
package revenue

import (
	"strings"
	"time"

	"keen/internal/attribution"
	"keen/internal/stripe"
)

// Job is the queued form of a Stripe event. Stripe customer and payment
// intent IDs are replaced by site-scoped references before queueing, so the
// job queue never holds raw Stripe identifiers.
type Job struct {
	EventID string    `json:"event_id"`
	Type    string    `json:"type"`
	Created time.Time `json:"created"`
	// ChargeID is kept only for charge events, which must be fetched from
	// Stripe. Other objects (customers, subscriptions, sessions) are carried
	// as ObjectRef, a site-scoped HMAC.
	ChargeID         string                    `json:"charge_id,omitempty"`
	ObjectRef        string                    `json:"object_ref,omitempty"`
	Ref              string                    `json:"ref,omitempty"`
	CustomerRef      string                    `json:"customer_ref,omitempty"`
	PaymentIntentRef string                    `json:"payment_intent_ref,omitempty"`
	Subscription     *stripe.SubscriptionState `json:"subscription,omitempty"`
}

// NewJob minimizes a parsed event for the queue.
func NewJob(siteKey []byte, ev stripe.Event) Job {
	j := Job{EventID: ev.ID, Type: ev.Type, Created: ev.Created, Ref: ev.Ref, Subscription: ev.Subscription}
	if strings.HasPrefix(ev.Type, "charge.") {
		j.ChargeID = ev.ObjectID
	} else if ev.ObjectID != "" {
		j.ObjectRef = attribution.CustomerRef(siteKey, ev.ObjectID)
	}
	if ev.Customer != "" {
		j.CustomerRef = attribution.CustomerRef(siteKey, ev.Customer)
	}
	if ev.PaymentIntent != "" {
		j.PaymentIntentRef = attribution.CustomerRef(siteKey, ev.PaymentIntent)
	}
	return j
}

// customerKeys are the references a payment or attribution may be recorded under.
func (j Job) customerKeys() []string {
	var keys []string
	for _, k := range []string{j.CustomerRef, j.PaymentIntentRef} {
		if k != "" {
			keys = append(keys, k)
		}
	}
	return keys
}
