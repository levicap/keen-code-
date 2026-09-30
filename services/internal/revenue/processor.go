package revenue

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/ClickHouse/clickhouse-go/v2/lib/driver"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/attribution"
	"keen/internal/ch"
	"keen/internal/secretbox"
	"keen/internal/stripe"
	"keen/internal/tenant"
)

// PurchaseEvent is the reserved event name recorded in a session when a
// payment is attributed to it. Tracker event names can't start with "$".
const PurchaseEvent = "$purchase"

// firstPartyLookback bounds how far back first-touch looks for a visitor's
// first session in first-party identity mode.
const firstPartyLookback = 30 * 24 * time.Hour

// ErrSessionNotFound is retried: the session's events may not be written yet.
var ErrSessionNotFound = errors.New("revenue: attributed session not found in events yet")

type Processor struct {
	Pool          *pgxpool.Pool
	CH            driver.Conn
	Box           *secretbox.Box
	StripeBaseURL string
	Log           *slog.Logger
	Now           func() time.Time
}

type siteContext struct {
	siteID       uuid.UUID
	orgID        uuid.UUID
	identityMode string
	currency     string
	siteKey      []byte
	stripe       *stripe.Client
}

func StripeKeyAD(siteID uuid.UUID) string     { return "stripe_key:" + siteID.String() }
func WebhookSecretAD(siteID uuid.UUID) string { return "stripe_webhook:" + siteID.String() }
func SiteKeyAD(siteID uuid.UUID) string       { return "site_key:" + siteID.String() }

// loadSite reads what processing needs about a site, or nil if the site is
// deleted or has no row in connections (the provider's connection table).
func (p *Processor) loadSite(ctx context.Context, siteID uuid.UUID, connections string) (*siteContext, error) {
	var sc siteContext
	var siteKeyCT []byte
	err := p.Pool.QueryRow(ctx, `
		SELECT s.organization_id, s.identity_mode, s.currency, k.key_ciphertext
		FROM sites s
		JOIN site_keys k ON k.site_id = s.id
		JOIN `+connections+` c ON c.site_id = s.id
		WHERE s.id = $1 AND s.deleted_at IS NULL`, siteID).Scan(&sc.orgID, &sc.identityMode, &sc.currency, &siteKeyCT)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	sc.siteID = siteID
	if sc.siteKey, err = p.Box.Open(siteKeyCT, SiteKeyAD(siteID)); err != nil {
		return nil, err
	}
	return &sc, nil
}

func (p *Processor) load(ctx context.Context, siteID uuid.UUID) (*siteContext, error) {
	sc, err := p.loadSite(ctx, siteID, "stripe_connections")
	if sc == nil || err != nil {
		return nil, err
	}
	var stripeKeyCT []byte
	if err := p.Pool.QueryRow(ctx, `SELECT key_ciphertext FROM stripe_connections WHERE site_id = $1`, siteID).
		Scan(&stripeKeyCT); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	key, err := p.Box.Open(stripeKeyCT, StripeKeyAD(siteID))
	if err != nil {
		return nil, err
	}
	sc.stripe = stripe.NewClient(string(key), p.StripeBaseURL)
	return sc, nil
}

// Handle processes one event. Returning an error makes the job retry.
func (p *Processor) Handle(ctx context.Context, siteID uuid.UUID, job Job) error {
	sc, err := p.load(ctx, siteID)
	if err != nil {
		return err
	}
	if sc == nil {
		p.Log.Info("stripe event for disconnected or deleted site ignored", "site_id", siteID, "type", job.Type)
		return nil
	}

	switch {
	case job.Type == "charge.succeeded" || job.Type == "charge.refunded":
		err = p.charge(ctx, sc, job)
	case job.Type == "checkout.session.completed" || job.Type == "payment_intent.succeeded":
		err = p.attribute(ctx, sc, job.Ref, job.customerKeys(), job.Created, purchaseKey(job.PaymentIntentRef, job.ObjectRef))
	case job.Type == "customer.created" || job.Type == "customer.updated":
		err = p.attribute(ctx, sc, job.Ref, job.customerKeys(), job.Created, "")
	case strings.HasPrefix(job.Type, "customer.subscription."):
		if err = p.subscription(ctx, sc, job); err == nil {
			err = p.attribute(ctx, sc, job.Ref, job.customerKeys(), job.Created, "")
		}
	}
	if err != nil {
		return err
	}
	_, err = p.Pool.Exec(ctx, `UPDATE stripe_connections SET last_event_at = now() WHERE site_id = $1`, siteID)
	return err
}

