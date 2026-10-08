// Package auth implements dashboard accounts: email-link signup, password
// sign-in, server-side sessions, password reset and CSRF protection.
//
// Responses never reveal whether an email address has an account.
package auth

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	netmail "net/mail"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/audit"
	"keen/internal/db"
	"keen/internal/httpx"
	"keen/internal/mail"
	"keen/internal/ratelimit"
)

const (
	signupTokenTTL = 24 * time.Hour
	resetTokenTTL  = time.Hour
	lastSeenEvery  = time.Hour
)

type User struct {
	ID        uuid.UUID `json:"id"`
	Email     string    `json:"email"`
	Name      string    `json:"name"`
	Company   string    `json:"company"`
	CreatedAt time.Time `json:"created_at"`
}

// NewUser is an account to create. The email must already be proven: by an
// emailed link, an invitation, or a verified Google account.
type NewUser struct {
	Email    string
	Name     string
	Company  string
	Password string // empty: no password (Google sign-in only)
	// AcceptedTerms records when the person accepted the Terms and Privacy
	// Policy; zero when not collected (invitations).
	AcceptedTerms time.Time
	GoogleSub     string
	BirthDate     time.Time // zero when not collected (Google, invitations)
}

type Session struct {
	ID        uuid.UUID
	User      User
	CSRFToken string
}

// UserCreatedHook runs inside the transaction that creates a user, e.g. to
// create their first organization.
type UserCreatedHook func(ctx context.Context, tx pgx.Tx, u User) error

type Options struct {
	Pool       *pgxpool.Pool
	Mailer     mail.Mailer
	Log        *slog.Logger
	AppOrigin  string
	SessionTTL time.Duration
	MasterKey  []byte
}

type Service struct {
	pool       *pgxpool.Pool
	mailer     mail.Mailer
	log        *slog.Logger
	appOrigin  string
	sessionTTL time.Duration
	csrfKey    []byte
	dummyHash  string

	emailLimiter ratelimit.Limiter // per email address: bounds email sends and guessing
	ipLimiter    ratelimit.Limiter // per hashed client address

	onUserCreated UserCreatedHook
	mailWG        sync.WaitGroup
}

func NewService(o Options) (*Service, error) {
	dummy, err := HashPassword("keen-timing-equalizer")
	if err != nil {
		return nil, err
	}
	return &Service{
		pool:         o.Pool,
		mailer:       o.Mailer,
		log:          o.Log,
		appOrigin:    o.AppOrigin,
		sessionTTL:   o.SessionTTL,
		csrfKey:      deriveKey(o.MasterKey, "csrf/v1"),
		dummyHash:    dummy,
		emailLimiter: ratelimit.NewMemory(5, 10),
		ipLimiter:    ratelimit.NewMemory(30, 30),
	}, nil
}

func (s *Service) OnUserCreated(h UserCreatedHook) { s.onUserCreated = h }

// FlushMail waits for in-flight emails; used by tests and graceful shutdown.
func (s *Service) FlushMail() { s.mailWG.Wait() }

var (
	errInvalidLink   = httpx.NewError(http.StatusBadRequest, "invalid_link", "This link is invalid or has expired. Request a new one.")
	errBadCreds      = httpx.NewError(http.StatusUnauthorized, "invalid_credentials", "Incorrect email or password.")
	errAccountExists = httpx.NewError(http.StatusConflict, "account_exists", "An account with this email already exists. Sign in instead.")
)

// NormalizeEmail lowercases and validates an email address.
func NormalizeEmail(raw string) (string, bool) {
	e := strings.ToLower(strings.TrimSpace(raw))
	if len(e) > 254 {
		return "", false
	}
	addr, err := netmail.ParseAddress(e)
	if err != nil || addr.Address != e || !strings.Contains(e[strings.LastIndex(e, "@"):], ".") {
		return "", false
	}
	return e, true
}

