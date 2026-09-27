package analytics

import (
	"context"
	"fmt"
	"time"

	"github.com/ClickHouse/clickhouse-go/v2/lib/driver"

	"keen/internal/ch"
	"keen/internal/privacy"
	"keen/internal/tenant"
)

type Engine struct{ conn driver.Conn }

func NewEngine(conn driver.Conn) *Engine { return &Engine{conn: conn} }

// Totals are headline metrics for a period. Pointers are nil when redacted.
type Totals struct {
	Visitors        *uint64  `json:"visitors"`
	Sessions        *uint64  `json:"sessions"`
	Pageviews       *uint64  `json:"pageviews"`
	BounceRate      *float64 `json:"bounce_rate"`       // share of sessions with ≤1 pageview
	AvgDuration     *float64 `json:"avg_duration"`      // seconds
	ViewsPerSession *float64 `json:"views_per_session"` // pageviews / sessions
	Suppressed      bool     `json:"suppressed"`
}

type Overview struct {
	Current  Totals `json:"current"`
	Previous Totals `json:"previous"`
}

func (e *Engine) totals(ctx context.Context, sc tenant.Scope, q Query) (Totals, uint64, error) {
	s := ch.For(e.conn, sc)
	where, p := q.where()
	var visitors, sessions, pageviews, bounces uint64
	var avgDur float64
	err := s.QueryRow(ctx, `
		SELECT uniq(visitor_id), uniq(session_id), countIf(name = 'pageview')
		FROM events WHERE `+where, p).Scan(&visitors, &sessions, &pageviews)
	if err != nil {
		return Totals{}, 0, err
	}
	err = s.QueryRow(ctx, `
		SELECT countIf(pv <= 1), ifNotFinite(avg(dur), 0)
		FROM (
			SELECT session_id, countIf(name = 'pageview') AS pv, dateDiff('second', min(ts), max(ts)) AS dur
			FROM events WHERE `+where+`
			GROUP BY session_id
		)`, p).Scan(&bounces, &avgDur)
	if err != nil {
		return Totals{}, 0, err
	}
	t := Totals{Visitors: &visitors, Sessions: &sessions, Pageviews: &pageviews, AvgDuration: &avgDur}
	if sessions > 0 {
		br := float64(bounces) / float64(sessions)
		vps := float64(pageviews) / float64(sessions)
		t.BounceRate, t.ViewsPerSession = &br, &vps
	}
	return t, visitors, nil
}

func redactTotals(t *Totals) { *t = Totals{Suppressed: true} }

// Overview returns totals for the period and the preceding one.
func (e *Engine) Overview(ctx context.Context, sc tenant.Scope, q Query) (privacy.Safe[Overview], error) {
	cur, curN, err := e.totals(ctx, sc, q)
	if err != nil {
		return privacy.Safe[Overview]{}, err
	}
	prev, prevN, err := e.totals(ctx, sc, q.Previous())
	if err != nil {
		return privacy.Safe[Overview]{}, err
	}
	return privacy.Join(guardTotals(q, cur, curN), guardTotals(q, prev, prevN),
		func(c, p Totals) Overview { return Overview{Current: c, Previous: p} }), nil
}

// guardTotals applies the threshold when the query is a segment (filtered).
func guardTotals(q Query, t Totals, visitors uint64) privacy.Safe[Totals] {
	if !q.Filtered() {
		return privacy.Unsegmented(t)
	}
	return privacy.Total(t, visitors, q.K, redactTotals)
}

type Point struct {
	T         int64   `json:"t"` // unix seconds, start of bucket
	Visitors  *uint64 `json:"visitors"`
	Pageviews *uint64 `json:"pageviews"`
}

// Timeseries returns visitors and pageviews per hour or day in the site's
// timezone, including empty buckets.
func (e *Engine) Timeseries(ctx context.Context, sc tenant.Scope, q Query, interval string) (privacy.Safe[[]Point], error) {
	var bucketExpr string
	var step func(time.Time) time.Time
	tz := q.TZ
	if tz == nil {
		tz = time.UTC
	}
	start := q.From.In(tz)
	switch interval {
	case "hour":
		bucketExpr = fmt.Sprintf("toStartOfHour(ts, %s)", q.tzLiteral())
		start = start.Truncate(time.Hour)
		step = func(t time.Time) time.Time { return t.Add(time.Hour) }
	case "day":
		bucketExpr = fmt.Sprintf("toStartOfDay(ts, %s)", q.tzLiteral())
		start = time.Date(start.Year(), start.Month(), start.Day(), 0, 0, 0, 0, tz)
		step = func(t time.Time) time.Time { return t.AddDate(0, 0, 1) }
	default:
		return privacy.Safe[[]Point]{}, fmt.Errorf("unknown interval %q", interval)
	}

	where, p := q.where()
	var rows []struct {
		Bucket    int64  `ch:"bucket"`
		Visitors  uint64 `ch:"visitors"`
		Pageviews uint64 `ch:"pageviews"`
	}
	if err := ch.For(e.conn, sc).Select(ctx, &rows, `
		SELECT toInt64(toUnixTimestamp(`+bucketExpr+`)) AS bucket, uniq(visitor_id) AS visitors,
		       countIf(name = 'pageview') AS pageviews
		FROM events WHERE `+where+`
		GROUP BY bucket ORDER BY bucket`, p); err != nil {
		return privacy.Safe[[]Point]{}, err
	}
	byBucket := make(map[int64]int, len(rows))
	for i, r := range rows {
		byBucket[r.Bucket] = i
	}
	var points []Point
	for t := start; t.Before(q.To) && len(points) < 5000; t = step(t) {
		var v, pv uint64
		if i, ok := byBucket[t.Unix()]; ok {
			v, pv = rows[i].Visitors, rows[i].Pageviews
		}
		points = append(points, Point{T: t.Unix(), Visitors: &v, Pageviews: &pv})
	}
	if !q.Filtered() {
		return privacy.Unsegmented(points), nil
	}
	return privacy.Series(points, q.K,
		func(p Point) uint64 { return *p.Visitors },
		func(p *Point) { p.Visitors, p.Pageviews = nil, nil }), nil
}
