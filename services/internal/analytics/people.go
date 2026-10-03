package analytics

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"time"

	"keen/internal/ch"
	"keen/internal/goals"
	"keen/internal/privacy"
	"keen/internal/tenant"
)

// --- Goal series (aggregate) ---

type GoalPoint struct {
	T        int64   `json:"t"`
	Visitors *uint64 `json:"visitors"` // null when below the minimum group size
}

type GoalSeries struct {
	ID       string      `json:"id"`
	Name     string      `json:"name"`
	Kind     string      `json:"kind"`
	Visitors *uint64     `json:"visitors"` // over the whole period
	Points   []GoalPoint `json:"points"`
}

// GoalSeries reports, per goal, the visitors who reached it in each day of
// the period. Goals reached by fewer than k visitors are redacted, and so is
// each day below k.
func (e *Engine) GoalSeries(ctx context.Context, sc tenant.Scope, q Query, list []goals.Goal) (privacy.Safe[[]GoalSeries], error) {
	if len(list) == 0 {
		return privacy.Unsegmented([]GoalSeries{}), nil
	}
	tz := q.TZ
	if tz == nil {
		tz = time.UTC
	}
	where, p := q.where()
	totals := []string{}
	daily := []string{}
	for i, g := range list {
		cond := matchSQL(g.Matcher, fmt.Sprintf("g%d", i), p)
		totals = append(totals, fmt.Sprintf("uniqIf(visitor_id, %s)", cond))
		daily = append(daily, fmt.Sprintf("uniqIf(visitor_id, %s)", cond))
	}
	s := ch.For(e.conn, sc)
	tot := make([]uint64, len(list))
	dest := make([]any, len(list))
	for i := range tot {
		dest[i] = &tot[i]
	}
	if err := s.QueryRow(ctx, "SELECT "+strings.Join(totals, ", ")+" FROM events WHERE "+where, p).Scan(dest...); err != nil {
		return privacy.Safe[[]GoalSeries]{}, err
	}
	var rows []struct {
		Bucket int64    `ch:"bucket"`
		Vals   []uint64 `ch:"vals"`
	}
	if err := s.Select(ctx, &rows, fmt.Sprintf("SELECT toInt64(toUnixTimestamp(toStartOfDay(ts, %s))) AS bucket, [%s] AS vals FROM events WHERE %s GROUP BY bucket ORDER BY bucket",
		q.tzLiteral(), strings.Join(daily, ", "), where), p); err != nil {
		return privacy.Safe[[]GoalSeries]{}, err
	}
	byBucket := make(map[int64][]uint64, len(rows))
	for _, r := range rows {
		byBucket[r.Bucket] = r.Vals
	}

	start := q.From.In(tz)
	start = time.Date(start.Year(), start.Month(), start.Day(), 0, 0, 0, 0, tz)
	k := uint64(max(q.K, 1))
	out := make([]GoalSeries, len(list))
	for i, g := range list {
		total := tot[i]
		gs := GoalSeries{ID: g.ID.String(), Name: g.Name, Kind: g.Kind, Visitors: &total}
		for t := start; t.Before(q.To) && len(gs.Points) < 1000; t = t.AddDate(0, 0, 1) {
			var v uint64
			if vals, ok := byBucket[t.Unix()]; ok && i < len(vals) {
				v = vals[i]
			}
			pt := GoalPoint{T: t.Unix()}
			if v == 0 || v >= k {
				pt.Visitors = &v
			}
			gs.Points = append(gs.Points, pt)
		}
		out[i] = gs
	}
	return privacy.Series(out, q.K, func(s GoalSeries) uint64 { return *s.Visitors },
		func(s *GoalSeries) {
			s.Visitors = nil
			for j := range s.Points {
				s.Points[j].Visitors = nil
			}
		}), nil
}

// --- People (per visitor; only for sites that turned small-group hiding off) ---