func (p *Processor) charge(ctx context.Context, sc *siteContext, job Job) error {
	c, err := sc.stripe.GetCharge(ctx, job.ChargeID)
	if err != nil {
		return err
	}
	// Payments are recorded under the customer if there is one, else the
	// payment intent (guest checkout), else the charge itself.
	key := c.Customer.ID
	if key == "" {
		key = c.PaymentIntent.ID
	}
	if key == "" {
		key = c.ID
	}
	customerRef := attribution.CustomerRef(sc.siteKey, key)
	amount, currency := c.Settlement()
	version := uint64(job.Created.UnixNano())

	if job.Type == "charge.refunded" {
		refunded := amount
		if c.Amount > 0 {
			refunded = amount * c.AmountRefunded / c.Amount
		}
		return p.insertRevenue(ctx, sc, revenueRow{
			ts: job.Created, objectID: c.ID + ":refund", kind: "refund", amount: -refunded, currency: currency,
			country: c.PaymentCountry(), customerRef: customerRef, version: version,
		})
	}

	product := p.product(ctx, sc, c)
	if err := p.insertRevenue(ctx, sc, revenueRow{
		ts: time.Unix(c.Created, 0).UTC(), objectID: c.ID, kind: "payment", amount: amount, currency: currency,
		country: c.PaymentCountry(), customerRef: customerRef, productID: product.ID, productName: product.Name, version: version,
	}); err != nil {
		return err
	}
	if ref := c.Metadata[stripe.RefKey]; ref != "" {
		piRef := ""
		if c.PaymentIntent.ID != "" {
			piRef = attribution.CustomerRef(sc.siteKey, c.PaymentIntent.ID)
		}
		return p.attribute(ctx, sc, ref, []string{customerRef}, time.Unix(c.Created, 0), purchaseKey(piRef, c.ID))
	}
	return nil
}

// product finds what was bought. Missing permissions or data are not errors:
// revenue is still recorded, just without a product.
func (p *Processor) product(ctx context.Context, sc *siteContext, c stripe.Charge) stripe.Product {
	var prod stripe.Product
	var err error
	switch {
	case c.Invoice.ID != "":
		prod, err = sc.stripe.InvoiceProduct(ctx, c.Invoice.ID)
	case c.PaymentIntent.ID != "":
		var cs stripe.CheckoutSession
		var found bool
		cs, found, err = sc.stripe.CheckoutSessionForPaymentIntent(ctx, c.PaymentIntent.ID)
		if err == nil && found {
			prod, err = sc.stripe.CheckoutProduct(ctx, cs.ID)
		}
	}
	if err != nil {
		p.Log.Warn("could not resolve product for charge", "site_id", sc.siteID, "err", err)
	}
	return prod
}

type revenueRow struct {
	ts                     time.Time
	objectID, kind         string
	amount                 int64
	currency               string
	country                string // payment country code
	customerRef            string
	productID, productName string
	version                uint64
}

func (p *Processor) insertRevenue(ctx context.Context, sc *siteContext, r revenueRow) error {
	b, err := p.CH.PrepareBatch(ctx, `INSERT INTO revenue_events (site_id, ts, stripe_object_id, type, amount_minor,
		currency, payment_country, customer_ref, subscription_ref, product_id, product_name, version)`)
	if err != nil {
		return err
	}
	if err := b.Append(sc.siteID, r.ts, r.objectID, r.kind, r.amount, r.currency, r.country, r.customerRef, "",
		r.productID, r.productName, r.version); err != nil {
		return err
	}
	return b.Send()
}

func (p *Processor) subscription(ctx context.Context, sc *siteContext, job Job) error {
	s := job.Subscription
	if s == nil || job.CustomerRef == "" {
		return nil
	}
	b, err := p.CH.PrepareBatch(ctx, `INSERT INTO subscriptions (site_id, subscription_ref, customer_ref, status,
		mrr_minor, currency, started_at, ended_at, version)`)
	if err != nil {
		return err
	}
	if err := b.Append(sc.siteID, job.ObjectRef, job.CustomerRef, s.Status,
		s.MRRMinor, s.Currency, s.StartedAt, s.EndedAt, uint64(job.Created.UnixNano())); err != nil {
		return err
	}
	return b.Send()
}

