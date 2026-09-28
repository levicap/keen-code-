// Package analytics answers dashboard questions from ClickHouse. Every
// function takes a tenant scope (the site is bound from it, never from input)
// and returns results wrapped in privacy.Safe, after k-threshold suppression.
package analytics

import (
	"fmt"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"time"

	"keen/internal/ch"
)

// Dimensions maps public dimension names to event columns. Only these may be
// used for breakdowns and filters.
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
	Filters  map[string]string
	K        int // minimum group size
}

// withoutPageFilter drops the page filter: in funnels and journeys it would
// remove the other steps of each visit instead of selecting visits.
func (q Query) withoutPageFilter() Query {
	if _, ok := q.Filters["page"]; !ok {
		return q
	}
	f := make(map[string]string, len(q.Filters))
	for k, v := range q.Filters {
		if k != "page" {
			f[k] = v
		}
	}
	q.Filters = f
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

const chTime = "2006-01-02 15:04:05.000000"

// where builds the WHERE clause and parameters: site, time range, filters.
// Filter values are bound as parameters; column names come from Dimensions.
func (q Query) where(extra ...string) (string, ch.Params) {
	conds := []string{ch.SiteFilter, "ts >= {from:DateTime64(6)}", "ts < {to:DateTime64(6)}"}
	params := ch.Params{"from": q.From.UTC().Format(chTime), "to": q.To.UTC().Format(chTime)}
	keys := make([]string, 0, len(q.Filters))
	for k := range q.Filters {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		col, ok := Dimensions[k]
		if !ok {
			continue
		}
		conds = append(conds, fmt.Sprintf("%s = {f_%s:String}", col, k))
		params["f_"+k] = q.Filters[k]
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

// ParseFilters reads "f.<dimension>=value" parameters.
func ParseFilters(v url.Values) map[string]string {
	out := map[string]string{}
	for key, vals := range v {
		dim, ok := strings.CutPrefix(key, "f.")
		if !ok || len(vals) == 0 {
			continue
		}
		if _, known := Dimensions[dim]; known && len(vals[0]) <= 512 {
			out[dim] = vals[0]
		}
	}
	return out
}
