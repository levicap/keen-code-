// Package milestones runs Milestone Quest: badges a site earns as it is set
// up and grows. Progress is measured from site-wide aggregates only, and a
// badge, once earned, is stored and kept.
package milestones

import (
	"context"
	"math"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/analytics"
	"keen/internal/revenuecat"
	"keen/internal/tenant"
)

// Facts is everything quests are measured with.
type Facts struct {
	analytics.MilestoneStats
	Goals, Funnels   int
	Teammates        bool // another member, or an invitation sent
	Shared           bool // public dashboard on
	RevenueConnected bool // Stripe or RevenueCat
	Currency         string
}

// Unit tells the dashboard how to show a quest's numbers.
type Unit string

const (
	Count   Unit = "count"
	Money   Unit = "money"   // minor units of the site currency
	Percent Unit = "percent" // 0-1
	Done    Unit = "done"    // yes/no
)

type Track string

const (
	Setup   Track = "setup"
	Growth  Track = "growth"
	Revenue Track = "revenue"
)

type quest struct {
	Key      string
	Track    Track
	Unit     Unit
	Target   func(f Facts) float64
	Progress func(f Facts) float64
}

func flag(b bool) float64 {
	if b {
		return 1
	}
	return 0
}

func fixed(v float64) func(Facts) float64 { return func(Facts) float64 { return v } }

// quests, in display order within each track. Keys are stable: they are
// stored when earned, so renaming one would reset it.
var quests = []quest{
	{"install", Setup, Done, fixed(1), func(f Facts) float64 { return flag(f.HasEvents) }},
	{"custom_event", Setup, Done, fixed(1), func(f Facts) float64 { return flag(f.CustomEvents > 0) }},
	{"first_goal", Setup, Done, fixed(1), func(f Facts) float64 { return flag(f.Goals > 0) }},
	{"first_funnel", Setup, Done, fixed(1), func(f Facts) float64 { return flag(f.Funnels > 0) }},
	{"teammate", Setup, Done, fixed(1), func(f Facts) float64 { return flag(f.Teammates) }},
	{"public_dashboard", Setup, Done, fixed(1), func(f Facts) float64 { return flag(f.Shared) }},

	{"visitors_100", Growth, Count, fixed(100), func(f Facts) float64 { return float64(f.Visitors30d) }},
	{"visitors_1k", Growth, Count, fixed(1_000), func(f Facts) float64 { return float64(f.Visitors30d) }},
	{"visitors_10k", Growth, Count, fixed(10_000), func(f Facts) float64 { return float64(f.Visitors30d) }},
	{"visitors_100k", Growth, Count, fixed(100_000), func(f Facts) float64 { return float64(f.Visitors30d) }},
	{"sources_5", Growth, Count, fixed(5), func(f Facts) float64 { return float64(f.Sources7d) }},
	{"countries_10", Growth, Count, fixed(10), func(f Facts) float64 { return float64(f.Countries30d) }},

	{"revenue_connected", Revenue, Done, fixed(1), func(f Facts) float64 { return flag(f.RevenueConnected) }},
	{"first_sale", Revenue, Done, fixed(1), func(f Facts) float64 { return flag(f.AttributedSales > 0) }},
	{"customers_10", Revenue, Count, fixed(10), func(f Facts) float64 { return float64(f.Customers) }},
	{"revenue_1k", Revenue, Money,
		func(f Facts) float64 { return float64(revenuecat.ToMinor(1000, f.Currency)) },
		func(f Facts) float64 { return float64(f.Revenue) }},
	{"conversion_2pct", Revenue, Percent, fixed(0.02), func(f Facts) float64 {
		if f.Visitors30d == 0 {
			return 0
		}
		return float64(f.NewCustomers30d) / float64(f.Visitors30d)
	}},
	{"rpv_1", Revenue, Money,
		func(f Facts) float64 { return float64(revenuecat.ToMinor(1, f.Currency)) },
		func(f Facts) float64 { return f.BestSourceRPV }},
}

// Quest is one quest's state, as served to the dashboard.
type Quest struct {
	Key      string     `json:"key"`
	Track    Track      `json:"track"`
	Unit     Unit       `json:"unit"`
	Progress float64    `json:"progress"`
	Target   float64    `json:"target"`
	EarnedAt *time.Time `json:"earned_at"`
	New      bool       `json:"new,omitempty"` // earned on this request
}

