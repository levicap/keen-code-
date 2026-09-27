package insights

import (
	"context"
	"encoding/json"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/analytics"
	"keen/internal/goals"
	"keen/internal/tenant"
)

// Generator gathers each site's data through the analytics engine (so every
// input is already threshold-suppressed), applies the rules and stores new
// insights.
type Generator struct {
	Pool   *pgxpool.Pool
	Engine *analytics.Engine
	Log    *slog.Logger
	Now    func() time.Time
}

type siteInfo struct {
	id, org  uuid.UUID
	tz       *time.Location
	k        int
	currency string
}

// RunAll generates insights for every active site.
func (g *Generator) RunAll(ctx context.Context) error {
	rows, err := g.Pool.Query(ctx, `SELECT id, organization_id, timezone, k_threshold, currency FROM sites WHERE deleted_at IS NULL`)
	if err != nil {
		return err
	}
	sites, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (siteInfo, error) {
		var s siteInfo
		var tz string
		err := r.Scan(&s.id, &s.org, &tz, &s.k, &s.currency)
		if s.tz, _ = time.LoadLocation(tz); s.tz == nil {
			s.tz = time.UTC
		}
		return s, err
	})
	if err != nil {
		return err
	}
	for _, s := range sites {
		if _, err := g.RunSite(ctx, s.id); err != nil && ctx.Err() == nil {
			g.Log.Error("generate insights", "site_id", s.id, "err", err)
		}
	}
	return ctx.Err()
}

// RunSite generates and stores insights for one site; it returns how many were new.
func (g *Generator) RunSite(ctx context.Context, siteID uuid.UUID) (int, error) {
	var s siteInfo
	var tz string
	if err := g.Pool.QueryRow(ctx, `SELECT id, organization_id, timezone, k_threshold, currency FROM sites
		WHERE id = $1 AND deleted_at IS NULL`, siteID).Scan(&s.id, &s.org, &tz, &s.k, &s.currency); err != nil {
		return 0, err
	}
	if s.tz, _ = time.LoadLocation(tz); s.tz == nil {
		s.tz = time.UTC
	}
	found, err := g.generate(ctx, s)
	if err != nil {
		return 0, err
	}
	created := 0
	for _, in := range found {
		ev, _ := json.Marshal(in.Evidence)
		tag, err := g.Pool.Exec(ctx, `
			INSERT INTO insights (id, site_id, organization_id, kind, dedupe_key, severity, title, body, evidence, period_start, period_end)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
			ON CONFLICT (site_id, kind, dedupe_key, period_end) DO NOTHING`,
			uuid.Must(uuid.NewV7()), s.id, s.org, in.Kind, in.Key, in.Severity, in.Title, in.Body, ev, in.PeriodStart, in.PeriodEnd)
		if err != nil {
			return created, err
		}
		created += int(tag.RowsAffected())
	}
	return created, nil
}