// StartSignup emails a link that lets the recipient choose a password. If the
// address already has an account, the email says so instead. The response is
// identical in both cases.
func (s *Service) StartSignup(ctx context.Context, email, name, company string, birthDate time.Time, clientKey string) error {
	if !s.ipLimiter.Allow("signup:"+clientKey) || !s.emailLimiter.Allow("signup:"+email) {
		return httpx.ErrRateLimited
	}
	var exists bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE email = $1)`, email).Scan(&exists); err != nil {
		return err
	}
	if exists {
		s.sendAsync(mail.Compose(s.appOrigin, mail.Email{
			To:        email,
			Subject:   "You already have a Keen Analytics account",
			Preheader: "Sign in instead, or reset your password if you've forgotten it.",
			Heading:   "You already have an account",
			Intro: []string{
				"Someone (hopefully you) tried to create a Keen Analytics account with this email address, but it already has one.",
				"Forgot your password? Reset it at " + s.appOrigin + "/forgot-password",
			},
			ButtonLabel: "Sign in",
			ButtonURL:   s.appOrigin + "/login",
			Note:        "Wasn't you? Ignore this email. Nothing has changed.",
			Footer:      "You received this email because someone tried to sign up with this address.",
		}))
		return nil
	}
	token, hash := newToken()
	if _, err := s.pool.Exec(ctx, `
		INSERT INTO email_tokens (token_hash, purpose, email, name, company, birth_date, terms_accepted_at, expires_at)
		VALUES ($1, 'signup', $2, $3, $4, $5, now(), $6)`, hash, email, name, company, birthDate, time.Now().Add(signupTokenTTL)); err != nil {
		return err
	}
	s.sendAsync(mail.Compose(s.appOrigin, mail.Email{
		To:        email,
		Subject:   "Confirm your email to finish creating your Keen Analytics account",
		Preheader: "One click to confirm your email and choose a password.",
		Heading:   "Welcome to Keen Analytics",
		Intro: []string{
			"Thanks for signing up! Confirm your email and pick a password to get started.",
			"Then add your website and see where your revenue comes from, without tracking anyone.",
		},
		ButtonLabel: "Confirm email and choose a password",
		ButtonURL:   s.appOrigin + "/signup/complete?token=" + url.QueryEscape(token),
		Note:        "The link expires in 24 hours. Didn't sign up? Just ignore this email.",
		Footer:      "You received this email because this address was used to sign up for Keen Analytics.",
	}))
	return nil
}

// CompleteSignup consumes a signup token, creates the account and signs in.
func (s *Service) CompleteSignup(ctx context.Context, token, password, name string) (string, *Session, error) {
	var user User
	err := db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		var email, tokenName, company string
		var terms, birth *time.Time
		err := tx.QueryRow(ctx, `
			UPDATE email_tokens SET used_at = now()
			WHERE token_hash = $1 AND purpose = 'signup' AND used_at IS NULL AND expires_at > now()
			RETURNING email, name, company, terms_accepted_at, birth_date`, hashToken(token)).Scan(&email, &tokenName, &company, &terms, &birth)
		if errors.Is(err, pgx.ErrNoRows) {
			return errInvalidLink
		}
		if err != nil {
			return err
		}
		if msg := ValidatePassword(password, email); msg != "" {
			return httpx.Invalid(map[string]string{"password": msg})
		}
		if name == "" {
			name = tokenName
		}
		nu := NewUser{Email: email, Name: name, Company: company, Password: password}
		if birth != nil {
			nu.BirthDate = *birth
		}
		if terms != nil {
			nu.AcceptedTerms = *terms
		}
		user, err = s.Create(ctx, tx, nu)
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{ActorID: user.ID, Action: "user.signup", TargetType: "user", TargetID: user.ID.String()})
	})
	if err != nil {
		return "", nil, err
	}
	s.sendWelcome(user)
	return s.CreateSession(ctx, user)
}

// sendWelcome greets a new account (email or Google sign-up) once it is
// saved, with the first steps. Invited members join an existing workspace and
// get the invitation instead.
func (s *Service) sendWelcome(u User) {
	greeting := "Welcome to Keen Analytics"
	if first := strings.Fields(u.Name); len(first) > 0 {
		greeting = "Welcome to Keen Analytics, " + first[0]
	}
	s.sendAsync(mail.Compose(s.appOrigin, mail.Email{
		To:        u.Email,
		Subject:   "Welcome to Keen Analytics",
		Preheader: "Your account is ready. Here's how to see which traffic makes you money.",
		Heading:   greeting,
		Intro: []string{
			"Your account is ready. In a few minutes you'll see where your visitors come from and which of them become customers, without cookies or tracking anyone.",
			"1. Add your website, then paste the one script tag (or install the keen-analytics package). Visits appear within seconds.",
			"2. Connect Stripe or RevenueCat to credit every payment to the source, campaign and page that brought the customer.",
			"3. Set up a goal, like a sign-up or a purchase, to follow conversions and funnels.",
		},
		ButtonLabel: "Open your dashboard",
		ButtonURL:   s.appOrigin + "/app",
		Note:        "Need a hand installing? The guide covers the script tag, npm and every major framework: " + s.appOrigin + "/docs",
		Footer:      "You received this email because you created a Keen Analytics account.",
	}))
}

// Create inserts a user and runs the user-created hook (a personal workspace)
// in the same transaction.
func (s *Service) Create(ctx context.Context, tx pgx.Tx, nu NewUser) (User, error) {
	return s.createUser(ctx, tx, nu, true)
}

// CreateUserNoHook creates a user without the hook; used when the user joins
// an existing organization via invitation and needs no personal workspace.
func (s *Service) CreateUserNoHook(ctx context.Context, tx pgx.Tx, email, name, password string) (User, error) {
	return s.createUser(ctx, tx, NewUser{Email: email, Name: name, Password: password}, false)
}

func (s *Service) createUser(ctx context.Context, tx pgx.Tx, nu NewUser, runHook bool) (User, error) {
	hash := ""
	if nu.Password != "" {
		var err error
		if hash, err = HashPassword(nu.Password); err != nil {
			return User{}, err
		}
	}
	var terms, sub, birth any
	if !nu.BirthDate.IsZero() {
		birth = nu.BirthDate
	}
	if !nu.AcceptedTerms.IsZero() {
		terms = nu.AcceptedTerms
	}
	if nu.GoogleSub != "" {
		sub = nu.GoogleSub
	}
	u := User{ID: uuid.Must(uuid.NewV7()), Email: nu.Email, Name: strings.TrimSpace(nu.Name), Company: strings.TrimSpace(nu.Company)}
	err := tx.QueryRow(ctx, `
		INSERT INTO users (id, email, name, company, password_hash, email_verified_at, terms_accepted_at, google_sub, birth_date)
		VALUES ($1, $2, $3, $4, $5, now(), $6, $7, $8) RETURNING created_at`,
		u.ID, u.Email, u.Name, u.Company, hash, terms, sub, birth).Scan(&u.CreatedAt)
	if db.IsUniqueViolation(err, "users_email_key") {
		return User{}, errAccountExists
	}
	if err != nil {
		return User{}, err
	}
	if runHook && s.onUserCreated != nil {
		if err := s.onUserCreated(ctx, tx, u); err != nil {
			return User{}, err
		}
	}
	return u, nil
}

// Login verifies credentials and creates a session.
func (s *Service) Login(ctx context.Context, email, password, clientKey string) (string, *Session, error) {
	if !s.ipLimiter.Allow("login:"+clientKey) || !s.emailLimiter.Allow("login:"+email) {
		return "", nil, httpx.ErrRateLimited
	}
	var u User
	var hash string
	err := s.pool.QueryRow(ctx, `SELECT id, email, name, company, created_at, password_hash FROM users WHERE email = $1`, email).
		Scan(&u.ID, &u.Email, &u.Name, &u.Company, &u.CreatedAt, &hash)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && hash == "") {
		// Unknown account, or one that signs in with Google only.
		_, _ = VerifyPassword(password, s.dummyHash) // equalize timing for unknown accounts
		return "", nil, errBadCreds
	}
	if err != nil {
		return "", nil, err
	}
	ok, err := VerifyPassword(password, hash)
	if err != nil {
		return "", nil, err
	}
	if !ok {
		return "", nil, errBadCreds
	}
	if err := audit.Record(ctx, s.pool, audit.Entry{ActorID: u.ID, Action: "user.login", TargetType: "user", TargetID: u.ID.String()}); err != nil {
		return "", nil, err
	}
	return s.CreateSession(ctx, u)
}

// CreateSession issues a new session token for u.
func (s *Service) CreateSession(ctx context.Context, u User) (string, *Session, error) {
	token, hash := newToken()
	id := uuid.Must(uuid.NewV7())
	if _, err := s.pool.Exec(ctx, `
		INSERT INTO auth_sessions (id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)`,
		id, u.ID, hash, time.Now().Add(s.sessionTTL)); err != nil {
		return "", nil, err
	}
	return token, &Session{ID: id, User: u, CSRFToken: csrfTokenFor(s.csrfKey, id.String())}, nil
}

// Authenticate resolves a session token. It returns (nil, nil) if the token is
// unknown or expired.
func (s *Service) Authenticate(ctx context.Context, token string) (*Session, error) {
	var sess Session
	var lastSeen time.Time
	err := s.pool.QueryRow(ctx, `
		SELECT s.id, s.last_seen_at, u.id, u.email, u.name, u.company, u.created_at
		FROM auth_sessions s JOIN users u ON u.id = s.user_id
		WHERE s.token_hash = $1 AND s.expires_at > now()`, hashToken(token)).
		Scan(&sess.ID, &lastSeen, &sess.User.ID, &sess.User.Email, &sess.User.Name, &sess.User.Company, &sess.User.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if time.Since(lastSeen) > lastSeenEvery {
		_, _ = s.pool.Exec(ctx, `UPDATE auth_sessions SET last_seen_at = now() WHERE id = $1`, sess.ID)
	}
	sess.CSRFToken = csrfTokenFor(s.csrfKey, sess.ID.String())
	return &sess, nil
}

func (s *Service) Logout(ctx context.Context, sessionID uuid.UUID) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM auth_sessions WHERE id = $1`, sessionID)
	return err
}