type Result struct {
	Level    int     `json:"level"`
	Done     int     `json:"done"`
	Total    int     `json:"total"`
	Currency string  `json:"currency"`
	Quests   []Quest `json:"quests"`
}

// LevelFor: one level for every two quests done, starting at 1.
func LevelFor(done int) int { return done/2 + 1 }

// Evaluate measures every quest against the facts. earned holds badges
// already stored; quests that reach their target now are marked New.
func Evaluate(f Facts, earned map[string]time.Time, now time.Time) Result {
	r := Result{Total: len(quests), Currency: f.Currency}
	for _, q := range quests {
		target, progress := q.Target(f), q.Progress(f)
		out := Quest{Key: q.Key, Track: q.Track, Unit: q.Unit, Progress: round(progress), Target: target}
		if at, ok := earned[q.Key]; ok {
			out.EarnedAt = &at
		} else if progress >= target {
			at := now.UTC()
			out.EarnedAt, out.New = &at, true
		}
		if out.EarnedAt != nil {
			r.Done++
		}
		r.Quests = append(r.Quests, out)
	}
	r.Level = LevelFor(r.Done)
	return r
}

func round(v float64) float64 { return math.Round(v*10000) / 10000 }

// Service loads facts, evaluates quests and stores new badges. Progress is
// computed on each request (a handful of light aggregate queries), so it
// reflects a goal or teammate added a moment ago.
type Service struct {
	Pool      *pgxpool.Pool
	Analytics *analytics.Engine
	Now       func() time.Time
}

func (s *Service) Get(ctx context.Context, sc tenant.Scope, currency string) (Result, error) {
	now := s.Now()
	f, err := s.facts(ctx, sc, currency, now)
	if err != nil {
		return Result{}, err
	}
	earned, err := s.earned(ctx, sc)
	if err != nil {
		return Result{}, err
	}
	res := Evaluate(f, earned, now)
	for i, q := range res.Quests {
		if !q.New {
			continue
		}
		// Only the request that stores the badge reports it as new, so two
		// open tabs don't both celebrate it.
		tag, err := s.Pool.Exec(ctx, `INSERT INTO site_milestones (site_id, key, earned_at) VALUES ($1, $2, $3)
			ON CONFLICT DO NOTHING`, sc.SiteID, q.Key, *q.EarnedAt)
		if err != nil {
			return Result{}, err
		}
		res.Quests[i].New = tag.RowsAffected() == 1
	}
	return res, nil
}

func (s *Service) earned(ctx context.Context, sc tenant.Scope) (map[string]time.Time, error) {
	rows, err := s.Pool.Query(ctx, `SELECT key, earned_at FROM site_milestones m
		JOIN sites s ON s.id = m.site_id WHERE m.site_id = $1 AND s.organization_id = $2`, sc.SiteID, sc.OrgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]time.Time{}
	for rows.Next() {
		var k string
		var at time.Time
		if err := rows.Scan(&k, &at); err != nil {
			return nil, err
		}
		out[k] = at
	}
	return out, rows.Err()
}

func (s *Service) facts(ctx context.Context, sc tenant.Scope, currency string, now time.Time) (Facts, error) {
	f := Facts{Currency: currency}
	stats, err := s.Analytics.MilestoneStats(ctx, sc, currency, now)
	if err != nil {
		return f, err
	}
	f.MilestoneStats = stats
	err = s.Pool.QueryRow(ctx, `
		SELECT (SELECT count(*) FROM goals WHERE site_id = $1),
		       (SELECT count(*) FROM funnels WHERE site_id = $1),
		       (SELECT count(*) FROM memberships WHERE organization_id = $2) > 1
		           OR EXISTS (SELECT 1 FROM invitations WHERE organization_id = $2),
		       (SELECT share_token IS NOT NULL FROM sites WHERE id = $1 AND organization_id = $2),
		       EXISTS (SELECT 1 FROM stripe_connections WHERE site_id = $1)
		           OR EXISTS (SELECT 1 FROM revenuecat_connections WHERE site_id = $1)`,
		sc.SiteID, sc.OrgID).Scan(&f.Goals, &f.Funnels, &f.Teammates, &f.Shared, &f.RevenueConnected)
	return f, err
}
