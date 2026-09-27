package insights

import (
	"context"
	"encoding/json"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"keen/internal/tenant"
)

// Stored is an insight as shown in the dashboard.
type Stored struct {
	ID          uuid.UUID       `json:"id"`
	Kind        string          `json:"kind"`
	Severity    string          `json:"severity"`
	Title       string          `json:"title"`
	Body        string          `json:"body"`
	Evidence    json.RawMessage `json:"evidence"`
	PeriodStart time.Time       `json:"period_start"`
	PeriodEnd   time.Time       `json:"period_end"`
	CreatedAt   time.Time       `json:"created_at"`
}

// List returns a site's most recent insights.
func (g *Generator) List(ctx context.Context, sc tenant.Scope, limit int) ([]Stored, error) {
	rows, err := g.Pool.Query(ctx, `
		SELECT id, kind, severity, title, body, evidence, period_start, period_end, created_at FROM insights
		WHERE site_id = $1 AND organization_id = $2
		ORDER BY period_end DESC, CASE severity WHEN 'warning' THEN 0 WHEN 'positive' THEN 1 ELSE 2 END, created_at DESC
		LIMIT $3`, sc.SiteID, sc.OrgID, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Stored])
}