// touch is a session's entry attributes.
type touch struct {
	At                                          time.Time
	Source, Medium, Campaign, Referrer, Landing string
	Country, Region, Device, Browser, OS        string
	LastPage                                    string
	LastAt                                      time.Time // last activity in the session
	SessionID, VisitorID                        uint64
}

const touchColumns = `min(ts), argMin(source, ts), argMin(medium, ts), argMin(campaign, ts), argMin(referrer_domain, ts),
	argMin(landing_page, ts), argMin(country, ts), argMin(region, ts), argMin(device_type, ts), argMin(browser, ts),
	argMin(os, ts), argMax(pathname, ts), max(ts), count()`

func scanTouch(row driver.Row, t *touch) (uint64, error) {
	var n uint64
	err := row.Scan(&t.At, &t.Source, &t.Medium, &t.Campaign, &t.Referrer, &t.Landing, &t.Country, &t.Region,
		&t.Device, &t.Browser, &t.OS, &t.LastPage, &t.LastAt, &n)
	return n, err
}

// sessionTouch reads a session's entry attributes from its events.
func (p *Processor) sessionTouch(ctx context.Context, sc *siteContext, sessionID uint64) (touch, error) {
	t := touch{SessionID: sessionID}
	n, err := scanTouch(ch.For(p.CH, tenant.Scope{OrgID: sc.orgID, SiteID: sc.siteID}).QueryRow(ctx,
		`SELECT `+touchColumns+` FROM events WHERE `+ch.SiteFilter+` AND session_id = {session:UInt64} AND name != '`+PurchaseEvent+`'`,
		ch.Params{"session": fmt.Sprint(sessionID)}), &t)
	if err != nil {
		return t, err
	}
	if n == 0 {
		return t, ErrSessionNotFound
	}
	return t, nil
}

// firstTouch finds the session that first brought the visitor. In cookieless
// mode that is the referenced session itself (visitor IDs change daily); in
// first-party mode it is the visitor's earliest session in the lookback.
func (p *Processor) firstTouch(ctx context.Context, sc *siteContext, ref attribution.Ref, refSession touch, at time.Time) (touch, error) {
	if sc.identityMode != "first_party" {
		return refSession, nil
	}
	var first struct {
		Session uint64 `ch:"session_id"`
	}
	err := ch.For(p.CH, tenant.Scope{OrgID: sc.orgID, SiteID: sc.siteID}).QueryRow(ctx, `
		SELECT session_id FROM events WHERE `+ch.SiteFilter+` AND visitor_id = {visitor:UInt64}
		  AND ts >= {from:DateTime64(6)} AND ts <= {at:DateTime64(6)}
		ORDER BY ts LIMIT 1`, ch.Params{
		"visitor": fmt.Sprint(ref.VisitorID),
		"from":    at.Add(-firstPartyLookback).UTC().Format("2006-01-02 15:04:05.000000"),
		"at":      at.UTC().Format("2006-01-02 15:04:05.000000"),
	}).Scan(&first.Session)
	if err != nil || first.Session == 0 || first.Session == refSession.SessionID {
		return refSession, nil
	}
	return p.sessionTouch(ctx, sc, first.Session)
}

// attribute links customer references to the visit identified by the ref
// token, keeping the earliest touch per customer. If purchaseKey is set, a
// $purchase event is recorded in the referenced session (once per key) so
// funnels and goals can use purchases.
func (p *Processor) attribute(ctx context.Context, sc *siteContext, token string, customerRefs []string, at time.Time, purchaseKey string) error {
	return p.attributeAt(ctx, sc, token, customerRefs, at, at, purchaseKey)
}