// Person is one visitor: everything here describes a single person, so it is
// only served to members of sites whose owner set the minimum group size to
// 1, never on public dashboards. Key is the visitor's pseudonymous ID in hex
// (a keyed hash; in cookieless mode it changes daily).
type Person struct {
	Key         string     `json:"key"`
	Country     string     `json:"country"`
	Region      string     `json:"region"`
	Device      string     `json:"device"`
	OS          string     `json:"os"`
	Browser     string     `json:"browser"`
	Source      string     `json:"source"`
	Pageviews   uint64     `json:"pageviews"`
	FirstSeen   time.Time  `json:"first_seen"`
	LastSeen    time.Time  `json:"last_seen"`
	Spent       int64      `json:"spent"` // attributed revenue, minor units of the site currency
	Customer    bool       `json:"customer"`
	Active      []bool     `json:"active"` // the 7 days ending with the period, oldest first
	CompletedAt *time.Time `json:"completed_at,omitempty"`
}

type personRow struct {
	Visitor   uint64    `ch:"visitor_id"`
	Country   string    `ch:"country"`
	Region    string    `ch:"region"`
	Device    string    `ch:"device"`
	OS        string    `ch:"os"`
	Browser   string    `ch:"browser"`
	Source    string    `ch:"source"`
	Pageviews uint64    `ch:"pageviews"`
	FirstSeen time.Time `ch:"first_seen"`
	LastSeen  time.Time `ch:"last_seen"`
	Purchases uint64    `ch:"purchases"`
	Completed time.Time `ch:"completed"`
}

const peopleLimit = 100

// personCols' aliases (source, country, os…) share names with columns that
// filters test, so queries using it set prefer_column_name_to_alias: without
// it ClickHouse would apply a filter like source = 'Google' to the aggregate.
const personCols = `visitor_id,
	argMin(country, ts) AS country, argMin(region, ts) AS region, argMin(device_type, ts) AS device,
	argMin(os, ts) AS os, argMin(browser, ts) AS browser, argMin(if(source = '', 'Direct', source), ts) AS source,
	countIf(name = 'pageview') AS pageviews, min(ts) AS first_seen, max(ts) AS last_seen,
	countIf(name = '` + purchaseEvent + `') AS purchases`

// purchaseEvent mirrors revenue.PurchaseEvent (not imported to avoid a cycle).
const purchaseEvent = "$purchase"

// PersonKey formats a visitor ID as a Person key.
func PersonKey(visitor uint64) string { return fmt.Sprintf("%016x", visitor) }

// ParsePersonKey reverses PersonKey.
func ParsePersonKey(key string) (uint64, bool) {
	if len(key) != 16 {
		return 0, false
	}
	v, err := strconv.ParseUint(key, 16, 64)
	return v, err == nil
}

// People lists the period's visitors, most recently seen first. Callers must
// check the site has opted out of small-group hiding.
func (e *Engine) People(ctx context.Context, sc tenant.Scope, q Query, currency string) (privacy.Safe[[]Person], error) {
	where, p := q.where()
	var rows []personRow
	// The inner query picks the most recent visitors with a single cheap
	// aggregate; the full profile is then built for those rows only.
	if err := ch.For(e.conn, sc).Select(ctx, &rows, `
		SELECT `+personCols+`, toDateTime64(0, 6) AS completed
		FROM events WHERE `+where+` AND visitor_id IN (
			SELECT visitor_id FROM events WHERE `+where+`
			GROUP BY visitor_id ORDER BY max(ts) DESC LIMIT `+strconv.Itoa(peopleLimit)+`)
		GROUP BY visitor_id ORDER BY last_seen DESC
		SETTINGS prefer_column_name_to_alias = 1`, p); err != nil {
		return privacy.Safe[[]Person]{}, err
	}
	out, err := e.people(ctx, sc, q, currency, rows)
	return privacy.OptedOut(out), err
}