// RequestPasswordReset emails a reset link if the account exists. The
// response is identical either way.
func (s *Service) RequestPasswordReset(ctx context.Context, email, clientKey string) error {
	if !s.ipLimiter.Allow("reset:"+clientKey) || !s.emailLimiter.Allow("reset:"+email) {
		return httpx.ErrRateLimited
	}
	var userID uuid.UUID
	err := s.pool.QueryRow(ctx, `SELECT id FROM users WHERE email = $1`, email).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	token, hash := newToken()
	if _, err := s.pool.Exec(ctx, `
		INSERT INTO email_tokens (token_hash, purpose, email, user_id, expires_at)
		VALUES ($1, 'reset_password', $2, $3, $4)`, hash, email, userID, time.Now().Add(resetTokenTTL)); err != nil {
		return err
	}
	s.sendAsync(mail.Compose(s.appOrigin, mail.Email{
		To:          email,
		Subject:     "Reset your Keen Analytics password",
		Preheader:   "Choose a new password. The link expires in 1 hour.",
		Heading:     "Reset your password",
		Intro:       []string{"Someone asked to reset your password. If it was you, choose a new one below."},
		ButtonLabel: "Choose a new password",
		ButtonURL:   s.appOrigin + "/reset-password?token=" + url.QueryEscape(token),
		Note:        "The link works once and expires in 1 hour. Didn't ask for this? Ignore this email and nothing changes.",
		Footer:      "You received this email because a password reset was requested for this address.",
	}))
	return nil
}

