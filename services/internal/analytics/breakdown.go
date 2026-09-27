package analytics

import (
	"context"
	"fmt"

	"keen/internal/ch"
	"keen/internal/privacy"
	"keen/internal/tenant"
)

// maxGroups bounds how many groups are read before suppression; groups beyond
// the display limit are folded into "Other".
const maxGroups = 1000

type Row struct {
	Value     string `json:"value" ch:"value"`
	Visitors  uint64 `json:"visitors" ch:"visitors"`
	Sessions  uint64 `json:"sessions" ch:"sessions"`
	Pageviews uint64 `json:"pageviews" ch:"pageviews"`
}

func mergeRow(dst *Row, src Row) {
	dst.Visitors += src.Visitors
	dst.Sessions += src.Sessions
	dst.Pageviews += src.Pageviews
}

// Breakdown groups the period's traffic by one dimension.
func (e *Engine) Breakdown(ctx context.Context, sc tenant.Scope, q Query, dim string, limit int) (privacy.Safe[privacy.BreakdownResult[Row]], error) {
	col, ok := Dimensions[dim]
	if !ok {
		return privacy.Safe[privacy.BreakdownResult[Row]]{}, fmt.Errorf("unknown dimension %q", dim)
	}
	where, p := q.where()
	var rows []Row
	if err := ch.For(e.conn, sc).Select(ctx, &rows, fmt.Sprintf(`
		SELECT %s AS value, uniq(visitor_id) AS visitors, uniq(session_id) AS sessions,
		       countIf(name = 'pageview') AS pageviews
		FROM events WHERE %s
		GROUP BY value ORDER BY visitors DESC, value LIMIT %d`, col, where, maxGroups), p); err != nil {
		return privacy.Safe[privacy.BreakdownResult[Row]]{}, err
	}
	return suppressRows(rows, q.K, limit, func(r Row) uint64 { return r.Visitors }, mergeRow, func() Row { return Row{} }), nil
}

// suppressRows applies the threshold, then folds rows beyond limit into Other.
func suppressRows[R any](rows []R, k, limit int, count func(R) uint64, merge func(*R, R), zero func() R) privacy.Safe[privacy.BreakdownResult[R]] {
	return privacy.Map(privacy.Breakdown(rows, k, count, merge, zero), func(b privacy.BreakdownResult[R]) privacy.BreakdownResult[R] {
		if limit <= 0 || len(b.Rows) <= limit {
			return b
		}
		other := zero()
		if b.Other != nil {
			other = *b.Other
		}
		for _, r := range b.Rows[limit:] {
			merge(&other, r)
		}
		b.OtherGroups += len(b.Rows) - limit
		b.Rows = b.Rows[:limit]
		b.Other = &other
		return b
	})
}

type PageRow struct {
	Page      string `json:"value"`
	Visitors  uint64 `json:"visitors"`
	Pageviews uint64 `json:"pageviews"`
	Entries   uint64 `json:"entries"` // sessions that started on the page
	Exits     uint64 `json:"exits"`   // sessions whose last pageview was the page
}

// Pages lists pages with visitors, pageviews, entries and exits.
func (e *Engine) Pages(ctx context.Context, sc tenant.Scope, q Query, limit int) (privacy.Safe[privacy.BreakdownResult[PageRow]], error) {
	s := ch.For(e.conn, sc)
	zero := privacy.Safe[privacy.BreakdownResult[PageRow]]{}
	where, p := q.where("name = 'pageview'")
	var base []struct {
		Page      string `ch:"page"`
		Visitors  uint64 `ch:"visitors"`
		Pageviews uint64 `ch:"pageviews"`
	}
	if err := s.Select(ctx, &base, fmt.Sprintf(`
		SELECT pathname AS page, uniq(visitor_id) AS visitors, count() AS pageviews
		FROM events WHERE %s
		GROUP BY page ORDER BY visitors DESC, page LIMIT %d`, where, maxGroups), p); err != nil {
		return zero, err
	}
	var ends []struct {
		Page    string `ch:"page"`
		Entries uint64 `ch:"entries"`
		Exits   uint64 `ch:"exits"`
	}
	// Each session contributes one entry (its first pageview in the period)
	// and one exit (its last).
	if err := s.Select(ctx, &ends, `
		SELECT t.1 AS page, toUInt64(sum(t.2)) AS entries, toUInt64(sum(t.3)) AS exits
		FROM (
			SELECT argMin(pathname, ts) AS first, argMax(pathname, ts) AS last
			FROM events WHERE `+where+`
			GROUP BY session_id
		)
		ARRAY JOIN [(first, 1, 0), (last, 0, 1)] AS t
		GROUP BY page`, p); err != nil {
		return zero, err
	}
	endsBy := make(map[string]int, len(ends))
	for i, r := range ends {
		endsBy[r.Page] = i
	}
	rows := make([]PageRow, 0, len(base))
	for _, b := range base {
		r := PageRow{Page: b.Page, Visitors: b.Visitors, Pageviews: b.Pageviews}
		if i, ok := endsBy[b.Page]; ok {
			r.Entries, r.Exits = ends[i].Entries, ends[i].Exits
		}
		rows = append(rows, r)
	}
	return suppressRows(rows, q.K, limit, func(r PageRow) uint64 { return r.Visitors },
		func(dst *PageRow, src PageRow) {
			dst.Visitors += src.Visitors
			dst.Pageviews += src.Pageviews
			dst.Entries += src.Entries
			dst.Exits += src.Exits
		}, func() PageRow { return PageRow{} }), nil
}
