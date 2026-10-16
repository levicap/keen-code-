// Package oauth is the OAuth 2.1 authorization server for the MCP server
// (MCP authorization spec, 2025-06-18): dynamic client registration
// (RFC 7591), authorization codes with mandatory PKCE (S256), short-lived
// access tokens, rotating refresh tokens with reuse detection, and
// revocation (RFC 7009). Clients are public; codes and tokens are stored only
// as peppered HMACs.
package oauth

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base32"
	"encoding/base64"
	"errors"
	"net/url"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/audit"
	"keen/internal/db"
)

const (
	ScopeRead  = "read"  // read analytics
	ScopeWrite = "write" // create and delete goals, funnels and segments

	AccessPrefix  = "keen_at_"
	RefreshPrefix = "keen_rt_"

	CodeTTL    = 5 * time.Minute
	AccessTTL  = time.Hour
	RefreshTTL = 30 * 24 * time.Hour

	maxRedirectURIs = 10
)

var Scopes = []string{ScopeRead, ScopeWrite}

var enc = base32.NewEncoding("abcdefghijklmnopqrstuvwxyz234567").WithPadding(base32.NoPadding)

// Error is an OAuth error response (RFC 6749 §5.2).
type Error struct {
	Code        string `json:"error"`
	Description string `json:"error_description,omitempty"`
}

func (e *Error) Error() string { return e.Code + ": " + e.Description }

func oerr(code, desc string) *Error { return &Error{Code: code, Description: desc} }

// Pepper derives the HMAC key for codes and tokens from the master key.
func Pepper(masterKey []byte) []byte {
	m := hmac.New(sha256.New, masterKey)
	m.Write([]byte("keen oauth token pepper v1"))
	return m.Sum(nil)
}

type Service struct {
	Pool   *pgxpool.Pool
	Pepper []byte
	Now    func() time.Time
}

func (s *Service) now() time.Time {
	if s.Now != nil {
		return s.Now()
	}
	return time.Now()
}

func (s *Service) hash(v string) []byte {
	m := hmac.New(sha256.New, s.Pepper)
	m.Write([]byte(v))
	return m.Sum(nil)
}

func random(prefix string) string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return prefix + enc.EncodeToString(b)
}

// --- Clients ---

type Client struct {
	ID           string    `json:"client_id"`
	Name         string    `json:"client_name"`
	RedirectURIs []string  `json:"redirect_uris"`
	CreatedAt    time.Time `json:"-"`
}

// ValidRedirectURI accepts https URLs and http loopback URLs (RFC 8252),
// without fragments.
func ValidRedirectURI(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Fragment != "" || u.Host == "" || len(raw) > 2000 {
		return false
	}
	switch u.Scheme {
	case "https":
		return true
	case "http":
		h := u.Hostname()
		return h == "localhost" || h == "127.0.0.1" || h == "::1"
	}
	return false
}

// Register stores a new public client (RFC 7591).
func (s *Service) Register(ctx context.Context, name string, redirectURIs []string) (Client, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		name = "MCP client"
	}
	if utf8.RuneCountInString(name) > 100 {
		return Client{}, oerr("invalid_client_metadata", "client_name is too long (100 characters at most).")
	}
	if len(redirectURIs) == 0 || len(redirectURIs) > maxRedirectURIs {
		return Client{}, oerr("invalid_redirect_uri", "Register 1 to 10 redirect_uris.")
	}
	for _, u := range redirectURIs {
		if !ValidRedirectURI(u) {
			return Client{}, oerr("invalid_redirect_uri", "Redirect URIs must be https, or http on localhost: "+u)
		}
	}
	c := Client{ID: random("keen_ci_")[:len("keen_ci_")+26], Name: name, RedirectURIs: redirectURIs}
	err := s.Pool.QueryRow(ctx, `INSERT INTO oauth_clients (id, name, redirect_uris) VALUES ($1, $2, $3) RETURNING created_at`,
		c.ID, c.Name, c.RedirectURIs).Scan(&c.CreatedAt)
	return c, err
}

var ErrUnknownClient = oerr("invalid_client", "Unknown client_id. Register the client first.")

func (s *Service) Client(ctx context.Context, id string) (Client, error) {
	var c Client
	err := s.Pool.QueryRow(ctx, `SELECT id, name, redirect_uris, created_at FROM oauth_clients WHERE id = $1`, id).
		Scan(&c.ID, &c.Name, &c.RedirectURIs, &c.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return c, ErrUnknownClient
	}
	return c, err
}

// --- Authorization ---

// Request is a validated authorization request.
type Request struct {
	Client        Client
	RedirectURI   string
	State         string
	CodeChallenge string
	Scopes        []string
	Resource      string
}

