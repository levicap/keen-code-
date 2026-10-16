package analytics

import (
	"context"
	"fmt"
	"strings"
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
	// Aggregated is true when the period is older than the raw events and
	// was read from hourly aggregates: bounce rate and duration are unknown.
	Aggregated bool `json:"aggregated,omitempty"`
}

type Overview struct {
	Current  Totals `json:"current"`
	Previous Totals `json:"previous"`
}

func (e *Engine) totals(ctx context.Context, sc tenant.Scope, q Query) (Totals, uint64, error) {
	s := ch.For(e.conn, sc)
	if where, p, ok := q.aggWhere(); ok {
		// Older than the raw events: visitors, sessions and pageviews only.
		var visitors, sessions, pageviews uint64
		if err := s.QueryRow(ctx, `SELECT uniqMerge(visitors), uniqMerge(sessions), toUInt64(sum(pageviews))
			FROM stats_hourly WHERE `+where, p).Scan(&visitors, &sessions, &pageviews); err != nil {
			return Totals{}, 0, err
		}
		t := Totals{Visitors: &visitors, Sessions: &sessions, Pageviews: &pageviews, Aggregated: true}
		if sessions > 0 {
			vps := float64(pageviews) / float64(sessions)
			t.ViewsPerSession = &vps
		}
		return t, visitors, nil
	}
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
	return e.OverviewVs(ctx, sc, q, q.Previous())
}

