package auth

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"keen/internal/audit"
	"keen/internal/db"
)

// Sign in with Google (OpenID Connect, authorization code flow with PKCE).
// Only the Google account ID, the verified email and the display name are
// used; nothing else from the Google profile is requested or stored.

// Google holds the OAuth client settings. The endpoint URLs default to
// Google's and are overridden in tests.
type Google struct {
	ClientID     string
	ClientSecret string
	RedirectURL  string // https://api.example.com/api/v1/auth/google/callback

	AuthURL     string
	TokenURL    string
	UserInfoURL string
	HTTP        *http.Client
}

func (g *Google) Enabled() bool { return g != nil && g.ClientID != "" && g.ClientSecret != "" }

func (g *Google) endpoints() (auth, token, userinfo string) {
	auth, token, userinfo = g.AuthURL, g.TokenURL, g.UserInfoURL
	if auth == "" {
		auth = "https://accounts.google.com/o/oauth2/v2/auth"
	}
	if token == "" {
		token = "https://oauth2.googleapis.com/token"
	}
	if userinfo == "" {
		userinfo = "https://openidconnect.googleapis.com/v1/userinfo"
	}
	return
}

// AuthCodeURL is where the browser goes to choose a Google account. state and
// verifier are random values the caller keeps (in a short-lived cookie) and
// checks when Google redirects back.
func (g *Google) AuthCodeURL(state, verifier string) string {
	authURL, _, _ := g.endpoints()
	sum := sha256.Sum256([]byte(verifier))
	q := url.Values{
		"client_id":             {g.ClientID},
		"redirect_uri":          {g.RedirectURL},
		"response_type":         {"code"},
		"scope":                 {"openid email profile"},
		"state":                 {state},
		"code_challenge":        {base64.RawURLEncoding.EncodeToString(sum[:])},
		"code_challenge_method": {"S256"},
		"prompt":                {"select_account"},
	}
	return authURL + "?" + q.Encode()
}

// GoogleProfile is what Keen Analytics keeps from a Google account.
type GoogleProfile struct {
	Sub           string `json:"sub"`
	Email         string `json:"email"`
	EmailVerified bool   `json:"email_verified"`
	Name          string `json:"name"`
}

// Exchange trades the authorization code for the account's profile.
func (g *Google) Exchange(ctx context.Context, code, verifier string) (GoogleProfile, error) {
	_, tokenURL, userinfoURL := g.endpoints()
	client := g.HTTP
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	form := url.Values{
		"code":          {code},
		"client_id":     {g.ClientID},
		"client_secret": {g.ClientSecret},
		"redirect_uri":  {g.RedirectURL},
		"grant_type":    {"authorization_code"},
		"code_verifier": {verifier},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, tokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return GoogleProfile{}, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	var tok struct {
		AccessToken string `json:"access_token"`
	}
	if err := doJSON(client, req, &tok); err != nil {
		return GoogleProfile{}, fmt.Errorf("google token: %w", err)
	}
	if tok.AccessToken == "" {
		return GoogleProfile{}, errors.New("google token: no access token")
	}
	req, err = http.NewRequestWithContext(ctx, http.MethodGet, userinfoURL, nil)
	if err != nil {
		return GoogleProfile{}, err
	}
	req.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	var p GoogleProfile
	if err := doJSON(client, req, &p); err != nil {
		return GoogleProfile{}, fmt.Errorf("google userinfo: %w", err)
	}
	return p, nil
}

func doJSON(client *http.Client, req *http.Request, out any) error {
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, 64<<10))
	if err != nil {
		return err
	}
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("status %d", res.StatusCode) // the body may echo secrets; never log it
	}
	return json.Unmarshal(body, out)
}

// ErrGoogleEmailUnverified: Google hasn't verified the account's email, so it
// can't be trusted to identify a Keen Analytics account.
var ErrGoogleEmailUnverified = errors.New("google email not verified")

// SignInWithGoogle signs in the account linked to this Google account. An
// existing account with the same (Google-verified) email is linked on first
// use; otherwise a new account is created. Choosing "Continue with Google"
// on the sign-up page, next to the terms notice, counts as accepting them.
func (s *Service) SignInWithGoogle(ctx context.Context, p GoogleProfile) (string, *Session, bool, error) {
	email, ok := NormalizeEmail(p.Email)
	if p.Sub == "" || !ok {
		return "", nil, false, errors.New("google profile without id or email")
	}
	if !p.EmailVerified {
		return "", nil, false, ErrGoogleEmailUnverified
	}
	var u User
	created := false
	err := db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			SELECT id, email, name, company, created_at FROM users
			WHERE google_sub = $1 OR (google_sub IS NULL AND email = $2)
			ORDER BY (google_sub = $1) DESC NULLS LAST LIMIT 1 FOR UPDATE`, p.Sub, email).
			Scan(&u.ID, &u.Email, &u.Name, &u.Company, &u.CreatedAt)
		if errors.Is(err, pgx.ErrNoRows) {
			name := strings.TrimSpace(p.Name)
			if len([]rune(name)) > 80 {
				name = ""
			}
			u, err = s.Create(ctx, tx, NewUser{Email: email, Name: name, GoogleSub: p.Sub, AcceptedTerms: time.Now()})
			if err != nil {
				return err
			}
			created = true
			return audit.Record(ctx, tx, audit.Entry{ActorID: u.ID, Action: "user.signup", TargetType: "user", TargetID: u.ID.String(),
				Metadata: map[string]any{"method": "google"}})
		}
		if err != nil {
			return err
		}
		// Link on first Google sign-in; Google has verified the address.
		if _, err := tx.Exec(ctx, `
			UPDATE users SET google_sub = $2, email_verified_at = COALESCE(email_verified_at, now()), updated_at = now()
			WHERE id = $1 AND google_sub IS NULL`, u.ID, p.Sub); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{ActorID: u.ID, Action: "user.login", TargetType: "user", TargetID: u.ID.String(),
			Metadata: map[string]any{"method": "google"}})
	})
	if err != nil {
		return "", nil, false, err
	}
	if created {
		s.sendWelcome(u)
	}
	token, sess, err := s.CreateSession(ctx, u)
	return token, sess, created, err
}
