// Package audit records security-relevant actions (sign-ins, membership and
// site changes, key management, exports, deletions). Entries never contain IP
// addresses, request bodies or secrets.
package audit

import (
	"context"
	"encoding/json"
	"math"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"keen/internal/db"
)

type Entry struct {
	OrgID      uuid.UUID // uuid.Nil for account-level events
	ActorID    uuid.UUID // uuid.Nil for system actions
	Action     string    // e.g. "site.create"
	TargetType string
	TargetID   string
	Metadata   map[string]any
}

// Record writes an entry. Pass the transaction performing the change so the
// audit row commits atomically with it.
func Record(ctx context.Context, q db.Querier, e Entry) error {
	meta := []byte("{}")
	if len(e.Metadata) > 0 {
		var err error
		if meta, err = json.Marshal(e.Metadata); err != nil {
			return err
		}
	}
	_, err := q.Exec(ctx, `
		INSERT INTO audit_log (organization_id, actor_user_id, action, target_type, target_id, metadata)
		VALUES ($1, $2, $3, $4, $5, $6)`,
		nullUUID(e.OrgID), nullUUID(e.ActorID), e.Action, e.TargetType, e.TargetID, meta)
	return err
}

func nullUUID(id uuid.UUID) *uuid.UUID {
	if id == uuid.Nil {
		return nil
	}
	return &id
}

// Row is an audit entry as shown to organization admins.
type Row struct {
	ID         int64          `json:"id"`
	Action     string         `json:"action"`
	ActorEmail *string        `json:"actor_email"` // nil for system actions or deleted accounts
	TargetType string         `json:"target_type"`
	TargetID   string         `json:"target_id"`
	Metadata   map[string]any `json:"metadata"`
	CreatedAt  time.Time      `json:"created_at"`
}

// List returns an organization's entries, newest first, before the given id
// (0 for the latest).
func List(ctx context.Context, q db.Querier, orgID uuid.UUID, before int64, limit int) ([]Row, error) {
	if before <= 0 {
		before = math.MaxInt64
	}
	rows, err := q.Query(ctx, `
		SELECT a.id, a.action, u.email, a.target_type, a.target_id, a.metadata, a.created_at
		FROM audit_log a LEFT JOIN users u ON u.id = a.actor_user_id
		WHERE a.organization_id = $1 AND a.id < $2
		ORDER BY a.id DESC LIMIT $3`, orgID, before, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Row])
}
