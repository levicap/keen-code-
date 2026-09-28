package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"keen/internal/analytics"
	"keen/internal/goals"
	"keen/internal/insights"
	"keen/internal/tenant"
)

// SiteContext is what the toolbox knows about the site it serves. It is
// bound on the server; the model cannot choose another site.
type SiteContext struct {
	Scope    tenant.Scope
	Name     string
	Timezone *time.Location
	Currency string
	K        int
}

// Toolbox runs analytics tools for one site.
type Toolbox interface {
	Definitions() []ToolDef
	Run(ctx context.Context, site SiteContext, name string, input json.RawMessage) (any, error)
}

// ToolDef is a tool's name, description and JSON Schema for its input.
type ToolDef struct {
	Name        string
	Description string
	Properties  map[string]any
	Required    []string
}

var periodSchema = map[string]any{
	"type":        "string",
	"enum":        []string{"today", "yesterday", "7d", "30d", "90d", "12m"},
	"description": "Time range, ending now in the site's timezone. Results include the preceding period of the same length for comparison.",
}

func enum(desc string, values ...string) map[string]any {
	return map[string]any{"type": "string", "enum": values, "description": desc}
}

// EngineToolbox answers tools from the analytics engine. Every result it
// returns has already passed k-threshold suppression.
type EngineToolbox struct {
	Engine   *analytics.Engine
	Goals    *goals.Service
	Insights *insights.Generator
	Now      func() time.Time
}

func (t *EngineToolbox) Definitions() []ToolDef {
	return []ToolDef{
		{"get_overview", "Traffic totals for a period and the previous period: visitors, sessions, pageviews, bounce rate, average visit duration (seconds).",
			map[string]any{"period": periodSchema}, []string{"period"}},
		{"get_revenue", "Revenue totals (net of refunds), refunds, payments, paying and new customers, revenue per visitor, conversion rate (new customers / visitors), active subscribers and MRR. Money is in the site currency's major units.",
			map[string]any{"period": periodSchema}, []string{"period"}},
		{"get_sources", "Traffic by acquisition dimension (visitors, sessions, pageviews), with revenue and customers attributed by first touch.",
			map[string]any{"period": periodSchema, "dimension": enum("Grouping", "source", "medium", "campaign", "referrer")}, []string{"period", "dimension"}},
		{"get_pages", "Pages with visitors, pageviews, entries and exits, plus revenue and customers credited to each landing page.",
			map[string]any{"period": periodSchema}, []string{"period"}},
		{"get_conversion", "Conversion by dimension: visitors, customers, revenue, conversion rate (customers / visitors) and revenue per visitor for each value.",
			map[string]any{"period": periodSchema, "dimension": enum("Grouping", "source", "medium", "campaign", "landing_page", "country", "device")}, []string{"period", "dimension"}},
		{"compare_periods", "For each value of a dimension, a metric in the period and the previous period, with the absolute and relative change, sorted by the size of the change.",
			map[string]any{"period": periodSchema,
				"metric":    enum("Metric", "visitors", "revenue", "customers", "conversion_rate", "revenue_per_visitor"),
				"dimension": enum("Grouping", "source", "device", "country", "landing_page")},
			[]string{"period", "metric", "dimension"}},
		{"get_funnel", "Sessions reaching each step of a saved funnel, in order. Use an empty name to list the site's funnels.",
			map[string]any{"period": periodSchema, "funnel": map[string]any{"type": "string", "description": "Funnel name (case-insensitive), or empty to list funnels"}},
			[]string{"period", "funnel"}},
		{"get_goals", "Conversions for each of the site's goals: converting visitors, completions and conversion rate.",
			map[string]any{"period": periodSchema}, []string{"period"}},
		{"get_core_web_vitals", "Core Web Vitals p75 and good/needs improvement/poor shares, optionally by page or device, and conversion by LCP rating. Timings are in milliseconds; CLS is unitless.",
			map[string]any{"period": periodSchema, "by": enum("Breakdown", "none", "page", "device")}, []string{"period", "by"}},
		{"detect_anomalies", "Automated checks over the last complete week and day: significant revenue and conversion changes and their drivers, unusually valuable sources, pages that don't convert, slow-page effects, and traffic or revenue anomalies against the same weekday in prior weeks. Returns only statistically supported findings.",
			map[string]any{}, nil},
	}
}

