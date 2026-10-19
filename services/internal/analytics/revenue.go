package analytics

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"time"

	"keen/internal/ch"
	"keen/internal/privacy"
	"keen/internal/tenant"
)

// AttributionDims are the dimensions revenue can be broken down by through
// first-touch attribution (plus "product", which comes from Stripe).
var AttributionDims = map[string]string{
	"source":       "source",
	"medium":       "medium",
	"campaign":     "campaign",
	"referrer":     "referrer_domain",
	"landing_page": "landing_page",
	"country":      "country",
	"region":       "region",
	"device":       "device_type",
}

const Unattributed = "Unattributed"

// revenueFrom builds the revenue rows for the period, joined to first-touch
// attribution. Only attribution dimensions can filter revenue.
func (q Query) revenueFrom(currency string, attrCols ...string) (string, ch.Params) {
	return q.revenueSource(currency, false, attrCols...)
}

// revenueSource is revenueFrom, optionally over all time (payments only) to
// find each customer's first payment.
func (q Query) revenueSource(currency string, allTime bool, attrCols ...string) (string, ch.Params) {
	p := ch.Params{"from": q.From.UTC().Format(chTime), "to": q.To.UTC().Format(chTime), "cur": currency}
	colSet := map[string]bool{"customer_ref": true}
	for _, c := range attrCols {
		colSet[c] = true
	}
	var filters []string
	for i, f := range q.Filters {
		col, ok := AttributionDims[f.Dim]
		if !ok {
			continue
		}
		colSet[col] = true
		filters = append(filters, opCond("a."+col, f.Op, f.Values, fmt.Sprintf("f%d", i), p))
	}
	cols := make([]string, 0, len(colSet))
	for c := range colSet {
		cols = append(cols, c)
	}
	sort.Strings(cols)
	period := "AND ts >= {from:DateTime64(6)} AND ts < {to:DateTime64(6)}"
	if allTime {
		period = "AND type = 'payment'"
	}
	sql := fmt.Sprintf(`
		(SELECT customer_ref, amount_minor, type, ts, product_id, product_name, payment_country FROM revenue_events FINAL
		 WHERE %s %s AND currency = {cur:String}) AS r
		LEFT JOIN (SELECT %s FROM customer_attribution FINAL WHERE %s) AS a ON r.customer_ref = a.customer_ref`,
		ch.SiteFilter, period, strings.Join(cols, ", "), ch.SiteFilter)
	if len(filters) > 0 {
		sort.Strings(filters)
		sql += " WHERE " + strings.Join(filters, " AND ")
	}
	return sql, p
}

type RevenueTotals struct {
	Revenue           *int64   `json:"revenue"` // net of refunds, minor units
	Refunds           *int64   `json:"refunds"` // positive, minor units
	Payments          *uint64  `json:"payments"`
	Customers         *uint64  `json:"customers"`     // paying customers in the period
	NewCustomers      *uint64  `json:"new_customers"` // first payment in the period
	Visitors          *uint64  `json:"visitors"`
	RevenuePerVisitor *float64 `json:"revenue_per_visitor"`
	ConversionRate    *float64 `json:"conversion_rate"` // new customers / visitors
	Suppressed        bool     `json:"suppressed"`
}

type RevenueOverview struct {
	Currency    string        `json:"currency"`
	Current     RevenueTotals `json:"current"`
	Previous    RevenueTotals `json:"previous"`
	Subscribers *uint64       `json:"subscribers"` // active subscriptions now (unfiltered only)
	MRR         *int64        `json:"mrr"`
	// OtherCurrencyPayments counts payments settled in another currency,
	// which are excluded from the totals.
	OtherCurrencyPayments uint64 `json:"other_currency_payments"`
}