// Converters lists the period's visitors who reached goal g, most recent
// completion first. Callers must check the site has opted out of small-group
// hiding.
func (e *Engine) Converters(ctx context.Context, sc tenant.Scope, q Query, g goals.Goal, currency string) (privacy.Safe[[]Person], error) {
	where, p := q.where()
	cond := matchSQL(g.Matcher, "goal", p)
	var rows []personRow
	// The inner query reads only the goal's matching events to find the most
	// recent converters; profiles are then built for those visitors only,
	// instead of aggregating every visitor in the period.
	if err := ch.For(e.conn, sc).Select(ctx, &rows, `
		SELECT `+personCols+`, minIf(ts, `+cond+`) AS completed
		FROM events WHERE `+where+` AND visitor_id IN (
			SELECT visitor_id FROM events WHERE `+where+` AND `+cond+`
			GROUP BY visitor_id ORDER BY min(ts) DESC LIMIT `+strconv.Itoa(peopleLimit)+`)
		GROUP BY visitor_id ORDER BY completed DESC
		SETTINGS prefer_column_name_to_alias = 1`, p); err != nil {
		return privacy.Safe[[]Person]{}, err
	}
	out, err := e.people(ctx, sc, q, currency, rows)
	for i := range out {
		c := rows[i].Completed.UTC()
		out[i].CompletedAt = &c
	}
	return privacy.OptedOut(out), err
}

// people adds spend and the last-7-days activity to visitor rows.
func (e *Engine) people(ctx context.Context, sc tenant.Scope, q Query, currency string, rows []personRow) ([]Person, error) {
	out := make([]Person, len(rows))
	if len(rows) == 0 {
		return out, nil
	}
	ids := make([]string, len(rows))
	for i, r := range rows {
		ids[i] = strconv.FormatUint(r.Visitor, 10)
	}
	idList := "[" + strings.Join(ids, ",") + "]"
	s := ch.For(e.conn, sc)

	tz := q.TZ
	if tz == nil {
		tz = time.UTC
	}
	end := q.To.In(tz)
	if now := time.Now().In(tz); end.After(now) {
		end = now
	}
	lastDay := time.Date(end.Year(), end.Month(), end.Day(), 0, 0, 0, 0, tz)
	firstDay := lastDay.AddDate(0, 0, -6)

	// Spend and recent activity are independent lookups: run them together.
	var spent []struct {
		Visitor uint64 `ch:"visitor_id"`
		Spent   int64  `ch:"spent"`
	}
	var days []struct {
		Visitor uint64   `ch:"visitor_id"`
		Days    []string `ch:"days"`
	}
	spentErr := make(chan error, 1)
	go func() {
		// Revenue rows are read only for these visitors' customers, not for
		// the whole site.
		spentErr <- s.Select(ctx, &spent, `
			SELECT a.visitor_id AS visitor_id, toInt64(sum(r.amount_minor)) AS spent
			FROM (SELECT customer_ref, visitor_id FROM customer_attribution FINAL
			      WHERE `+ch.SiteFilter+` AND has({ids:Array(UInt64)}, visitor_id)) AS a
			INNER JOIN (SELECT customer_ref, amount_minor FROM revenue_events FINAL
			            WHERE `+ch.SiteFilter+` AND currency = {cur:String} AND customer_ref IN (
			                SELECT customer_ref FROM customer_attribution FINAL
			                WHERE `+ch.SiteFilter+` AND has({ids:Array(UInt64)}, visitor_id))) AS r
			ON r.customer_ref = a.customer_ref
			GROUP BY a.visitor_id`, ch.Params{"cur": currency, "ids": idList})
	}()
	daysErr := s.Select(ctx, &days, `
		SELECT visitor_id, groupUniqArray(toString(toDate(ts, `+q.tzLiteral()+`))) AS days
		FROM events WHERE `+ch.SiteFilter+` AND has({ids:Array(UInt64)}, visitor_id)
		  AND ts >= {from:DateTime64(6)} AND ts < {to:DateTime64(6)}
		GROUP BY visitor_id`, ch.Params{
		"ids":  idList,
		"from": firstDay.UTC().Format(chTime),
		"to":   lastDay.AddDate(0, 0, 1).UTC().Format(chTime),
	})
	if err := <-spentErr; err != nil {
		return nil, err
	}
	if daysErr != nil {
		return nil, daysErr
	}
	spentBy := make(map[uint64]int64, len(spent))
	for _, r := range spent {
		spentBy[r.Visitor] = r.Spent
	}
	daysBy := make(map[uint64]map[string]bool, len(days))
	for _, d := range days {
		m := make(map[string]bool, len(d.Days))
		for _, s := range d.Days {
			m[s] = true
		}
		daysBy[d.Visitor] = m
	}

	for i, r := range rows {
		active := make([]bool, 7)
		for j := range active {
			active[j] = daysBy[r.Visitor][firstDay.AddDate(0, 0, j).Format(time.DateOnly)]
		}
		out[i] = Person{
			Key: PersonKey(r.Visitor), Country: r.Country, Region: r.Region, Device: r.Device, OS: r.OS, Browser: r.Browser,
			Source: r.Source, Pageviews: r.Pageviews, FirstSeen: r.FirstSeen.UTC(), LastSeen: r.LastSeen.UTC(),
			Spent: spentBy[r.Visitor], Customer: r.Purchases > 0 || spentBy[r.Visitor] > 0, Active: active,
		}
	}
	return out, nil
}