type periodInput struct {
	Period    string `json:"period"`
	Dimension string `json:"dimension"`
	Metric    string `json:"metric"`
	Funnel    string `json:"funnel"`
	By        string `json:"by"`
}

// query turns a period name into a Query in the site's timezone (same rules as the dashboard).
func (t *EngineToolbox) query(site SiteContext, period string) (analytics.Query, error) {
	local := t.Now().In(site.Timezone)
	today := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, site.Timezone)
	q := analytics.Query{TZ: site.Timezone, K: site.K}
	switch period {
	case "today":
		q.From, q.To = today, today.AddDate(0, 0, 1)
	case "yesterday":
		q.From, q.To = today.AddDate(0, 0, -1), today
	case "7d":
		q.From, q.To = today.AddDate(0, 0, -6), today.AddDate(0, 0, 1)
	case "30d":
		q.From, q.To = today.AddDate(0, 0, -29), today.AddDate(0, 0, 1)
	case "90d":
		q.From, q.To = today.AddDate(0, 0, -89), today.AddDate(0, 0, 1)
	case "12m":
		q.From, q.To = today.AddDate(-1, 0, 1), today.AddDate(0, 0, 1)
	default:
		return q, fmt.Errorf("unknown period %q", period)
	}
	return q, nil
}

func periodInfo(q analytics.Query) map[string]string {
	p := q.Previous()
	day := func(t time.Time) string { return t.In(q.TZ).Format(time.DateOnly) }
	return map[string]string{
		"from": day(q.From), "to_exclusive": day(q.To),
		"previous_from": day(p.From), "previous_to_exclusive": day(p.To),
	}
}

// major converts minor currency units to major units.
func (s SiteContext) major(minor int64) float64 {
	if s.Currency == "JPY" || s.Currency == "KRW" {
		return float64(minor)
	}
	return float64(minor) / 100
}

func ratio(a, b uint64) *float64 {
	if b == 0 {
		return nil
	}
	r := math.Round(float64(a)/float64(b)*10000) / 10000
	return &r
}

