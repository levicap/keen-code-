package lifecycle

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/ClickHouse/clickhouse-go/v2/lib/driver"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Retention deletes data older than each site's retention settings:
// raw events and web vitals after raw_retention_days, and aggregates,
// revenue, attribution, insights and AI conversations after
// agg_retention_months. Table TTLs (25 months) are a backstop.
type Retention struct {
	Pool *pgxpool.Pool
	CH   driver.Conn
	Log  *slog.Logger
	Now  func() time.Time
}

type retentionGroup struct {
	RawDays   int
	AggMonths int
	Sites     []uuid.UUID
}

// Run applies retention to every active site and returns how many
// ClickHouse deletes it issued.
func (r *Retention) Run(ctx context.Context) (int, error) {
	rows, err := r.Pool.Query(ctx, `SELECT raw_retention_days, agg_retention_months, array_agg(id)
		FROM sites WHERE deleted_at IS NULL GROUP BY 1, 2`)
	if err != nil {
		return 0, err
	}
	groups, err := pgx.CollectRows(rows, pgx.RowToStructByPos[retentionGroup])
	if err != nil {
		return 0, err
	}
	now := r.Now().UTC()
	deletes := 0
	for _, g := range groups {
		rawCutoff := now.AddDate(0, 0, -g.RawDays)
		aggCutoff := now.AddDate(0, -g.AggMonths, 0)
		for _, t := range siteTables {
			cutoff := rawCutoff
			switch t.Retention {
			case none:
				continue
			case aggregate:
				cutoff = aggCutoff
			}
			n, err := r.expire(ctx, t, g.Sites, cutoff)
			if err != nil {
				return deletes, fmt.Errorf("retention %s: %w", t.Name, err)
			}
			deletes += n
		}
		for _, q := range []string{
			`DELETE FROM insights WHERE site_id = ANY($1) AND period_end < $2`,
			`DELETE FROM ai_conversations WHERE site_id = ANY($1) AND updated_at < $2`,
			`DELETE FROM attribution_links WHERE site_id = ANY($1) AND touched_at < $2`,
		} {
			if _, err := r.Pool.Exec(ctx, q, g.Sites, aggCutoff); err != nil {
				return deletes, err
			}
		}
	}
	// Webhook idempotency keys are only needed while Stripe may retry (3 days).
	for _, table := range []string{"stripe_events_processed", "revenuecat_events_processed"} {
		if _, err := r.Pool.Exec(ctx, `DELETE FROM `+table+` WHERE received_at < $1`, now.AddDate(0, 0, -30)); err != nil {
			return deletes, err
		}
	}
	return deletes, nil
}

// expire deletes rows older than cutoff. It checks first, so a quiet run
// issues no deletes.
func (r *Retention) expire(ctx context.Context, t chTable, sites []uuid.UUID, cutoff time.Time) (int, error) {
	where := fmt.Sprintf("site_id IN ? AND %s < ?", t.TimeColumn)
	var n uint64
	if err := r.CH.QueryRow(ctx, "SELECT count() FROM "+t.Name+" WHERE "+where, sites, cutoff).Scan(&n); err != nil {
		return 0, err
	}
	if n == 0 {
		return 0, nil
	}
	// Lightweight delete: rows disappear from queries at once and are
	// removed from disk as parts merge.
	if err := r.CH.Exec(ctx, "DELETE FROM "+t.Name+" WHERE "+where, sites, cutoff); err != nil {
		return 0, err
	}
	if r.Log != nil {
		r.Log.Info("retention applied", "table", t.Name, "sites", len(sites), "rows", n, "before", cutoff)
	}
	return 1, nil
}
