package orgs

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"net/http"
	"net/url"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"keen/internal/audit"
	"keen/internal/auth"
	"keen/internal/db"
	"keen/internal/httpx"
	"keen/internal/mail"
	"keen/internal/tenant"
)

const invitationTTL = 7 * 24 * time.Hour

type Invitation struct {
	ID        uuid.UUID   `json:"id"`
	Email     string      `json:"email"`
	Role      tenant.Role `json:"role"`
	ExpiresAt time.Time   `json:"expires_at"`
	CreatedAt time.Time   `json:"created_at"`
}

func hashInviteToken(t string) []byte {
	s := sha256.Sum256([]byte(t))
	return s[:]
}

// Invite emails an invitation link. Only admins and owners may invite
// (enforced by the route); owners are made by promotion, not invitation.
func (s *Service) Invite(ctx context.Context, sc tenant.Scope, email string, role tenant.Role) (Invitation, error) {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	token := base64.RawURLEncoding.EncodeToString(b)
	inv := Invitation{ID: uuid.Must(uuid.NewV7()), Email: email, Role: role, ExpiresAt: time.Now().Add(invitationTTL)}
	var orgName string
	err := db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		var already bool
		if err := tx.QueryRow(ctx, `
			SELECT EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
			               WHERE m.organization_id = $1 AND u.email = $2)`, sc.OrgID, email).Scan(&already); err != nil {
			return err
		}
		if already {
			return httpx.NewError(http.StatusConflict, "already_member", "This person is already a member.")
		}
		if err := tx.QueryRow(ctx, `SELECT name FROM organizations WHERE id = $1`, sc.OrgID).Scan(&orgName); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `
			INSERT INTO invitations (id, organization_id, email, role, token_hash, invited_by, expires_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING created_at`,
			inv.ID, sc.OrgID, email, role, hashInviteToken(token), sc.UserID, inv.ExpiresAt).Scan(&inv.CreatedAt); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "invitation.create",
			TargetType: "invitation", TargetID: inv.ID.String(), Metadata: map[string]any{"role": role}})
	})
	if err != nil {
		return Invitation{}, err
	}
	roleLabel := func(r tenant.Role) string {
		switch r {
		case tenant.Owner:
			return "an owner"
		case tenant.Admin:
			return "an admin"
		}
		return "a viewer"
	}
	s.auth.SendMail(mail.Compose(s.app, mail.Email{
		To:        email,
		Subject:   "You've been invited to " + orgName + " on Keen Analytics",
		Preheader: "Join " + orgName + " to see its websites' analytics.",
		Heading:   "Join " + orgName,
		Intro: []string{
			"You've been invited to join " + orgName + " on Keen Analytics as " + roleLabel(role) + ".",
			"Keen Analytics shows which traffic brings revenue, without tracking people.",
		},
		ButtonLabel: "Accept the invitation",
		ButtonURL:   s.app + "/invite?token=" + url.QueryEscape(token),
		Note:        "This invitation expires in 7 days. If you weren't expecting it, you can ignore this email.",
		Footer:      "You received this email because a member of " + orgName + " invited this address.",
	}))
	return inv, nil
}

func (s *Service) Invitations(ctx context.Context, sc tenant.Scope) ([]Invitation, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, email, role, expires_at, created_at FROM invitations
		WHERE organization_id = $1 AND accepted_at IS NULL AND expires_at > now()
		ORDER BY created_at DESC`, sc.OrgID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Invitation, error) {
		var i Invitation
		return i, r.Scan(&i.ID, &i.Email, &i.Role, &i.ExpiresAt, &i.CreatedAt)
	})
}

func (s *Service) RevokeInvitation(ctx context.Context, sc tenant.Scope, id uuid.UUID) error {
	return db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM invitations WHERE id = $1 AND organization_id = $2 AND accepted_at IS NULL`, id, sc.OrgID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return httpx.ErrNotFound
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "invitation.revoke",
			TargetType: "invitation", TargetID: id.String()})
	})
}

// InvitationPreview is shown on the accept page. The token holder has proven
// control of the invited address, so revealing whether it has an account is safe.
type InvitationPreview struct {
	OrgName       string      `json:"org_name"`
	Email         string      `json:"email"`
	Role          tenant.Role `json:"role"`
	AccountExists bool        `json:"account_exists"`
}

var errInvalidInvitation = httpx.NewError(http.StatusBadRequest, "invalid_invitation", "This invitation is invalid, expired or already used.")

func (s *Service) PreviewInvitation(ctx context.Context, token string) (InvitationPreview, error) {
	var p InvitationPreview
	err := s.pool.QueryRow(ctx, `
		SELECT o.name, i.email, i.role, EXISTS (SELECT 1 FROM users u WHERE u.email = i.email)
		FROM invitations i JOIN organizations o ON o.id = i.organization_id
		WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.expires_at > now() AND o.deleted_at IS NULL`, hashInviteToken(token)).
		Scan(&p.OrgName, &p.Email, &p.Role, &p.AccountExists)
	if errors.Is(err, pgx.ErrNoRows) {
		return p, errInvalidInvitation
	}
	return p, err
}

// AcceptInvitation adds the invited person to the organization.
//   - Signed in: the session's email must match the invitation.
//   - Not signed in and no account: creates the account with `password`.
//   - Not signed in but the account exists: the caller must sign in first.
//
// It returns a new session token when an account was created.
func (s *Service) AcceptInvitation(ctx context.Context, sess *auth.Session, token, name, password string) (uuid.UUID, string, *auth.Session, error) {
	var orgID uuid.UUID
	var newUser *auth.User
	err := db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		var invID uuid.UUID
		var email string
		var role tenant.Role
		err := tx.QueryRow(ctx, `
			UPDATE invitations SET accepted_at = now()
			WHERE token_hash = $1 AND accepted_at IS NULL AND expires_at > now()
			  AND organization_id IN (SELECT id FROM organizations WHERE deleted_at IS NULL)
			RETURNING id, organization_id, email, role`, hashInviteToken(token)).Scan(&invID, &orgID, &email, &role)
		if errors.Is(err, pgx.ErrNoRows) {
			return errInvalidInvitation
		}
		if err != nil {
			return err
		}
		var userID uuid.UUID
		switch {
		case sess != nil:
			if sess.User.Email != email {
				return httpx.NewError(http.StatusForbidden, "wrong_account",
					"This invitation was sent to a different email address. Sign in with that address to accept it.")
			}
			userID = sess.User.ID
		default:
			var exists bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE email = $1)`, email).Scan(&exists); err != nil {
				return err
			}
			if exists {
				return httpx.NewError(http.StatusConflict, "sign_in_required", "Sign in to accept this invitation.")
			}
			if msg := auth.ValidatePassword(password, email); msg != "" {
				return httpx.Invalid(map[string]string{"password": msg})
			}
			u, err := s.auth.CreateUserNoHook(ctx, tx, email, name, password)
			if err != nil {
				return err
			}
			newUser, userID = &u, u.ID
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO memberships (organization_id, user_id, role) VALUES ($1, $2, $3)
			ON CONFLICT (organization_id, user_id) DO NOTHING`, orgID, userID, role); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: orgID, ActorID: userID, Action: "invitation.accept",
			TargetType: "invitation", TargetID: invID.String(), Metadata: map[string]any{"role": role}})
	})
	if err != nil {
		return uuid.Nil, "", nil, err
	}
	if newUser == nil {
		return orgID, "", nil, nil
	}
	tok, newSess, err := s.auth.CreateSession(ctx, *newUser)
	return orgID, tok, newSess, err
}