func (t *EngineToolbox) Run(ctx context.Context, site SiteContext, name string, raw json.RawMessage) (any, error) {
	var in periodInput
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &in); err != nil {
			return nil, fmt.Errorf("invalid input: %w", err)
		}
	}
	sc := site.Scope
	if name == "detect_anomalies" {
		found, err := t.Insights.Detect(ctx, sc.SiteID)
		if err != nil {
			return nil, err
		}
		if found == nil {
			found = []insights.Insight{}
		}
		return map[string]any{"findings": found, "note": "Only findings that meet sample-size and significance thresholds are listed."}, nil
	}
	q, err := t.query(site, in.Period)
	if err != nil {
		return nil, err
	}
	out := map[string]any{"period": periodInfo(q), "currency": site.Currency}

	switch name {
	case "get_overview":
		res, err := t.Engine.Overview(ctx, sc, q)
		if err != nil {
			return nil, err
		}
		out["current"], out["previous"] = res.Value().Current, res.Value().Previous

	case "get_revenue":
		res, err := t.Engine.RevenueOverview(ctx, sc, q, site.Currency)
		if err != nil {
			return nil, err
		}
		r := res.Value()
		out["current"], out["previous"] = site.revenueTotals(r.Current), site.revenueTotals(r.Previous)
		out["active_subscribers"] = r.Subscribers
		if r.MRR != nil {
			out["mrr"] = site.major(*r.MRR)
		}
		out["payments_in_other_currencies_excluded"] = r.OtherCurrencyPayments

	case "get_sources", "get_conversion":
		rows, other, err := t.conversionRows(ctx, site, q, in.Dimension, name == "get_sources")
		if err != nil {
			return nil, err
		}
		out["dimension"], out["rows"] = in.Dimension, rows
		if other != "" {
			out["note"] = other
		}

	case "get_pages":
		pages, err := t.Engine.Pages(ctx, sc, q, 25)
		if err != nil {
			return nil, err
		}
		rev, err := t.Engine.RevenueBreakdown(ctx, sc, q, "landing_page", site.Currency, 100)
		if err != nil {
			return nil, err
		}
		byPage := map[string]analytics.RevenueRow{}
		for _, r := range rev.Value().Rows {
			byPage[r.Value] = r
		}
		var rows []map[string]any
		for _, p := range pages.Value().Rows {
			row := map[string]any{"page": p.Page, "visitors": p.Visitors, "pageviews": p.Pageviews, "entries": p.Entries, "exits": p.Exits}
			if r, ok := byPage[p.Page]; ok {
				row["revenue_as_landing_page"] = site.major(r.Revenue)
				row["customers_as_landing_page"] = r.Customers
				row["conversion_rate_of_entries"] = ratio(r.Customers, p.Entries)
			}
			rows = append(rows, row)
		}
		out["pages"] = rows
		if pages.Value().Other != nil {
			out["other_pages"] = map[string]any{"groups": pages.Value().OtherGroups, "visitors": pages.Value().Other.Visitors}
		}

	case "compare_periods":
		cur, _, err := t.conversionRows(ctx, site, q, in.Dimension, false)
		if err != nil {
			return nil, err
		}
		prev, _, err := t.conversionRows(ctx, site, q.Previous(), in.Dimension, false)
		if err != nil {
			return nil, err
		}
		out["dimension"], out["metric"], out["rows"] = in.Dimension, in.Metric, comparePeriods(cur, prev, in.Metric)

	case "get_funnel":
		list, err := t.Goals.Funnels(ctx, sc)
		if err != nil {
			return nil, err
		}
		names := make([]string, len(list))
		var match *goals.Funnel
		for i := range list {
			names[i] = list[i].Name
			if strings.EqualFold(list[i].Name, strings.TrimSpace(in.Funnel)) {
				match = &list[i]
			}
		}
		if match == nil {
			return map[string]any{"funnels": names, "note": "Call again with one of these names."}, nil
		}
		res, err := t.Engine.Funnel(ctx, sc, q, match.Steps, match.Window)
		if err != nil {
			return nil, err
		}
		out["funnel"], out["steps"] = match.Name, res.Value()

	case "get_goals":
		list, err := t.Goals.Goals(ctx, sc)
		if err != nil {
			return nil, err
		}
		res, err := t.Engine.Goals(ctx, sc, q, list)
		if err != nil {
			return nil, err
		}
		out["goals"] = res.Value()

	case "get_core_web_vitals":
		sum, err := t.Engine.VitalsSummary(ctx, sc, q)
		if err != nil {
			return nil, err
		}
		out["summary"], out["thresholds"] = sum.Value(), analytics.VitalThresholds
		if in.By == "page" || in.By == "device" {
			br, err := t.Engine.VitalsBreakdown(ctx, sc, q, in.By, 15)
			if err != nil {
				return nil, err
			}
			out["by_"+in.By] = br.Value()
		}
		conv, err := t.Engine.VitalsConversion(ctx, sc, q, "lcp", goals.Matcher{Kind: "purchase"})
		if err != nil {
			return nil, err
		}
		out["purchase_conversion_by_lcp_rating"] = conv.Value()

	default:
		return nil, fmt.Errorf("unknown tool %q", name)
	}
	return out, nil
}

func (s SiteContext) revenueTotals(t analytics.RevenueTotals) map[string]any {
	if t.Suppressed {
		return map[string]any{"suppressed": true}
	}
	m := map[string]any{
		"payments": t.Payments, "customers": t.Customers, "new_customers": t.NewCustomers, "visitors": t.Visitors,
		"conversion_rate": t.ConversionRate,
	}
	if t.Revenue != nil {
		m["revenue"] = s.major(*t.Revenue)
	}
	if t.Refunds != nil {
		m["refunds"] = s.major(*t.Refunds)
	}
	if t.RevenuePerVisitor != nil {
		m["revenue_per_visitor"] = math.Round(s.major(int64(math.Round(*t.RevenuePerVisitor)))*100) / 100
	}
	return m
}

