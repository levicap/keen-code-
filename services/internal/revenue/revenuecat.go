package revenue

import (
	"context"
	"time"

	"github.com/google/uuid"

	"keen/internal/attribution"
	"keen/internal/ch"
	"keen/internal/revenuecat"
	"keen/internal/tenant"
)

// RevenueCatJob is the queued form of a RevenueCat event. The app user,
// transaction and subscription IDs are replaced by site-scoped references
// before queueing, so the job queue never holds raw identifiers.
type RevenueCatJob struct {
	revenuecat.Event
}

// rcRef namespaces RevenueCat IDs so they can't collide with Stripe's.
func rcRef(siteKey []byte, id string) string {
	if id == "" {
		return ""
	}
	return attribution.CustomerRef(siteKey, "revenuecat:"+id)
}

// NewRevenueCatJob minimizes a parsed event for the queue.
func NewRevenueCatJob(siteKey []byte, ev revenuecat.Event) RevenueCatJob {
	ev.AppUserID = rcRef(siteKey, ev.AppUserID)
	ev.TransactionID = rcRef(siteKey, ev.TransactionID)
	ev.OriginalTransactID = rcRef(siteKey, ev.OriginalTransactID)
	return RevenueCatJob{Event: ev}
}

// HandleRevenueCat processes one RevenueCat event. Returning an error makes
// the job retry.
func (p *Processor) HandleRevenueCat(ctx context.Context, siteID uuid.UUID, job RevenueCatJob) error {
	sc, err := p.loadSite(ctx, siteID, "revenuecat_connections")
	if err != nil {
		return err
	}
	if sc == nil {
		p.Log.Info("revenuecat event for disconnected or deleted site ignored", "site_id", siteID, "type", job.Type)
		return nil
	}
	if err := p.revenueCat(ctx, sc, job); err != nil {
		return err
	}
	_, err = p.Pool.Exec(ctx, `UPDATE revenuecat_connections SET last_event_at = now() WHERE site_id = $1`, siteID)
	return err
}

func (p *Processor) revenueCat(ctx context.Context, sc *siteContext, job RevenueCatJob) error {
	ev := job.Event
	if ev.Type == "TEST" || ev.AppUserID == "" {
		return nil
	}
	version := uint64(ev.At.UnixNano())
	objectID := "revenuecat:" + ev.TransactionID
	if ev.TransactionID == "" {
		objectID = "revenuecat:event:" + ev.ID
	}

	switch {
	case ev.IsCharge():
		amount, currency := ev.Amount(sc.currency)
		at := ev.PurchasedAt
		if at.IsZero() {
			at = ev.At
		}
		if err := p.insertRevenue(ctx, sc, revenueRow{
			ts: at, objectID: objectID, kind: "payment", amount: amount, currency: currency, country: ev.Country,
			customerRef: ev.AppUserID, productID: ev.ProductID, productName: ev.ProductID, version: version,
		}); err != nil {
			return err
		}
	case ev.IsRefund():
		amount, currency := ev.Amount(sc.currency)
		if amount > 0 {
			amount = -amount
		}
		if err := p.insertRevenue(ctx, sc, revenueRow{
			ts: ev.At, objectID: objectID + ":refund", kind: "refund", amount: amount, currency: currency, country: ev.Country,
			customerRef: ev.AppUserID, productID: ev.ProductID, productName: ev.ProductID, version: version,
		}); err != nil {
			return err
		}
	}

	if err := p.revenueCatSubscription(ctx, sc, ev); err != nil {
		return err
	}

	// A new purchase is also recorded as a $purchase in the visit that
	// brought the user, for funnels and goals.
	purchase := ""
	if ev.IsCharge() && (ev.Type == "INITIAL_PURCHASE" || ev.Type == "NON_RENEWING_PURCHASE") {
		purchase = objectID
	}
	refAt := ev.RefAt
	if refAt.IsZero() || refAt.After(ev.At) {
		refAt = ev.At
	}
	return p.attributeAt(ctx, sc, ev.Ref, []string{ev.AppUserID}, refAt, ev.At, purchase)
}

// revenueCatSubscription records the subscription's latest state. Events
// that don't carry the price (cancellation, billing issues) leave it as is:
// a cancelled subscription keeps running until it expires.
func (p *Processor) revenueCatSubscription(ctx context.Context, sc *siteContext, ev revenuecat.Event) error {
	if ev.OriginalTransactID == "" || ev.ExpiresAt.IsZero() {
		return nil // not a subscription
	}
	var status string
	var mrr int64
	var currency string
	var endedAt *time.Time
	switch {
	case ev.Type == "EXPIRATION" || ev.IsRefund():
		status, endedAt = "canceled", &ev.At
		_, currency = ev.Amount(sc.currency)
	case ev.PeriodType == "TRIAL" && (ev.Type == "INITIAL_PURCHASE" || ev.Type == "PRODUCT_CHANGE" || ev.Type == "UNCANCELLATION"):
		status = "trialing"
		_, currency = ev.Amount(sc.currency)
	case ev.IsCharge():
		var ok bool
		if mrr, currency, ok = ev.MRRMinor(sc.currency); !ok {
			return nil
		}
		status = "active"
	default:
		return nil
	}

	started := ev.PurchasedAt
	var first time.Time
	if err := ch.For(p.CH, tenant.Scope{OrgID: sc.orgID, SiteID: sc.siteID}).QueryRow(ctx,
		`SELECT min(started_at) FROM subscriptions FINAL WHERE `+ch.SiteFilter+` AND subscription_ref = {ref:String}`,
		ch.Params{"ref": ev.OriginalTransactID}).Scan(&first); err != nil {
		return err
	}
	if !first.IsZero() && first.Unix() > 0 && (started.IsZero() || first.Before(started)) {
		started = first
	}
	if started.IsZero() {
		started = ev.At
	}

	b, err := p.CH.PrepareBatch(ctx, `INSERT INTO subscriptions (site_id, subscription_ref, customer_ref, status,
		mrr_minor, currency, started_at, ended_at, version)`)
	if err != nil {
		return err
	}
	if err := b.Append(sc.siteID, ev.OriginalTransactID, ev.AppUserID, status, mrr, currency, started, endedAt,
		uint64(ev.At.UnixNano())); err != nil {
		return err
	}
	return b.Send()
}