// ParseScopes reads a space-separated scope list; empty means read.
func ParseScopes(raw string) ([]string, error) {
	var out []string
	for _, s := range strings.Fields(raw) {
		if !slices.Contains(Scopes, s) {
			return nil, oerr("invalid_scope", "Unknown scope "+s+". Use read and/or write.")
		}
		if !slices.Contains(out, s) {
			out = append(out, s)
		}
	}
	if len(out) == 0 {
		out = []string{ScopeRead}
	}
	if !slices.Contains(out, ScopeRead) {
		out = append([]string{ScopeRead}, out...)
	}
	return out, nil
}

// RedirectError is an error the client should learn about through its
// redirect URI (the client and redirect URI are known to be valid).
type RedirectError struct{ Err *Error }

func (e RedirectError) Error() string { return e.Err.Error() }

// ValidateRequest checks an authorization request. Errors about the client
// or redirect URI are plain *Error (never redirect); others are RedirectError.
func (s *Service) ValidateRequest(ctx context.Context, v url.Values, resource string) (Request, error) {
	c, err := s.Client(ctx, v.Get("client_id"))
	if err != nil {
		return Request{}, err
	}
	redirect := v.Get("redirect_uri")
	if redirect == "" && len(c.RedirectURIs) == 1 {
		redirect = c.RedirectURIs[0]
	}
	if !slices.Contains(c.RedirectURIs, redirect) {
		return Request{}, oerr("invalid_request", "redirect_uri is not registered for this client.")
	}
	req := Request{Client: c, RedirectURI: redirect, State: v.Get("state")}
	if v.Get("response_type") != "code" {
		return req, RedirectError{Err: oerr("unsupported_response_type", "Only response_type=code is supported.")}
	}
	req.CodeChallenge = v.Get("code_challenge")
	if v.Get("code_challenge_method") != "S256" || len(req.CodeChallenge) < 43 || len(req.CodeChallenge) > 128 {
		return req, RedirectError{Err: oerr("invalid_request", "PKCE is required: send code_challenge with code_challenge_method=S256.")}
	}
	if req.Scopes, err = ParseScopes(v.Get("scope")); err != nil {
		return req, RedirectError{Err: err.(*Error)}
	}
	if r := v.Get("resource"); r != "" && r != resource {
		return req, RedirectError{Err: oerr("invalid_target", "This server only issues tokens for "+resource+".")}
	}
	req.Resource = resource
	return req, nil
}