type convRow struct {
	Value             string   `json:"value"`
	Visitors          uint64   `json:"visitors"`
	Sessions          uint64   `json:"sessions,omitempty"`
	Pageviews         uint64   `json:"pageviews,omitempty"`
	Customers         uint64   `json:"customers"`
	Revenue           float64  `json:"revenue"`
	ConversionRate    *float64 `json:"conversion_rate"`
	RevenuePerVisitor *float64 `json:"revenue_per_visitor"`
}

// conversionRows merges traffic and first-touch revenue per dimension value.
// Both inputs are suppressed; groups folded into "Other" are summarised in a note.
func (t *EngineToolbox) conversionRows(ctx context.Context, site SiteContext, q analytics.Query, dim string, withTraffic bool) ([]convRow, string, error) {
	traffic, err := t.Engine.Breakdown(ctx, site.Scope, q, dim, 25)
	if err != nil {
		return nil, "", err
	}
	byValue := map[string]*convRow{}
	var order []string
	for _, r := range traffic.Value().Rows {
		row := &convRow{Value: r.Value, Visitors: r.Visitors}
		if withTraffic {
			row.Sessions, row.Pageviews = r.Sessions, r.Pageviews
		}
		byValue[r.Value] = row
		order = append(order, r.Value)
	}
	if _, ok := analytics.AttributionDims[dim]; ok {
		rev, err := t.Engine.RevenueBreakdown(ctx, site.Scope, q, dim, site.Currency, 25)
		if err != nil {
			return nil, "", err
		}
		for _, r := range rev.Value().Rows {
			row, ok := byValue[r.Value]
			if !ok {
				row = &convRow{Value: r.Value}
				byValue[r.Value] = row
				order = append(order, r.Value)
			}
			row.Customers, row.Revenue = r.Customers, site.major(r.Revenue)
		}
	}
	rows := make([]convRow, 0, len(order))
	for _, v := range order {
		r := byValue[v]
		r.ConversionRate = ratio(r.Customers, r.Visitors)
		if r.Visitors > 0 {
			rpv := math.Round(r.Revenue/float64(r.Visitors)*100) / 100
			r.RevenuePerVisitor = &rpv
		}
		rows = append(rows, *r)
	}
	note := ""
	if tr := traffic.Value(); tr.Suppressed {
		note = "All groups are below the site's minimum group size and are hidden."
	} else if tr.Other != nil {
		note = fmt.Sprintf("%d smaller groups (%d visitors in total) are combined and not listed.", tr.OtherGroups, tr.Other.Visitors)
	}
	return rows, note, nil
}

func comparePeriods(cur, prev []convRow, metric string) []map[string]any {
	get := func(r convRow) *float64 {
		var v float64
		switch metric {
		case "visitors":
			v = float64(r.Visitors)
		case "revenue":
			v = r.Revenue
		case "customers":
			v = float64(r.Customers)
		case "conversion_rate":
			if r.ConversionRate == nil {
				return nil
			}
			v = *r.ConversionRate
		case "revenue_per_visitor":
			if r.RevenuePerVisitor == nil {
				return nil
			}
			v = *r.RevenuePerVisitor
		}
		return &v
	}
	prevBy := map[string]convRow{}
	for _, p := range prev {
		prevBy[p.Value] = p
	}
	var out []map[string]any
	for _, c := range cur {
		cv := get(c)
		p, ok := prevBy[c.Value]
		if cv == nil || !ok {
			continue
		}
		pv := get(p)
		if pv == nil {
			continue
		}
		row := map[string]any{"value": c.Value, "current": *cv, "previous": *pv,
			"change": math.Round((*cv-*pv)*10000) / 10000, "visitors": c.Visitors, "previous_visitors": p.Visitors}
		if *pv != 0 {
			row["relative_change"] = math.Round((*cv-*pv) / *pv * 10000) / 10000
		}
		out = append(out, row)
	}
	sort.SliceStable(out, func(i, j int) bool {
		return math.Abs(out[i]["change"].(float64)) > math.Abs(out[j]["change"].(float64))
	})
	return out
}
