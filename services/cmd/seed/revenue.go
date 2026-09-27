package main

import (
	"context"
	crand "crypto/rand"
	"encoding/base64"
	"math/rand/v2"
	"time"

	"github.com/ClickHouse/clickhouse-go/v2/lib/driver"
	"github.com/google/uuid"

	"keen/internal/collector"
	"keen/internal/revenue"
)

type plan struct {
	id, name string
	amount   int64 // minor units
	monthly  bool
}

var plans = newWeighted[plan](
	plan{"prod_starter", "Starter", 1900, true}, 60,
	plan{"prod_pro", "Pro", 4900, true}, 30,
	plan{"prod_lifetime", "Lifetime", 29900, false}, 10,
)

// conversion probability by source: some channels bring buyers, others browsers.
var conversionBySource = map[string]float64{
	"Newsletter": 0.09, "Hacker News": 0.02, "Reddit": 0.025, "Google": 0.035, "ChatGPT": 0.06,
	"Direct": 0.04, "GitHub": 0.05, "LinkedIn": 0.03, "Product Hunt": 0.03,
}

type revenueSeed struct {
	siteID   uuid.UUID
	currency string
	payments [][]any
	attr     [][]any
	subs     [][]any
	vitals   [][]any
	count    int
}

func randomRef() string {
	b := make([]byte, 16)
	_, _ = crand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

// maybeConvert turns some visits that reached pricing or signup into paying
// customers: a first payment, monthly renewals until churn, rare refunds,
// first-touch attribution and a $purchase event in the session.
func (r *revenueSeed) maybeConvert(w *collector.BatchWriter, s seededSession) {
	reachedIntent := false
	for _, p := range s.pages {
		reachedIntent = reachedIntent || p == "/pricing" || p == "/signup"
	}
	r.vitals = append(r.vitals, s.vitals...)
	pConv, ok := conversionBySource[s.entry.Source]
	if !ok {
		pConv = 0.02
	}
	if !reachedIntent || rand.Float64() > pConv*2.5*lcpConversionFactor(s.landingLCP) {
		return
	}
	r.count++
	customer := randomRef()
	pl := plans.pick()
	at := s.lastAt.Add(time.Duration(30+rand.IntN(240)) * time.Second)

	w.Add(collector.Event{SiteID: r.siteID, TS: at, ID: uuid.Must(uuid.NewV7()), Name: revenue.PurchaseEvent,
		VisitorID: s.visitor, SessionID: s.session, Pathname: s.pages[len(s.pages)-1], Entry: s.entry})
	e := s.entry
	r.attr = append(r.attr, []any{r.siteID, customer, s.session, s.visitor, s.start, e.Source, e.Medium, e.Campaign,
		e.Referrer, e.LandingPage, e.Country, e.Region, e.Device, "first_touch", uint64(time.Now().UnixNano())})

	now := time.Now().UTC()
	var ended *time.Time
	for n, t := 0, at; !t.After(now); n, t = n+1, t.AddDate(0, 1, 0) {
		obj := randomRef()
		r.payments = append(r.payments, []any{r.siteID, t, "ch_seed_" + obj, "payment", pl.amount, r.currency,
			customer, "", pl.id, pl.name, uint64(t.UnixNano())})
		if rand.Float64() < 0.02 {
			r.payments = append(r.payments, []any{r.siteID, t.Add(48 * time.Hour), "ch_seed_" + obj + ":refund", "refund",
				-pl.amount, r.currency, customer, "", "", "", uint64(t.UnixNano())})
		}
		if !pl.monthly {
			break
		}
		if n > 0 && rand.Float64() < 0.06 {
			end := t.AddDate(0, 1, 0)
			ended = &end
			break
		}
	}
	if pl.monthly {
		status := "active"
		if ended != nil {
			status = "canceled"
		}
		r.subs = append(r.subs, []any{r.siteID, randomRef(), customer, status, pl.amount, r.currency, at, ended,
			uint64(time.Now().UnixNano())})
	}
}

func (r *revenueSeed) flush(ctx context.Context, conn driver.Conn) error {
	insert := func(sql string, rows [][]any) error {
		if len(rows) == 0 {
			return nil
		}
		b, err := conn.PrepareBatch(ctx, sql)
		if err != nil {
			return err
		}
		for _, row := range rows {
			if err := b.Append(row...); err != nil {
				return err
			}
		}
		return b.Send()
	}
	if err := insert(`INSERT INTO revenue_events (site_id, ts, stripe_object_id, type, amount_minor, currency,
		customer_ref, subscription_ref, product_id, product_name, version)`, r.payments); err != nil {
		return err
	}
	if err := insert(`INSERT INTO customer_attribution (site_id, customer_ref, session_id, visitor_id, touched_at,
		source, medium, campaign, referrer_domain, landing_page, country, region, device_type, model, version)`, r.attr); err != nil {
		return err
	}
	if err := insert(`INSERT INTO web_vitals (site_id, ts, session_id, pathname, device_type, country,
		lcp, inp, cls, fcp, ttfb)`, r.vitals); err != nil {
		return err
	}
	return insert(`INSERT INTO subscriptions (site_id, subscription_ref, customer_ref, status, mrr_minor, currency,
		started_at, ended_at, version)`, r.subs)
}

// seededSession describes a written visit, for revenue generation.
type seededSession struct {
	visitor, session uint64
	entry            collector.Entry
	pages            []string
	start, lastAt    time.Time
	vitals           [][]any // web_vitals rows for the page loads
	landingLCP       float32
}