// --- Timeline ---

type TimelineEvent struct {
	TS       time.Time         `json:"ts"`
	Name     string            `json:"name"` // "pageview", "$scroll", "$purchase" or a custom event
	Path     string            `json:"path"`
	Props    map[string]string `json:"props,omitempty"`
	Source   string            `json:"source,omitempty"`   // set on a visit's first event
	Referrer string            `json:"referrer,omitempty"` // set on a visit's first event
	Landing  bool              `json:"landing,omitempty"`  // first event of a visit
}

type Timeline struct {
	Person Person          `json:"person"`
	Events []TimelineEvent `json:"events"`
}

const timelineLimit = 500

// Timeline lists one visitor's events in the period, oldest first. Callers
// must check the site has opted out of small-group hiding.
func (e *Engine) Timeline(ctx context.Context, sc tenant.Scope, q Query, visitor uint64, currency string) (privacy.Safe[*Timeline], error) {
	q.Filters = nil
	where, p := q.where("visitor_id = {visitor:UInt64}")
	p["visitor"] = strconv.FormatUint(visitor, 10)
	s := ch.For(e.conn, sc)
	var prof []personRow
	if err := s.Select(ctx, &prof, `SELECT `+personCols+`, toDateTime64(0, 6) AS completed
		FROM events WHERE `+where+` GROUP BY visitor_id`, p); err != nil {
		return privacy.Safe[*Timeline]{}, err
	}
	if len(prof) == 0 {
		return privacy.OptedOut[*Timeline](nil), nil
	}
	people, err := e.people(ctx, sc, q, currency, prof)
	if err != nil {
		return privacy.Safe[*Timeline]{}, err
	}
	var rows []struct {
		TS       time.Time         `ch:"ts"`
		Name     string            `ch:"name"`
		Path     string            `ch:"pathname"`
		Props    map[string]string `ch:"props"`
		Session  uint64            `ch:"session_id"`
		Source   string            `ch:"source"`
		Referrer string            `ch:"referrer_domain"`
	}
	if err := s.Select(ctx, &rows, `
		SELECT ts, name, pathname, props, session_id, if(source = '', 'Direct', source) AS source, referrer_domain
		FROM events WHERE `+where+` ORDER BY ts LIMIT `+strconv.Itoa(timelineLimit), p); err != nil {
		return privacy.Safe[*Timeline]{}, err
	}
	seen := map[uint64]bool{}
	events := make([]TimelineEvent, len(rows))
	for i, r := range rows {
		ev := TimelineEvent{TS: r.TS.UTC(), Name: r.Name, Path: r.Path}
		if len(r.Props) > 0 {
			ev.Props = r.Props
		}
		if !seen[r.Session] {
			seen[r.Session] = true
			ev.Landing, ev.Source, ev.Referrer = true, r.Source, r.Referrer
		}
		events[i] = ev
	}
	return privacy.OptedOut(&Timeline{Person: people[0], Events: events}), nil
}