func (e *Engine) revenueTotals(ctx context.Context, sc tenant.Scope, q Query, currency string) (RevenueTotals, uint64, error) {
	s := ch.For(e.conn, sc)
	from, p := q.revenueFrom(currency)
	var revenue, refunds int64
	var payments, customers uint64
	if err := s.QueryRow(ctx, `
		SELECT toInt64(sum(r.amount_minor)), toInt64(-sumIf(r.amount_minor, r.type = 'refund')),
		       countIf(r.type = 'payment'), uniqExactIf(r.customer_ref, r.type = 'payment')
		FROM `+from, p).Scan(&revenue, &refunds, &payments, &customers); err != nil {
		return RevenueTotals{}, 0, err
	}

	// New customers: first-ever payment falls in the period.
	firstFrom, _ := q.revenueSource(currency, true)
	var newCustomers uint64
	if err := s.QueryRow(ctx, `
		SELECT countIf(first >= {from:DateTime64(6)} AND first < {to:DateTime64(6)}) FROM (
			SELECT r.customer_ref, min(r.ts) AS first FROM `+firstFrom+` GROUP BY r.customer_ref)`, p).
		Scan(&newCustomers); err != nil {
		return RevenueTotals{}, 0, err
	}

	where, wp := q.where()
	var visitors uint64
	if err := s.QueryRow(ctx, `SELECT uniq(visitor_id) FROM events WHERE `+where+` AND name != '$purchase'`, wp).
		Scan(&visitors); err != nil {
		return RevenueTotals{}, 0, err
	}
	t := RevenueTotals{Revenue: &revenue, Refunds: &refunds, Payments: &payments, Customers: &customers,
		NewCustomers: &newCustomers, Visitors: &visitors}
	if visitors > 0 {
		rpv := float64(revenue) / float64(visitors)
		cr := float64(newCustomers) / float64(visitors)
		t.RevenuePerVisitor, t.ConversionRate = &rpv, &cr
	}
	return t, customers, nil
}

func redactRevenue(t *RevenueTotals) { *t = RevenueTotals{Suppressed: true} }

// RevenueOverview returns revenue totals for the period and the previous one.
// Whole-site totals are not a segment (the site owner sees them in Stripe);
// filtered totals must include at least k customers.
func (e *Engine) RevenueOverview(ctx context.Context, sc tenant.Scope, q Query, currency string) (privacy.Safe[RevenueOverview], error) {
	return e.RevenueOverviewVs(ctx, sc, q, q.Previous(), currency)
}

// RevenueOverviewVs uses the explicitly selected comparison window, including
// its visitor denominator, rather than silently falling back to the previous one.
func (e *Engine) RevenueOverviewVs(ctx context.Context, sc tenant.Scope, q, cmp Query, currency string) (privacy.Safe[RevenueOverview], error) {
	zero := privacy.Safe[RevenueOverview]{}
	cur, curN, err := e.revenueTotals(ctx, sc, q, currency)
	if err != nil {
		return zero, err
	}
	prev, prevN, err := e.revenueTotals(ctx, sc, cmp, currency)
	if err != nil {
		return zero, err
	}
	out := RevenueOverview{Currency: currency}
	s := ch.For(e.conn, sc)
	if err := s.QueryRow(ctx, `SELECT countIf(currency != {cur:String}) FROM revenue_events FINAL
		WHERE `+ch.SiteFilter+` AND ts >= {from:DateTime64(6)} AND ts < {to:DateTime64(6)} AND type = 'payment'`,
		ch.Params{"cur": currency, "from": q.From.UTC().Format(chTime), "to": q.To.UTC().Format(chTime)}).
		Scan(&out.OtherCurrencyPayments); err != nil {
		return zero, err
	}
	if !q.Filtered() {
		var subs uint64
		var mrr int64
		if err := s.QueryRow(ctx, `
			SELECT countIf(status IN ('active', 'trialing', 'past_due')),
			       toInt64(sumIf(mrr_minor, status IN ('active', 'trialing', 'past_due') AND currency = {cur:String}))
			FROM subscriptions FINAL WHERE `+ch.SiteFilter, ch.Params{"cur": currency}).Scan(&subs, &mrr); err != nil {
			return zero, err
		}
		out.Subscribers, out.MRR = &subs, &mrr
		out.Current, out.Previous = cur, prev
		return privacy.Unsegmented(out), nil
	}
	guard := func(t RevenueTotals, n uint64) privacy.Safe[RevenueTotals] {
		return privacy.Total(t, n, q.K, redactRevenue)
	}
	return privacy.Join(guard(cur, curN), guard(prev, prevN), func(c, p RevenueTotals) RevenueOverview {
		out.Current, out.Previous = c, p
		return out
	}), nil
}

type RevenuePoint struct {
	T       int64  `json:"t"`
	Revenue *int64 `json:"revenue"`
}