// OverviewVs returns totals for the period and a comparison period.
func (e *Engine) OverviewVs(ctx context.Context, sc tenant.Scope, q, cmp Query) (privacy.Safe[Overview], error) {
	cur, curN, err := e.totals(ctx, sc, q)
	if err != nil {
		return privacy.Safe[Overview]{}, err
	}
	prev, prevN, err := e.totals(ctx, sc, cmp)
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

// Intervals are the timeseries bucket sizes.
var Intervals = []string{"hour", "day", "week", "month"}

// bucket returns the SQL bucket expression over col, and the first bucket
// start and the step between buckets, for interval in the query's timezone.
func (q Query) bucket(interval, col string) (string, time.Time, func(time.Time) time.Time, error) {
	tz := q.TZ
	if tz == nil {
		tz = time.UTC
	}
	start := q.From.In(tz)
	day := time.Date(start.Year(), start.Month(), start.Day(), 0, 0, 0, 0, tz)
	lit := q.tzLiteral()
	switch interval {
	case "hour":
		return fmt.Sprintf("toStartOfHour(%s, %s)", col, lit), start.Truncate(time.Hour),
			func(t time.Time) time.Time { return t.Add(time.Hour) }, nil
	case "day":
		return fmt.Sprintf("toStartOfDay(%s, %s)", col, lit), day,
			func(t time.Time) time.Time { return t.AddDate(0, 0, 1) }, nil
	case "week": // weeks start on Monday
		return fmt.Sprintf("toDateTime(toStartOfWeek(%s, 1, %s), %s)", col, lit, lit),
			day.AddDate(0, 0, -((int(day.Weekday()) + 6) % 7)),
			func(t time.Time) time.Time { return t.AddDate(0, 0, 7) }, nil
	case "month":
		return fmt.Sprintf("toDateTime(toStartOfMonth(%s, %s), %s)", col, lit, lit),
			time.Date(day.Year(), day.Month(), 1, 0, 0, 0, 0, tz),
			func(t time.Time) time.Time { return t.AddDate(0, 1, 0) }, nil
	}
	return "", time.Time{}, nil, fmt.Errorf("unknown interval %q", interval)
}

// Timeseries returns visitors and pageviews per hour, day, week or month in
// the site's timezone, including empty buckets.
func (e *Engine) Timeseries(ctx context.Context, sc tenant.Scope, q Query, interval string) (privacy.Safe[[]Point], error) {
	var rows []struct {
		Bucket    int64  `ch:"bucket"`
		Visitors  uint64 `ch:"visitors"`
		Pageviews uint64 `ch:"pageviews"`
	}
	aggWhere, aggP, agg := q.aggWhere()
	col := "ts"
	if agg {
		col = "hour"
	}
	bucketExpr, start, step, err := q.bucket(interval, col)
	if err != nil {
		return privacy.Safe[[]Point]{}, err
	}
	if agg {
		err = ch.For(e.conn, sc).Select(ctx, &rows, `
			SELECT toInt64(toUnixTimestamp(`+bucketExpr+`)) AS bucket, uniqMerge(visitors) AS visitors,
			       toUInt64(sum(pageviews)) AS pageviews
			FROM stats_hourly WHERE `+aggWhere+`
			GROUP BY bucket ORDER BY bucket`, aggP)
	} else {
		where, p := q.where()
		err = ch.For(e.conn, sc).Select(ctx, &rows, `
			SELECT toInt64(toUnixTimestamp(`+bucketExpr+`)) AS bucket, uniq(visitor_id) AS visitors,
			       countIf(name = 'pageview') AS pageviews
			FROM events WHERE `+where+`
			GROUP BY bucket ORDER BY bucket`, p)
	}
	if err != nil {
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

// UsesAggregates reports whether q is read from the hourly aggregates
// because it starts before the raw events.
func (q Query) UsesAggregates() bool {
	_, _, ok := q.aggWhere()
	return ok
}

// NeedsRawData reports whether q starts before the raw events but can't be
// answered from the aggregates (its filters need per-event data).
func (q Query) NeedsRawData() bool {
	return !q.RawFrom.IsZero() && q.From.Before(q.RawFrom) && !q.UsesAggregates()
}

const chHour = "2006-01-02 15:04:05"

// aggWhere scopes stats_hourly to q, when q starts before the raw events.
// The aggregates hold one row per dimension value, so they answer only
// unfiltered queries or a single "is" filter on one column dimension.
func (q Query) aggWhere() (string, ch.Params, bool) {
	if q.RawFrom.IsZero() || !q.From.Before(q.RawFrom) || len(q.Filters) > 1 {
		return "", nil, false
	}
	p := ch.Params{"from_h": q.From.UTC().Format(chHour), "to_h": q.To.UTC().Format(chHour)}
	conds := []string{ch.SiteFilter, "hour >= {from_h:DateTime} AND hour < {to_h:DateTime}"}
	if len(q.Filters) == 1 {
		f := q.Filters[0]
		if _, ok := Dimensions[f.Dim]; !ok || f.Op != OpIs || len(f.Values) != 1 {
			return "", nil, false
		}
		p["dim"], p["value"] = f.Dim, f.Values[0]
		conds = append(conds, "dim = {dim:String} AND value = {value:String}")
	} else {
		conds = append(conds, "dim = ''")
	}
	return strings.Join(conds, " AND "), p, true
}

// HourCell is traffic in one hour of one weekday (1 = Monday) over a period.
type HourCell struct {
	Weekday   int     `json:"weekday"`
	Hour      int     `json:"hour"`
	Visitors  *uint64 `json:"visitors"`
	Pageviews *uint64 `json:"pageviews"`
}

// HourlyHeatmap returns visitors and pageviews for each hour of each weekday
// in the site's timezone (all 168 cells), to show when people visit.
func (e *Engine) HourlyHeatmap(ctx context.Context, sc tenant.Scope, q Query) (privacy.Safe[[]HourCell], error) {
	where, p := q.where()
	lit := q.tzLiteral()
	var rows []struct {
		Weekday   uint8  `ch:"wd"`
		Hour      uint8  `ch:"h"`
		Visitors  uint64 `ch:"visitors"`
		Pageviews uint64 `ch:"pageviews"`
	}
	if err := ch.For(e.conn, sc).Select(ctx, &rows, fmt.Sprintf(`
		SELECT toUInt8(toDayOfWeek(ts, 0, %s)) AS wd, toUInt8(toHour(ts, %s)) AS h,
		       uniq(visitor_id) AS visitors, countIf(name = 'pageview') AS pageviews
		FROM events WHERE %s
		GROUP BY wd, h`, lit, lit, where), p); err != nil {
		return privacy.Safe[[]HourCell]{}, err
	}
	cells := make([]HourCell, 0, 7*24)
	idx := map[[2]int]int{}
	for wd := 1; wd <= 7; wd++ {
		for h := 0; h < 24; h++ {
			var v, pv uint64
			idx[[2]int{wd, h}] = len(cells)
			cells = append(cells, HourCell{Weekday: wd, Hour: h, Visitors: &v, Pageviews: &pv})
		}
	}
	for _, r := range rows {
		if i, ok := idx[[2]int{int(r.Weekday), int(r.Hour)}]; ok {
			*cells[i].Visitors, *cells[i].Pageviews = r.Visitors, r.Pageviews
		}
	}
	if !q.Filtered() {
		return privacy.Unsegmented(cells), nil
	}
	return privacy.Series(cells, q.K, func(c HourCell) uint64 { return *c.Visitors },
		func(c *HourCell) { c.Visitors, c.Pageviews = nil, nil }), nil
}
