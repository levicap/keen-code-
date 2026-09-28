// Package orgs manages organizations, memberships and invitations. All
// functions that act on an existing organization take a tenant.Scope that has
// already been resolved for the caller.
package orgs

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/audit"
	"keen/internal/auth"
	"keen/internal/db"
	"keen/internal/httpx"
	"keen/internal/tenant"
)

type Org struct {
	ID        uuid.UUID   `json:"id"`
	Name      string      `json:"name"`
	Role      tenant.Role `json:"role"`
	CreatedAt time.Time   `json:"created_at"`
}

type Member struct {
	UserID   uuid.UUID   `json:"user_id"`
	Email    string      `json:"email"`
	Name     string      `json:"name"`
	Role     tenant.Role `json:"role"`
	JoinedAt time.Time   `json:"joined_at"`
}

type Service struct {
	pool *pgxpool.Pool
	auth *auth.Service
	app  string // dashboard origin, for invitation links
}

func NewService(pool *pgxpool.Pool, authSvc *auth.Service, appOrigin string) *Service {
	return &Service{pool: pool, auth: authSvc, app: appOrigin}
}

func ValidateName(name string) (string, string) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", "Enter a name."
	}
	if utf8.RuneCountInString(name) > 80 {
		return "", "Use at most 80 characters."
	}
	return name, ""
}

// CreatePersonal creates a new user's first organization. It is registered as
// the auth user-created hook.
func CreatePersonal(ctx context.Context, tx pgx.Tx, u auth.User) error {
	name := "My workspace"
	if c := u.Company; c != "" && utf8.RuneCountInString(c) <= 80 {
		name = c
	} else if u.Name != "" {
		name = u.Name + "'s workspace"
		if utf8.RuneCountInString(name) > 80 {
			name = "My workspace"
		}
	}
	_, err := create(ctx, tx, u.ID, name)
	return err
}

func create(ctx context.Context, q db.Querier, ownerID uuid.UUID, name string) (Org, error) {
	o := Org{ID: uuid.Must(uuid.NewV7()), Name: name, Role: tenant.Owner}
	if err := q.QueryRow(ctx, `INSERT INTO organizations (id, name) VALUES ($1, $2) RETURNING created_at`, o.ID, name).
		Scan(&o.CreatedAt); err != nil {
		return Org{}, err
	}
	if _, err := q.Exec(ctx, `INSERT INTO memberships (organization_id, user_id, role) VALUES ($1, $2, 'owner')`, o.ID, ownerID); err != nil {
		return Org{}, err
	}
	return o, audit.Record(ctx, q, audit.Entry{OrgID: o.ID, ActorID: ownerID, Action: "org.create", TargetType: "org", TargetID: o.ID.String()})
}

func (s *Service) Create(ctx context.Context, userID uuid.UUID, name string) (Org, error) {
	var o Org
	err := db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		var err error
		o, err = create(ctx, tx, userID, name)
		return err
	})
	return o, err
}

// ListForUser returns the organizations the user belongs to. It is scoped by
// the authenticated user's ID, not by a tenant scope.
func (s *Service) ListForUser(ctx context.Context, userID uuid.UUID) ([]Org, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT o.id, o.name, m.role, o.created_at
		FROM organizations o JOIN memberships m ON m.organization_id = o.id
		WHERE m.user_id = $1 AND o.deleted_at IS NULL ORDER BY o.created_at`, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Org, error) {
		var o Org
		return o, r.Scan(&o.ID, &o.Name, &o.Role, &o.CreatedAt)
	})
}

func (s *Service) Get(ctx context.Context, sc tenant.Scope) (Org, error) {
	o := Org{ID: sc.OrgID, Role: sc.Role}
	err := s.pool.QueryRow(ctx, `SELECT name, created_at FROM organizations WHERE id = $1`, sc.OrgID).Scan(&o.Name, &o.CreatedAt)
	return o, err
}

func (s *Service) Rename(ctx context.Context, sc tenant.Scope, name string) (Org, error) {
	err := db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `UPDATE organizations SET name = $2, updated_at = now() WHERE id = $1`, sc.OrgID, name); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "org.rename", TargetType: "org", TargetID: sc.OrgID.String()})
	})
	if err != nil {
		return Org{}, err
	}
	return s.Get(ctx, sc)
}

func (s *Service) Members(ctx context.Context, sc tenant.Scope) ([]Member, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT u.id, u.email, u.name, m.role, m.created_at
		FROM memberships m JOIN users u ON u.id = m.user_id
		WHERE m.organization_id = $1 ORDER BY m.created_at`, sc.OrgID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Member, error) {
		var m Member
		return m, r.Scan(&m.UserID, &m.Email, &m.Name, &m.Role, &m.JoinedAt)
	})
}

var errLastOwner = httpx.NewError(http.StatusConflict, "last_owner", "An organization must keep at least one owner.")

// UpdateRole changes a member's role. Only owners may call it (enforced by the
// route); the last owner cannot be demoted.
func (s *Service) UpdateRole(ctx context.Context, sc tenant.Scope, userID uuid.UUID, role tenant.Role) error {
	return db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		current, err := lockMember(ctx, tx, sc.OrgID, userID)
		if err != nil {
			return err
		}
		if current == tenant.Owner && role != tenant.Owner {
			if err := ensureAnotherOwner(ctx, tx, sc.OrgID, userID); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE memberships SET role = $3 WHERE organization_id = $1 AND user_id = $2`, sc.OrgID, userID, role); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "member.role_change",
			TargetType: "user", TargetID: userID.String(), Metadata: map[string]any{"from": current, "to": role}})
	})
}

// RemoveMember removes a member. Admins may remove viewers and admins; only
// owners may remove owners. Anyone may remove themselves.
func (s *Service) RemoveMember(ctx context.Context, sc tenant.Scope, userID uuid.UUID) error {
	return db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		current, err := lockMember(ctx, tx, sc.OrgID, userID)
		if err != nil {
			return err
		}
		if userID != sc.UserID && !sc.Role.AtLeast(tenant.Admin) {
			return httpx.ErrForbidden
		}
		if current == tenant.Owner {
			if userID != sc.UserID && sc.Role != tenant.Owner {
				return httpx.ErrForbidden
			}
			if err := ensureAnotherOwner(ctx, tx, sc.OrgID, userID); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `DELETE FROM memberships WHERE organization_id = $1 AND user_id = $2`, sc.OrgID, userID); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "member.remove",
			TargetType: "user", TargetID: userID.String()})
	})
}

func lockMember(ctx context.Context, tx pgx.Tx, orgID, userID uuid.UUID) (tenant.Role, error) {
	// Lock all memberships of the org so concurrent owner changes serialize.
	if _, err := tx.Exec(ctx, `SELECT 1 FROM memberships WHERE organization_id = $1 FOR UPDATE`, orgID); err != nil {
		return "", err
	}
	var role tenant.Role
	err := tx.QueryRow(ctx, `SELECT role FROM memberships WHERE organization_id = $1 AND user_id = $2`, orgID, userID).Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", httpx.ErrNotFound
	}
	return role, err
}

func ensureAnotherOwner(ctx context.Context, tx pgx.Tx, orgID, exceptUser uuid.UUID) error {
	var n int
	if err := tx.QueryRow(ctx, `
		SELECT count(*) FROM memberships WHERE organization_id = $1 AND role = 'owner' AND user_id <> $2`,
		orgID, exceptUser).Scan(&n); err != nil {
		return err
	}
	if n == 0 {
		return errLastOwner
	}
	return nil
}
