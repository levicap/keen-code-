package analytics

import (
	"context"
	"strconv"
	"time"

	"keen/internal/ch"
	"keen/internal/tenant"
)

// MilestoneStats are the site-wide counts Milestone Quest measures progress
// with. They are whole-site aggregates (never a segment or a person), like
// the dashboard's headline totals.
type MilestoneStats struct {
	HasEvents       bool
	CustomEvents    uint64  // events the site sent itself (not pageviews or built-ins)
	Visitors30d     uint64  // unique visitors, last 30 days
	Sources7d       uint64  // different traffic sources, last 7 days
	Countries30d    uint64  // different visitor countries, last 30 days
	AttributedSales uint64  // payments credited to a visit
	Customers       uint64  // paying customers, ever
	Revenue         int64   // net revenue in the site currency, ever (minor units)
	NewCustomers30d uint64  // first payments in the last 30 days
	BestSourceRPV   float64 // best revenue per visitor of a source, last 30 days (minor units)
}

// minSourceVisitors keeps a source with a handful of visitors from winning
// "revenue per visitor" by luck.
const minSourceVisitors = 20

func (e *Engine) MilestoneStats(ctx context.Context, sc tenant.Scope, currency string, now time.Time) (MilestoneStats, error) {
	s := ch.For(e.conn, sc)
	p := ch.Params{
		"d30": now.Add(-30 * 24 * time.Hour).UTC().Format(chTime),
		"d7":  now.Add(-7 * 24 * time.Hour).UTC().Format(chTime),
		"cur": currency,
		"min": strconv.Itoa(minSourceVisitors),
	}
	var st MilestoneStats
	var total uint64
	if err := s.QueryRow(ctx, `
		SELECT count(),
		       countIf(name != 'pageview' AND NOT startsWith(name, '$')),
		       uniqIf(visitor_id, ts >= {d30:DateTime64(6)}),
		       uniqIf(source, ts >= {d7:DateTime64(6)} AND source != ''),
		       uniqIf(country, ts >= {d30:DateTime64(6)} AND country != '')
		FROM events WHERE `+ch.SiteFilter, p).
		Scan(&total, &st.CustomEvents, &st.Visitors30d, &st.Sources7d, &st.Countries30d); err != nil {
		return st, err
	}
	st.HasEvents = total > 0

	if err := s.QueryRow(ctx, `
		SELECT countIf(type = 'payment' AND customer_ref IN (
		           SELECT customer_ref FROM customer_attribution FINAL WHERE `+ch.SiteFilter+`)),
		       uniqIf(customer_ref, type = 'payment'),
		       toInt64(sumIf(amount_minor, currency = {cur:String}))
		FROM revenue_events FINAL WHERE `+ch.SiteFilter, p).
		Scan(&st.AttributedSales, &st.Customers, &st.Revenue); err != nil {
		return st, err
	}

	// First payments in the last 30 days: customers whose earliest payment
	// falls in the window.
	if err := s.QueryRow(ctx, `
		SELECT count() FROM (
			SELECT customer_ref, min(ts) AS first FROM revenue_events FINAL
			WHERE `+ch.SiteFilter+` AND type = 'payment' GROUP BY customer_ref)
		WHERE first >= {d30:DateTime64(6)}`, p).Scan(&st.NewCustomers30d); err != nil {
		return st, err
	}

	// Revenue per visitor of the best source in the last 30 days, among
	// sources with enough visitors.
	var best float64
	if err := s.QueryRow(ctx, `
		SELECT max(if(v.visitors >= {min:UInt64}, r.revenue / v.visitors, 0))
		FROM (SELECT a.source AS source, toFloat64(sum(r.amount_minor)) AS revenue
		      FROM (SELECT customer_ref, amount_minor FROM revenue_events FINAL
		            WHERE `+ch.SiteFilter+` AND currency = {cur:String} AND ts >= {d30:DateTime64(6)}) AS r
		      INNER JOIN (SELECT customer_ref, source FROM customer_attribution FINAL WHERE `+ch.SiteFilter+`) AS a
		      ON r.customer_ref = a.customer_ref
		      GROUP BY source) AS r
		INNER JOIN (SELECT source, toFloat64(uniq(visitor_id)) AS visitors FROM events
		            WHERE `+ch.SiteFilter+` AND ts >= {d30:DateTime64(6)} GROUP BY source) AS v
		ON r.source = v.source`, p).Scan(&best); err != nil {
		return st, err
	}
	st.BestSourceRPV = best
	return st, nil
}