// Approve records the member's grant and returns an authorization code.
func (s *Service) Approve(ctx context.Context, req Request, userID, orgID uuid.UUID, scopes []string) (string, error) {
	code := random("")
	grantID := uuid.Must(uuid.NewV7())
	err := db.InTx(ctx, s.Pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `INSERT INTO oauth_grants (id, client_id, user_id, organization_id, scopes, resource)
			VALUES ($1, $2, $3, $4, $5, $6)`, grantID, req.Client.ID, userID, orgID, scopes, req.Resource); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO oauth_codes (code_hash, grant_id, redirect_uri, code_challenge, expires_at)
			VALUES ($1, $2, $3, $4, $5)`, s.hash(code), grantID, req.RedirectURI, req.CodeChallenge, s.now().Add(CodeTTL)); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: orgID, ActorID: userID, Action: "oauth.grant",
			TargetType: "oauth_grant", TargetID: grantID.String(),
			Metadata: map[string]any{"client_id": req.Client.ID, "client_name": req.Client.Name, "scopes": scopes}})
	})
	return code, err
}

// --- Tokens ---

type Tokens struct {
	AccessToken  string `json:"access_token"`
	TokenType    string `json:"token_type"`
	ExpiresIn    int    `json:"expires_in"`
	RefreshToken string `json:"refresh_token"`
	Scope        string `json:"scope"`
}

var errBadGrant = oerr("invalid_grant", "The code or refresh token is invalid, expired or already used.")

// pkceOK checks an S256 code verifier against its challenge.
func pkceOK(verifier, challenge string) bool {
	if len(verifier) < 43 || len(verifier) > 128 {
		return false
	}
	sum := sha256.Sum256([]byte(verifier))
	return subtle.ConstantTimeCompare([]byte(base64.RawURLEncoding.EncodeToString(sum[:])), []byte(challenge)) == 1
}

// Exchange trades an authorization code for tokens. A reused code revokes
// the grant: the code may have been stolen.
func (s *Service) Exchange(ctx context.Context, clientID, code, redirectURI, verifier, resource string) (Tokens, error) {
	var out Tokens
	err := db.InTx(ctx, s.Pool, func(tx pgx.Tx) error {
		var grantID uuid.UUID
		var gotClient, gotRedirect, challenge, gotResource string
		var expires time.Time
		var used, revoked *time.Time
		var scopes []string
		err := tx.QueryRow(ctx, `SELECT c.grant_id, g.client_id, c.redirect_uri, c.code_challenge, c.expires_at, c.used_at,
				g.revoked_at, g.scopes, g.resource
			FROM oauth_codes c JOIN oauth_grants g ON g.id = c.grant_id WHERE c.code_hash = $1 FOR UPDATE OF c`,
			s.hash(code)).Scan(&grantID, &gotClient, &gotRedirect, &challenge, &expires, &used, &revoked, &scopes, &gotResource)
		if errors.Is(err, pgx.ErrNoRows) {
			return errBadGrant
		}
		if err != nil {
			return err
		}
		if used != nil {
			return reusedError{grantID}
		}
		if revoked != nil || s.now().After(expires) || gotClient != clientID || (redirectURI != "" && redirectURI != gotRedirect) ||
			!pkceOK(verifier, challenge) || (resource != "" && resource != gotResource) {
			return errBadGrant
		}
		if _, err := tx.Exec(ctx, `UPDATE oauth_codes SET used_at = now() WHERE code_hash = $1`, s.hash(code)); err != nil {
			return err
		}
		out, err = s.issue(ctx, tx, grantID, scopes)
		return err
	})
	return out, s.onReuse(ctx, err)
}

// reusedError reports a code or refresh token presented a second time: it
// may have been stolen, so its grant is revoked (outside the rolled-back
// transaction that found it).
type reusedError struct{ grant uuid.UUID }

func (reusedError) Error() string { return "reused" }

func (s *Service) onReuse(ctx context.Context, err error) error {
	var re reusedError
	if !errors.As(err, &re) {
		return err
	}
	if _, err := s.Pool.Exec(ctx, `UPDATE oauth_grants SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`, re.grant); err != nil {
		return err
	}
	return errBadGrant
}

// Refresh rotates a refresh token. Presenting a refresh token that was
// already rotated revokes the whole grant (reuse detection).
func (s *Service) Refresh(ctx context.Context, clientID, refresh string) (Tokens, error) {
	var out Tokens
	err := db.InTx(ctx, s.Pool, func(tx pgx.Tx) error {
		var grantID uuid.UUID
		var gotClient string
		var expires time.Time
		var tokenRevoked, grantRevoked *time.Time
		var scopes []string
		err := tx.QueryRow(ctx, `SELECT t.grant_id, g.client_id, t.expires_at, t.revoked_at, g.revoked_at, g.scopes
			FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id
			WHERE t.token_hash = $1 AND t.kind = 'refresh' FOR UPDATE OF t`, s.hash(refresh)).
			Scan(&grantID, &gotClient, &expires, &tokenRevoked, &grantRevoked, &scopes)
		if errors.Is(err, pgx.ErrNoRows) {
			return errBadGrant
		}
		if err != nil {
			return err
		}
		if gotClient != clientID {
			return errBadGrant
		}
		if tokenRevoked != nil {
			return reusedError{grantID}
		}
		if grantRevoked != nil || s.now().After(expires) {
			return errBadGrant
		}
		if _, err := tx.Exec(ctx, `UPDATE oauth_tokens SET revoked_at = now() WHERE token_hash = $1`, s.hash(refresh)); err != nil {
			return err
		}
		out, err = s.issue(ctx, tx, grantID, scopes)
		return err
	})
	return out, s.onReuse(ctx, err)
}

func (s *Service) issue(ctx context.Context, tx pgx.Tx, grantID uuid.UUID, scopes []string) (Tokens, error) {
	t := Tokens{AccessToken: random(AccessPrefix), RefreshToken: random(RefreshPrefix), TokenType: "Bearer",
		ExpiresIn: int(AccessTTL.Seconds()), Scope: strings.Join(scopes, " ")}
	now := s.now()
	if _, err := tx.Exec(ctx, `INSERT INTO oauth_tokens (token_hash, grant_id, kind, expires_at) VALUES
		($1, $3, 'access', $4), ($2, $3, 'refresh', $5)`,
		s.hash(t.AccessToken), s.hash(t.RefreshToken), grantID, now.Add(AccessTTL), now.Add(RefreshTTL)); err != nil {
		return t, err
	}
	// Housekeeping: forget long-expired codes and tokens.
	if _, err := tx.Exec(ctx, `DELETE FROM oauth_tokens WHERE grant_id = $1 AND expires_at < $2`, grantID, now.Add(-24*time.Hour)); err != nil {
		return t, err
	}
	_, err := tx.Exec(ctx, `DELETE FROM oauth_codes WHERE expires_at < $1`, now.Add(-24*time.Hour))
	return t, err
}

// Caller is who an access token acts for.
type Caller struct {
	GrantID    uuid.UUID
	UserID     uuid.UUID
	OrgID      uuid.UUID
	Scopes     []string
	ClientID   string
	ClientName string
	Resource   string
}

func (c Caller) Can(scope string) bool { return slices.Contains(c.Scopes, scope) }

var ErrInvalidToken = errors.New("invalid access token")

// Resolve returns the grant behind a live access token. The member must
// still belong to the workspace.
func (s *Service) Resolve(ctx context.Context, token string) (Caller, error) {
	if !strings.HasPrefix(token, AccessPrefix) || len(token) != len(AccessPrefix)+52 {
		return Caller{}, ErrInvalidToken
	}
	var c Caller
	err := s.Pool.QueryRow(ctx, `
		SELECT g.id, g.user_id, g.organization_id, g.scopes, g.client_id, cl.name, g.resource
		FROM oauth_tokens t
		JOIN oauth_grants g ON g.id = t.grant_id AND g.revoked_at IS NULL
		JOIN oauth_clients cl ON cl.id = g.client_id
		JOIN memberships m ON m.user_id = g.user_id AND m.organization_id = g.organization_id
		WHERE t.token_hash = $1 AND t.kind = 'access' AND t.revoked_at IS NULL AND t.expires_at > $2`,
		s.hash(token), s.now()).Scan(&c.GrantID, &c.UserID, &c.OrgID, &c.Scopes, &c.ClientID, &c.ClientName, &c.Resource)
	if errors.Is(err, pgx.ErrNoRows) {
		return Caller{}, ErrInvalidToken
	}
	if err != nil {
		return Caller{}, err
	}
	// last_used_at is advisory; at most one write a minute per grant.
	_, _ = s.Pool.Exec(ctx, `UPDATE oauth_grants SET last_used_at = now()
		WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')`, c.GrantID)
	return c, nil
}

