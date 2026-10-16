// Package segments stores saved segments: named sets of dashboard filters
// that a site's members can apply again and share.
package segments

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/analytics"
	"keen/internal/audit"
	"keen/internal/db"
	"keen/internal/httpx"
	"keen/internal/tenant"
)

const maxSegments = 50

type Segment struct {
	ID        uuid.UUID         `json:"id"`
	Name      string            `json:"name"`
	Filters   analytics.Filters `json:"filters"`
	CreatedAt time.Time         `json:"created_at"`
	UpdatedAt time.Time         `json:"updated_at"`
}

type Service struct{ pool *pgxpool.Pool }

func NewService(pool *pgxpool.Pool) *Service { return &Service{pool: pool} }

// validate cleans the name and filters, returning field problems.
func validate(s *Segment) error {
	fields := map[string]string{}
	s.Name = strings.TrimSpace(s.Name)
	if s.Name == "" || utf8.RuneCountInString(s.Name) > 60 {
		fields["name"] = "Use 1 to 60 characters."
	}
	fs, err := s.Filters.Validate()
	switch {
	case err != nil:
		fields["filters"] = err.Error()
	case len(fs) == 0:
		fields["filters"] = "A segment needs at least one filter."
	}
	s.Filters = fs
	if len(fields) > 0 {
		return httpx.Invalid(fields)
	}
	return nil
}

func (s *Service) List(ctx context.Context, sc tenant.Scope) ([]Segment, error) {
	rows, err := s.pool.Query(ctx, `SELECT id, name, filters, created_at, updated_at FROM segments
		WHERE site_id = $1 AND organization_id = $2 ORDER BY name, created_at`, sc.SiteID, sc.OrgID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, scan)
}

func (s *Service) Get(ctx context.Context, sc tenant.Scope, id uuid.UUID) (Segment, error) {
	rows, err := s.pool.Query(ctx, `SELECT id, name, filters, created_at, updated_at FROM segments
		WHERE id = $1 AND site_id = $2 AND organization_id = $3`, id, sc.SiteID, sc.OrgID)
	if err != nil {
		return Segment{}, err
	}
	seg, err := pgx.CollectExactlyOneRow(rows, scan)
	if errors.Is(err, pgx.ErrNoRows) {
		return seg, httpx.ErrNotFound
	}
	return seg, err
}

func scan(r pgx.CollectableRow) (Segment, error) {
	var seg Segment
	var filters []byte
	if err := r.Scan(&seg.ID, &seg.Name, &filters, &seg.CreatedAt, &seg.UpdatedAt); err != nil {
		return seg, err
	}
	return seg, json.Unmarshal(filters, &seg.Filters)
}

func (s *Service) Create(ctx context.Context, sc tenant.Scope, seg Segment) (Segment, error) {
	if err := validate(&seg); err != nil {
		return Segment{}, err
	}
	filters, err := json.Marshal(seg.Filters)
	if err != nil {
		return Segment{}, err
	}
	seg.ID = uuid.Must(uuid.NewV7())
	err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM segments WHERE site_id = $1`, sc.SiteID).Scan(&n); err != nil {
			return err
		}
		if n >= maxSegments {
			return httpx.Invalid(map[string]string{"name": fmt.Sprintf("A site can have at most %d segments.", maxSegments)})
		}
		if err := tx.QueryRow(ctx, `INSERT INTO segments (id, site_id, organization_id, name, filters, created_by)
			VALUES ($1, $2, $3, $4, $5, $6) RETURNING created_at, updated_at`,
			seg.ID, sc.SiteID, sc.OrgID, seg.Name, filters, nullUser(sc.UserID)).Scan(&seg.CreatedAt, &seg.UpdatedAt); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "segment.create",
			TargetType: "segment", TargetID: seg.ID.String(), Metadata: map[string]any{"name": seg.Name}})
	})
	return seg, err
}

func (s *Service) Update(ctx context.Context, sc tenant.Scope, seg Segment) (Segment, error) {
	if err := validate(&seg); err != nil {
		return Segment{}, err
	}
	filters, err := json.Marshal(seg.Filters)
	if err != nil {
		return Segment{}, err
	}
	err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `UPDATE segments SET name = $1, filters = $2, updated_at = now()
			WHERE id = $3 AND site_id = $4 AND organization_id = $5 RETURNING created_at, updated_at`,
			seg.Name, filters, seg.ID, sc.SiteID, sc.OrgID).Scan(&seg.CreatedAt, &seg.UpdatedAt)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpx.ErrNotFound
		}
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "segment.update",
			TargetType: "segment", TargetID: seg.ID.String(), Metadata: map[string]any{"name": seg.Name}})
	})
	return seg, err
}

func (s *Service) Delete(ctx context.Context, sc tenant.Scope, id uuid.UUID) error {
	return db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM segments WHERE id = $1 AND site_id = $2 AND organization_id = $3`,
			id, sc.SiteID, sc.OrgID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return httpx.ErrNotFound
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "segment.delete",
			TargetType: "segment", TargetID: id.String()})
	})
}

func nullUser(id uuid.UUID) *uuid.UUID {
	if id == uuid.Nil {
		return nil
	}
	return &id
}