func (g *Generator) generate(ctx context.Context, s siteInfo) ([]Insight, error) {
	sc := tenant.Scope{OrgID: s.org, SiteID: s.id}
	local := g.Now().In(s.tz)
	today := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, s.tz)
	cur := analytics.Query{From: today.AddDate(0, 0, -7), To: today, TZ: s.tz, K: s.k}
	prev := cur.Previous()

	w := Week{CurFrom: cur.From, CurTo: cur.To, Currency: s.currency, Segments: map[string][2][]Segment{}}
	rev, err := g.Engine.RevenueOverview(ctx, sc, cur, s.currency)
	if err != nil {
		return nil, err
	}
	ro := rev.Value()
	w.Cur, w.Prev = totals(ro.Current), totals(ro.Previous)
	w.HasRevenue = deref(ro.Current.Payments)+deref(ro.Previous.Payments) > 0

	var out []Insight
	if w.HasRevenue {
		for _, dim := range []string{"source", "device", "landing_page"} {
			c, err := g.segments(ctx, sc, cur, dim, s.currency)
			if err != nil {
				return nil, err
			}
			p, err := g.segments(ctx, sc, prev, dim, s.currency)
			if err != nil {
				return nil, err
			}
			w.Segments[dim] = [2][]Segment{c, p}
		}
		if in := RevenueChange(w); in != nil {
			out = append(out, *in)
		}
		out = append(out, ConversionShifts(w)...)
		out = append(out, HighValueSources(w)...)

		pages, err := g.Engine.Pages(ctx, sc, cur, 100)
		if err != nil {
			return nil, err
		}
		customersByPage := map[string]uint64{}
		for _, seg := range w.Segments["landing_page"][0] {
			customersByPage[seg.Value] = seg.Customers
		}
		var pc []PageConversion
		for _, p := range pages.Value().Rows {
			pc = append(pc, PageConversion{Page: p.Page, Entries: p.Entries, Customers: customersByPage[p.Page]})
		}
		out = append(out, LeakyPages(w, pc)...)

		vc, err := g.Engine.VitalsConversion(ctx, sc, cur, "lcp", goals.Matcher{Kind: "purchase"})
		if err != nil {
			return nil, err
		}
		var rows []RatingConversion
		for _, r := range vc.Value() {
			if r.Sessions != nil && r.Conversions != nil {
				rows = append(rows, RatingConversion{Rating: r.Rating, Sessions: *r.Sessions, Conversions: *r.Conversions})
			}
		}
		if in := SlowPagesConvertLess(w, rows); in != nil {
			out = append(out, *in)
		}
	}

	// Anomalies on the last complete day, against the same weekday in prior weeks.
	daily := analytics.Query{From: today.AddDate(0, 0, -29), To: today, TZ: s.tz, K: s.k}
	ts, err := g.Engine.Timeseries(ctx, sc, daily, "day")
	if err != nil {
		return nil, err
	}
	var visitors []DayPoint
	for _, p := range ts.Value() {
		if p.Visitors != nil {
			visitors = append(visitors, DayPoint{Day: time.Unix(p.T, 0).In(s.tz), Value: float64(*p.Visitors)})
		}
	}
	if in := Anomaly(visitors, "visitors", s.currency); in != nil {
		out = append(out, *in)
	}
	if w.HasRevenue {
		rts, err := g.Engine.RevenueTimeseries(ctx, sc, daily, s.currency)
		if err != nil {
			return nil, err
		}
		var revenue []DayPoint
		for _, p := range rts.Value() {
			if p.Revenue != nil {
				revenue = append(revenue, DayPoint{Day: time.Unix(p.T, 0).In(s.tz), Value: float64(*p.Revenue)})
			}
		}
		if in := Anomaly(revenue, "revenue", s.currency); in != nil {
			out = append(out, *in)
		}
	}
	return out, nil
}

func (g *Generator) segments(ctx context.Context, sc tenant.Scope, q analytics.Query, dim, currency string) ([]Segment, error) {
	res, err := g.Engine.RevenueBreakdown(ctx, sc, q, dim, currency, 100)
	if err != nil {
		return nil, err
	}
	var out []Segment
	for _, r := range res.Value().Rows {
		out = append(out, Segment{Value: r.Value, Visitors: r.Visitors, Customers: r.Customers, Revenue: r.Revenue})
	}
	return out, nil
}

func totals(t analytics.RevenueTotals) Totals {
	var out Totals
	out.Visitors = deref(t.Visitors)
	out.NewCustomers = deref(t.NewCustomers)
	if t.Revenue != nil {
		out.Revenue = *t.Revenue
	}
	return out
}

func deref(p *uint64) uint64 {
	if p == nil {
		return 0
	}
	return *p
}

// Detect computes current insights for a site without storing them (used by
// the AI analyst's detect_anomalies tool).
func (g *Generator) Detect(ctx context.Context, siteID uuid.UUID) ([]Insight, error) {
	var s siteInfo
	var tz string
	if err := g.Pool.QueryRow(ctx, `SELECT id, organization_id, timezone, k_threshold, currency FROM sites
		WHERE id = $1 AND deleted_at IS NULL`, siteID).Scan(&s.id, &s.org, &tz, &s.k, &s.currency); err != nil {
		return nil, err
	}
	if s.tz, _ = time.LoadLocation(tz); s.tz == nil {
		s.tz = time.UTC
	}
	return g.generate(ctx, s)
}
