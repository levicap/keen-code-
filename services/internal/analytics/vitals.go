package analytics

import (
	"context"
	"fmt"
	"strings"

	"keen/internal/ch"
	"keen/internal/goals"
	"keen/internal/privacy"
	"keen/internal/tenant"
)

// VitalMetrics in display order.
var VitalMetrics = []string{"lcp", "inp", "cls", "fcp", "ttfb"}

// VitalThresholds are the "good" and "poor" boundaries (web.dev, p75):
// value ≤ good is good, value > poor is poor, otherwise needs improvement.
var VitalThresholds = map[string][2]float64{
	"lcp":  {2500, 4000},
	"inp":  {200, 500},
	"cls":  {0.1, 0.25},
	"fcp":  {1800, 3000},
	"ttfb": {800, 1800},
}

// vitalsWhere scopes web_vitals to the query. Vitals rows only carry page,
// device and country; any other filter (source, campaign, ...) selects the
// sessions that match it in events.
func (q Query) vitalsWhere() (string, ch.Params) {
	conds := []string{ch.SiteFilter, "ts >= {from:DateTime64(6)}", "ts < {to:DateTime64(6)}"}
	p := ch.Params{"from": q.From.UTC().Format(chTime), "to": q.To.UTC().Format(chTime)}
	direct := map[string]string{"page": "pathname", "device": "device_type", "country": "country"}
	sessionFilters := map[string]string{}
	for dim, v := range q.Filters {
		if col, ok := direct[dim]; ok {
			conds = append(conds, fmt.Sprintf("%s = {v_%s:String}", col, dim))
			p["v_"+dim] = v
		} else if _, ok := Dimensions[dim]; ok {
			sessionFilters[dim] = v
		}
	}
	if len(sessionFilters) > 0 {
		sq := q
		sq.Filters = sessionFilters
		where, ep := sq.where()
		for k, v := range ep {
			p[k] = v
		}
		conds = append(conds, "session_id IN (SELECT session_id FROM events WHERE "+where+")")
	}
	return strings.Join(conds, " AND "), p
}

type MetricSummary struct {
	P75              *float64 `json:"p75"`
	Good             *float64 `json:"good"` // share of samples
	NeedsImprovement *float64 `json:"needs_improvement"`
	Poor             *float64 `json:"poor"`
	Samples          uint64   `json:"samples"`
}

type VitalsSummary struct {
	Sessions   uint64                   `json:"sessions"`
	PageLoads  uint64                   `json:"page_loads"`
	Metrics    map[string]MetricSummary `json:"metrics"`
	Suppressed bool                     `json:"suppressed"`
}

// VitalsSummary returns p75 and rating shares per metric.
func (e *Engine) VitalsSummary(ctx context.Context, sc tenant.Scope, q Query) (privacy.Safe[VitalsSummary], error) {
	where, p := q.vitalsWhere()
	cols := []string{"count()", "uniq(session_id)"}
	for _, m := range VitalMetrics {
		t := VitalThresholds[m]
		cols = append(cols,
			fmt.Sprintf("count(%s)", m),
			fmt.Sprintf("round(toFloat64(ifNotFinite(ifNull(quantile(0.75)(%s), -1), -1)), 4)", m),
			fmt.Sprintf("countIf(%s <= %g)", m, t[0]),
			fmt.Sprintf("countIf(%s > %g)", m, t[1]))
	}
	var loads, sessions uint64
	vals := make([]any, 0, len(cols))
	vals = append(vals, &loads, &sessions)
	counts := make([][3]uint64, len(VitalMetrics))
	p75s := make([]float64, len(VitalMetrics))
	for i := range VitalMetrics {
		vals = append(vals, &counts[i][0], &p75s[i], &counts[i][1], &counts[i][2])
	}
	if err := ch.For(e.conn, sc).QueryRow(ctx, "SELECT "+strings.Join(cols, ", ")+" FROM web_vitals WHERE "+where, p).
		Scan(vals...); err != nil {
		return privacy.Safe[VitalsSummary]{}, err
	}
	out := VitalsSummary{Sessions: sessions, PageLoads: loads, Metrics: map[string]MetricSummary{}}
	for i, m := range VitalMetrics {
		n, good, poor := counts[i][0], counts[i][1], counts[i][2]
		ms := MetricSummary{Samples: n}
		if n > 0 {
			p75 := p75s[i]
			g, pr := float64(good)/float64(n), float64(poor)/float64(n)
			ni := 1 - g - pr
			ms.P75, ms.Good, ms.Poor, ms.NeedsImprovement = &p75, &g, &pr, &ni
		}
		out.Metrics[m] = ms
	}
	if !q.Filtered() {
		return privacy.Unsegmented(out), nil
	}
	return privacy.Total(out, sessions, q.K, func(s *VitalsSummary) { *s = VitalsSummary{Suppressed: true} }), nil
}