// ResetPassword consumes a reset token, sets the password, signs out every
// existing session and returns a fresh one.
func (s *Service) ResetPassword(ctx context.Context, token, password string) (string, *Session, error) {
	var u User
	err := db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			UPDATE email_tokens SET used_at = now()
			WHERE token_hash = $1 AND purpose = 'reset_password' AND used_at IS NULL AND expires_at > now()
			RETURNING user_id`, hashToken(token)).Scan(&u.ID)
		if errors.Is(err, pgx.ErrNoRows) {
			return errInvalidLink
		}
		if err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT email, name, created_at FROM users WHERE id = $1`, u.ID).
			Scan(&u.Email, &u.Name, &u.CreatedAt); err != nil {
			return err
		}
		if msg := ValidatePassword(password, u.Email); msg != "" {
			return httpx.Invalid(map[string]string{"password": msg})
		}
		hash, err := HashPassword(password)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1`, u.ID, hash); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM auth_sessions WHERE user_id = $1`, u.ID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE email_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL`, u.ID); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{ActorID: u.ID, Action: "user.password_reset", TargetType: "user", TargetID: u.ID.String()})
	})
	if err != nil {
		return "", nil, err
	}
	return s.CreateSession(ctx, u)
}

// SendMail sends asynchronously so response timing does not depend on
// whether an email was sent (which would reveal account existence).
func (s *Service) SendMail(msg mail.Message) { s.sendAsync(msg) }

func (s *Service) sendAsync(msg mail.Message) {
	s.mailWG.Add(1)
	go func() {
		defer s.mailWG.Done()
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		if err := s.mailer.Send(ctx, msg); err != nil {
			s.log.Error("send email", "subject", msg.Subject, "err", fmt.Sprint(err))
		}
	}()
}

// CheckPassword re-verifies the signed-in user's password before a sensitive
// action (account deletion). It shares the login rate limit.
func (s *Service) CheckPassword(ctx context.Context, userID uuid.UUID, password string) error {
	if !s.emailLimiter.Allow("confirm:" + userID.String()) {
		return httpx.ErrRateLimited
	}
	var hash string
	if err := s.pool.QueryRow(ctx, `SELECT password_hash FROM users WHERE id = $1`, userID).Scan(&hash); err != nil {
		return err
	}
	ok, err := VerifyPassword(password, hash)
	if err != nil {
		return err
	}
	if !ok {
		return httpx.Invalid(map[string]string{"password": "That password isn’t right."})
	}
	return nil
}

// AllowClient applies the per-client rate limit used by sign-in endpoints.
func (s *Service) AllowClient(key string) bool { return s.ipLimiter.Allow(key) }