// attributeAt is attribute with the token checked at tokenAt: when the token
// was handed over, which can be well before the purchase (an app user who
// buys days after installing).
func (p *Processor) attributeAt(ctx context.Context, sc *siteContext, token string, customerRefs []string, tokenAt, at time.Time, purchaseKey string) error {
	if token == "" || len(customerRefs) == 0 {
		return nil
	}
	ref, err := attribution.Verify(sc.siteKey, sc.siteID, token, tokenAt)
	if err != nil {
		// A bad or expired token will never become valid; don't retry.
		p.Log.Info("attribution ref rejected", "site_id", sc.siteID, "reason", err.Error())
		return nil
	}
	refSession, err := p.sessionTouch(ctx, sc, ref.SessionID)
	if err != nil {
		return err
	}
	refSession.VisitorID = ref.VisitorID
	first, err := p.firstTouch(ctx, sc, ref, refSession, at)
	if err != nil {
		return err
	}
	first.VisitorID = ref.VisitorID

	for _, cref := range customerRefs {
		var changed bool
		err := p.Pool.QueryRow(ctx, `
			INSERT INTO attribution_links (site_id, organization_id, customer_ref, session_id, visitor_id, touched_at)
			VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (site_id, customer_ref) DO UPDATE
			   SET session_id = EXCLUDED.session_id, visitor_id = EXCLUDED.visitor_id, touched_at = EXCLUDED.touched_at
			 WHERE EXCLUDED.touched_at < attribution_links.touched_at
			RETURNING true`, sc.siteID, sc.orgID, cref, int64(first.SessionID), int64(first.VisitorID), first.At).Scan(&changed)
		if errors.Is(err, pgx.ErrNoRows) {
			continue // an earlier touch is already recorded
		}
		if err != nil {
			return err
		}
		if err := p.writeAttribution(ctx, sc, cref, first); err != nil {
			return err
		}
	}
	if purchaseKey != "" {
		return p.recordPurchase(ctx, sc, refSession, at, purchaseKey)
	}
	return nil
}

func (p *Processor) writeAttribution(ctx context.Context, sc *siteContext, customerRef string, t touch) error {
	b, err := p.CH.PrepareBatch(ctx, `INSERT INTO customer_attribution (site_id, customer_ref, session_id, visitor_id,
		touched_at, source, medium, campaign, referrer_domain, landing_page, country, region, device_type, model, version)`)
	if err != nil {
		return err
	}
	if err := b.Append(sc.siteID, customerRef, t.SessionID, t.VisitorID, t.At, t.Source, t.Medium, t.Campaign,
		t.Referrer, t.Landing, t.Country, t.Region, t.Device, "first_touch", uint64(p.Now().UnixNano())); err != nil {
		return err
	}
	return b.Send()
}

// purchaseKey identifies one payment across the events that describe it
// (checkout session, payment intent, charge), so it is recorded once.
func purchaseKey(paymentIntentRef, objectID string) string {
	if paymentIntentRef != "" {
		return paymentIntentRef
	}
	return objectID
}

var purchaseNS = uuid.MustParse("7b4f2c1e-9a0d-4d55-8a57-3f2e1c9b6a10")

func (p *Processor) recordPurchase(ctx context.Context, sc *siteContext, session touch, at time.Time, key string) error {
	id := uuid.NewSHA1(purchaseNS, []byte(sc.siteID.String()+":"+key))
	var exists uint64
	if err := ch.For(p.CH, tenant.Scope{OrgID: sc.orgID, SiteID: sc.siteID}).QueryRow(ctx,
		`SELECT count() FROM events WHERE `+ch.SiteFilter+` AND event_id = {id:UUID}`, ch.Params{"id": id.String()}).
		Scan(&exists); err != nil {
		return err
	}
	if exists > 0 {
		return nil
	}
	b, err := p.CH.PrepareBatch(ctx, `INSERT INTO events (site_id, ts, event_id, name, visitor_id, session_id, pathname,
		props, source, medium, campaign, referrer_domain, landing_page, country, region, device_type, browser, os)`)
	if err != nil {
		return err
	}
	// Stripe timestamps have one-second precision; a purchase can't precede
	// the session's last activity, which funnels rely on for ordering.
	if !at.After(session.LastAt) {
		at = session.LastAt.Add(time.Millisecond)
	}
	if err := b.Append(sc.siteID, at, id, PurchaseEvent, session.VisitorID, session.SessionID, session.LastPage,
		map[string]string{}, session.Source, session.Medium, session.Campaign, session.Referrer, session.Landing,
		session.Country, session.Region, session.Device, session.Browser, session.OS); err != nil {
		return err
	}
	return b.Send()
}