type VitalsRow struct {
	Value    string   `json:"value" ch:"value"`
	Loads    uint64   `json:"page_loads" ch:"loads"`
	Sessions uint64   `json:"sessions" ch:"sessions"`
	LCP      *float64 `json:"lcp" ch:"lcp"`
	INP      *float64 `json:"inp" ch:"inp"`
	CLS      *float64 `json:"cls" ch:"cls"`
	FCP      *float64 `json:"fcp" ch:"fcp"`
	TTFB     *float64 `json:"ttfb" ch:"ttfb"`
}

// VitalsBreakdown returns p75 per metric by page or device. Groups from
// fewer than k sessions are folded into "Other" (whose percentiles can't be
// combined and are omitted).
func (e *Engine) VitalsBreakdown(ctx context.Context, sc tenant.Scope, q Query, dim string, limit int) (privacy.Safe[privacy.BreakdownResult[VitalsRow]], error) {
	col := map[string]string{"page": "pathname", "device": "device_type", "country": "country"}[dim]
	if col == "" {
		return privacy.Safe[privacy.BreakdownResult[VitalsRow]]{}, fmt.Errorf("unknown vitals dimension %q", dim)
	}
	where, p := q.vitalsWhere()
	pct := func(m string) string {
		return fmt.Sprintf("if(count(%[1]s) = 0, NULL, round(toFloat64(quantile(0.75)(%[1]s)), 4)) AS %[1]s", m)
	}
	var rows []VitalsRow
	if err := ch.For(e.conn, sc).Select(ctx, &rows, fmt.Sprintf(`
		SELECT %s AS value, count() AS loads, uniq(session_id) AS sessions, %s, %s, %s, %s, %s
		FROM web_vitals WHERE %s
		GROUP BY value ORDER BY loads DESC, value LIMIT %d`,
		col, pct("lcp"), pct("inp"), pct("cls"), pct("fcp"), pct("ttfb"), where, maxGroups), p); err != nil {
		return privacy.Safe[privacy.BreakdownResult[VitalsRow]]{}, err
	}
	return suppressRows(rows, q.K, limit, func(r VitalsRow) uint64 { return r.Sessions },
		func(dst *VitalsRow, src VitalsRow) {
			dst.Loads += src.Loads
			dst.Sessions += src.Sessions
		}, func() VitalsRow { return VitalsRow{} }), nil
}

type RatingConversion struct {
	Rating      string   `json:"rating"` // good | needs_improvement | poor
	Sessions    *uint64  `json:"sessions"`
	Conversions *uint64  `json:"conversions"`
	Rate        *float64 `json:"rate"`
}

// VitalsConversion compares conversion across a metric's ratings, using each
// session's first measured page load. conversion is a goal matcher (default:
// a Stripe purchase). Ratings with fewer than k sessions are redacted.
func (e *Engine) VitalsConversion(ctx context.Context, sc tenant.Scope, q Query, metric string, conversion goals.Matcher) (privacy.Safe[[]RatingConversion], error) {
	t, ok := VitalThresholds[metric]
	if !ok {
		return privacy.Safe[[]RatingConversion]{}, fmt.Errorf("unknown metric %q", metric)
	}
	where, p := q.vitalsWhere()
	evWhere, ep := q.where()
	for k, v := range ep {
		p[k] = v
	}
	cond := matchSQL(conversion, "conv", p)
	var rows []struct {
		Rating      string `ch:"rating"`
		Sessions    uint64 `ch:"sessions"`
		Conversions uint64 `ch:"conversions"`
	}
	if err := ch.For(e.conn, sc).Select(ctx, &rows, fmt.Sprintf(`
		SELECT multiIf(m <= %g, 'good', m <= %g, 'needs_improvement', 'poor') AS rating,
		       count() AS sessions,
		       countIf(session_id IN (SELECT session_id FROM events WHERE %s AND %s)) AS conversions
		FROM (
			SELECT session_id, argMin(%s, ts) AS m FROM web_vitals
			WHERE %s AND isNotNull(%s) GROUP BY session_id
		)
		GROUP BY rating`, t[0], t[1], evWhere, cond, metric, where, metric), p); err != nil {
		return privacy.Safe[[]RatingConversion]{}, err
	}
	by := map[string]int{}
	for i, r := range rows {
		by[r.Rating] = i
	}
	out := make([]RatingConversion, 0, 3)
	for _, rating := range []string{"good", "needs_improvement", "poor"} {
		var s, c uint64
		if i, ok := by[rating]; ok {
			s, c = rows[i].Sessions, rows[i].Conversions
		}
		rc := RatingConversion{Rating: rating, Sessions: &s, Conversions: &c}
		if s > 0 {
			r := float64(c) / float64(s)
			rc.Rate = &r
		}
		out = append(out, rc)
	}
	return privacy.Series(out, q.K, func(r RatingConversion) uint64 { return *r.Sessions },
		func(r *RatingConversion) { r.Sessions, r.Conversions, r.Rate = nil, nil, nil }), nil
}