// RevenueTimeseries returns net revenue per day in the site's timezone.
func (e *Engine) RevenueTimeseries(ctx context.Context, sc tenant.Scope, q Query, currency string) (privacy.Safe[[]RevenuePoint], error) {
	from, p := q.revenueFrom(currency)
	var rows []struct {
		Bucket    int64  `ch:"bucket"`
		Revenue   int64  `ch:"revenue"`
		Customers uint64 `ch:"customers"`
	}
	if err := ch.For(e.conn, sc).Select(ctx, &rows, fmt.Sprintf(`
		SELECT toInt64(toUnixTimestamp(toStartOfDay(r.ts, %s))) AS bucket, toInt64(sum(r.amount_minor)) AS revenue,
		       uniqExact(r.customer_ref) AS customers
		FROM %s GROUP BY bucket ORDER BY bucket`, q.tzLiteral(), from), p); err != nil {
		return privacy.Safe[[]RevenuePoint]{}, err
	}
	tz := q.TZ
	if tz == nil {
		tz = time.UTC
	}
	type pt struct {
		RevenuePoint
		customers uint64
	}
	by := map[int64]int{}
	for i, r := range rows {
		by[r.Bucket] = i
	}
	start := q.From.In(tz)
	var pts []pt
	for t := time.Date(start.Year(), start.Month(), start.Day(), 0, 0, 0, 0, tz); t.Before(q.To) && len(pts) < 1000; t = t.AddDate(0, 0, 1) {
		var rev int64
		var n uint64
		if i, ok := by[t.Unix()]; ok {
			rev, n = rows[i].Revenue, rows[i].Customers
		}
		pts = append(pts, pt{RevenuePoint{T: t.Unix(), Revenue: &rev}, n})
	}
	strip := func(ps []pt) []RevenuePoint {
		out := make([]RevenuePoint, len(ps))
		for i, p := range ps {
			out[i] = p.RevenuePoint
		}
		return out
	}
	if !q.Filtered() {
		return privacy.Unsegmented(strip(pts)), nil
	}
	return privacy.Map(privacy.Series(pts, q.K, func(p pt) uint64 {
		if p.customers == 0 {
			return uint64(q.K) // an empty day reveals nothing
		}
		return p.customers
	}, func(p *pt) { p.Revenue = nil }), strip), nil
}

type RevenueRow struct {
	Value     string `json:"value" ch:"value"`
	Revenue   int64  `json:"revenue" ch:"revenue"`
	Customers uint64 `json:"customers" ch:"customers"`
	Payments  uint64 `json:"payments" ch:"payments"`
	Visitors  uint64 `json:"visitors" ch:"visitors"` // 0 when the dimension has no traffic (product)
}

// RevenueBreakdown attributes revenue to first-touch dimension values (or
// products). Groups with fewer than k customers are folded into "Other", so
// no row describes an individual customer's purchases.
func (e *Engine) RevenueBreakdown(ctx context.Context, sc tenant.Scope, q Query, dim, currency string, limit int) (privacy.Safe[privacy.BreakdownResult[RevenueRow]], error) {
	zero := privacy.Safe[privacy.BreakdownResult[RevenueRow]]{}
	var valueExpr, from string
	var p ch.Params
	if dim == "product" {
		from, p = q.revenueFrom(currency)
		valueExpr = "if(r.product_name != '', r.product_name, if(r.product_id != '', r.product_id, 'Unknown product'))"
	} else {
		col, ok := AttributionDims[dim]
		if !ok {
			return zero, fmt.Errorf("unknown revenue dimension %q", dim)
		}
		from, p = q.revenueFrom(currency, col)
		valueExpr = fmt.Sprintf("if(a.customer_ref = '', '%s', a.%s)", Unattributed, col)
	}
	var rows []RevenueRow
	if err := ch.For(e.conn, sc).Select(ctx, &rows, fmt.Sprintf(`
		SELECT %s AS value, toInt64(sum(r.amount_minor)) AS revenue,
		       uniqExactIf(r.customer_ref, r.type = 'payment') AS customers, countIf(r.type = 'payment') AS payments,
		       toUInt64(0) AS visitors
		FROM %s GROUP BY value ORDER BY revenue DESC, value LIMIT %d`, valueExpr, from, maxGroups), p); err != nil {
		return zero, err
	}
	if dim != "product" {
		visitors, err := e.Breakdown(ctx, sc, q, dim, 0)
		if err == nil {
			// Traffic per value (already suppressed separately) gives revenue per visitor.
			byValue := map[string]uint64{}
			for _, r := range visitors.Value().Rows {
				byValue[r.Value] = r.Visitors
			}
			for i := range rows {
				rows[i].Visitors = byValue[rows[i].Value]
			}
		}
	}
	return suppressRows(rows, q.K, limit, func(r RevenueRow) uint64 { return r.Customers },
		func(dst *RevenueRow, src RevenueRow) {
			dst.Revenue += src.Revenue
			dst.Customers += src.Customers
			dst.Payments += src.Payments
			dst.Visitors += src.Visitors
		}, func() RevenueRow { return RevenueRow{} }), nil
}