// Revoke revokes a token (RFC 7009) and, for a refresh token, its grant.
// Unknown tokens are not an error.
func (s *Service) Revoke(ctx context.Context, token string) error {
	var grantID uuid.UUID
	var kind string
	err := s.Pool.QueryRow(ctx, `UPDATE oauth_tokens SET revoked_at = coalesce(revoked_at, now())
		WHERE token_hash = $1 RETURNING grant_id, kind`, s.hash(token)).Scan(&grantID, &kind)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil || kind != "refresh" {
		return err
	}
	_, err = s.Pool.Exec(ctx, `UPDATE oauth_grants SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`, grantID)
	return err
}

// --- Connected apps (dashboard) ---

type Grant struct {
	ID         uuid.UUID  `json:"id"`
	ClientName string     `json:"client_name"`
	OrgID      uuid.UUID  `json:"organization_id"`
	OrgName    string     `json:"organization_name"`
	Scopes     []string   `json:"scopes"`
	CreatedAt  time.Time  `json:"created_at"`
	LastUsedAt *time.Time `json:"last_used_at"`
}

// Grants lists a user's active grants.
func (s *Service) Grants(ctx context.Context, userID uuid.UUID) ([]Grant, error) {
	rows, err := s.Pool.Query(ctx, `
		SELECT g.id, cl.name, g.organization_id, o.name, g.scopes, g.created_at, g.last_used_at
		FROM oauth_grants g
		JOIN oauth_clients cl ON cl.id = g.client_id
		JOIN organizations o ON o.id = g.organization_id
		WHERE g.user_id = $1 AND g.revoked_at IS NULL
		  AND EXISTS (SELECT 1 FROM oauth_tokens t WHERE t.grant_id = g.id AND t.kind = 'refresh' AND t.revoked_at IS NULL AND t.expires_at > now())
		ORDER BY g.created_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Grant])
}

// RevokeGrant revokes one of the user's grants.
func (s *Service) RevokeGrant(ctx context.Context, userID, grantID uuid.UUID) error {
	return db.InTx(ctx, s.Pool, func(tx pgx.Tx) error {
		var orgID uuid.UUID
		err := tx.QueryRow(ctx, `UPDATE oauth_grants SET revoked_at = now()
			WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL RETURNING organization_id`, grantID, userID).Scan(&orgID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: orgID, ActorID: userID, Action: "oauth.revoke",
			TargetType: "oauth_grant", TargetID: grantID.String()})
	})
}

var ErrNotFound = errors.New("not found")
