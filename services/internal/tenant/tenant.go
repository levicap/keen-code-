// Package tenant resolves and enforces tenant boundaries.
//
// Every backend request that touches customer data must go through
// Resolver.Org or Resolver.Site, which check, in order:
//
//	authenticated user → organization membership → site ownership
//
// The resulting Scope is the only way handlers learn which organization and
// site they may act on. IDs from the URL are never used without resolution,
// and a resource the user cannot access is reported as not found so its
// existence is not revealed.
package tenant

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/httpx"
)

type Role string

const (
	Viewer Role = "viewer"
	Admin  Role = "admin"
	Owner  Role = "owner"
)

var rank = map[Role]int{Viewer: 1, Admin: 2, Owner: 3}

func (r Role) Valid() bool { return rank[r] > 0 }

// AtLeast reports whether r grants at least the permissions of min.
func (r Role) AtLeast(min Role) bool { return rank[r] >= rank[min] && rank[r] > 0 }

// Scope identifies what an authenticated request may act on. SiteID is
// uuid.Nil for organization-level scopes.
type Scope struct {
	UserID uuid.UUID
	OrgID  uuid.UUID
	SiteID uuid.UUID
	Role   Role
}

type Resolver struct{ pool *pgxpool.Pool }

func NewResolver(pool *pgxpool.Pool) *Resolver { return &Resolver{pool: pool} }

// Org resolves the caller's membership in orgID.
func (r *Resolver) Org(ctx context.Context, userID, orgID uuid.UUID, min Role) (Scope, error) {
	var role Role
	err := r.pool.QueryRow(ctx, `
		SELECT m.role FROM memberships m JOIN organizations o ON o.id = m.organization_id AND o.deleted_at IS NULL
		WHERE m.organization_id = $1 AND m.user_id = $2`, orgID, userID).Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) {
		return Scope{}, httpx.ErrNotFound
	}
	if err != nil {
		return Scope{}, err
	}
	if !role.AtLeast(min) {
		return Scope{}, httpx.ErrForbidden
	}
	return Scope{UserID: userID, OrgID: orgID, Role: role}, nil
}

// Site resolves siteID to its organization and the caller's membership there
// in a single query, so a site in another organization is indistinguishable
// from a missing one.
func (r *Resolver) Site(ctx context.Context, userID, siteID uuid.UUID, min Role) (Scope, error) {
	var orgID uuid.UUID
	var role Role
	err := r.pool.QueryRow(ctx, `
		SELECT s.organization_id, m.role
		FROM sites s
		JOIN memberships m ON m.organization_id = s.organization_id AND m.user_id = $2
		JOIN organizations o ON o.id = s.organization_id AND o.deleted_at IS NULL
		WHERE s.id = $1 AND s.deleted_at IS NULL`, siteID, userID).Scan(&orgID, &role)
	if errors.Is(err, pgx.ErrNoRows) {
		return Scope{}, httpx.ErrNotFound
	}
	if err != nil {
		return Scope{}, err
	}
	if !role.AtLeast(min) {
		return Scope{}, httpx.ErrForbidden
	}
	return Scope{UserID: userID, OrgID: orgID, SiteID: siteID, Role: role}, nil
}
