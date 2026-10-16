// Package analytics answers dashboard questions from ClickHouse. Every
// function takes a tenant scope (the site is bound from it, never from input)
// and returns results wrapped in privacy.Safe, after k-threshold suppression.
package analytics

import (
	"regexp"
	"strconv"
	"strings"
	"time"

	"keen/internal/ch"
	"keen/internal/goals"
)

// Dimensions maps public dimension names to event columns. Only these may be
// used for breakdowns and filters, along with the derived and visit
// dimensions in filters.go.
var Dimensions = map[string]string{
	"source":       "source",
	"medium":       "medium",
	"campaign":     "campaign",
	"referrer":     "referrer_domain",
	"landing_page": "landing_page",
	"page":         "pathname",
	"country":      "country",
	"region":       "region",
	"device":       "device_type",
	"browser":      "browser",
	"os":           "os",
}

// Query selects a time range and optional dimension filters for one site.
type Query struct {
	From, To time.Time      // [From, To)
	TZ       *time.Location // site reporting timezone
	Filters  Filters
	K        int // minimum group size
	// Goals holds the matchers of the goals that goal filters refer to,
	// keyed by goal ID; the API layer loads them for the site.
	Goals map[string]goals.Matcher
	// RawFrom is when the site's raw events start (its raw retention).
	// Overview, timeseries and breakdowns of earlier periods read the hourly
	// aggregates instead, which keep fewer metrics. Zero means raw data only.
	RawFrom time.Time
}

// withoutPageFilter drops the page filter: in funnels and journeys it would
// remove the other steps of each visit instead of selecting visits.
func (q Query) withoutPageFilter() Query {
	if !q.Filters.Has("page") {
		return q
	}
	q.Filters = q.Filters.Without("page")
	return q
}

// Filtered reports whether the query narrows to a segment. Filtered totals
// are subject to the threshold; whole-site totals are not.
func (q Query) Filtered() bool { return len(q.Filters) > 0 }

// Previous returns the same-length period immediately before q.
func (q Query) Previous() Query {
	p := q
	d := q.To.Sub(q.From)
	p.From, p.To = q.From.Add(-d), q.From
	return p
}

// YearBefore returns the same dates one year earlier.
func (q Query) YearBefore() Query {
	p := q
	p.From, p.To = q.From.AddDate(-1, 0, 0), q.To.AddDate(-1, 0, 0)
	return p
}

// Between returns q over another range, keeping filters and settings.
func (q Query) Between(from, to time.Time) Query {
	q.From, q.To = from, to
	return q
}

const chTime = "2006-01-02 15:04:05.000000"

// timeRange is the period condition; subqueries reuse its parameters.
const timeRange = "ts >= {from:DateTime64(6)} AND ts < {to:DateTime64(6)}"

// where builds the WHERE clause and parameters: site, time range, filters.
// Filter values are bound as parameters; column names come from Dimensions.
func (q Query) where(extra ...string) (string, ch.Params) {
	conds := []string{ch.SiteFilter, timeRange}
	params := ch.Params{"from": q.From.UTC().Format(chTime), "to": q.To.UTC().Format(chTime)}
	for i, f := range q.Filters {
		if c := q.filterCond(f, "f"+strconv.Itoa(i), params); c != "" {
			conds = append(conds, c)
		}
	}
	conds = append(conds, extra...)
	return strings.Join(conds, " AND "), params
}

var tzRE = regexp.MustCompile(`^[A-Za-z0-9_+\-/]{1,64}$`)

// tzLiteral returns the timezone as a SQL string literal. ClickHouse needs
// timezones as constants; the name is validated by time.LoadLocation and a
// strict character check, so it can't break out of the literal.
func (q Query) tzLiteral() string {
	name := "UTC"
	if q.TZ != nil && tzRE.MatchString(q.TZ.String()) && q.TZ.String() != "Local" {
		name = q.TZ.String()
	}
	return "'" + name + "'"
}
