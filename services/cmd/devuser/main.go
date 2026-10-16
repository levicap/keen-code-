// Command devuser creates a ready-to-use account for local development: a
// verified user (sign in straight away, no email), their workspace and a site.
// Run it again with the same email and it just reprints the details.
//
//	go run ./cmd/devuser                                   # demo@keen.local / keen-demo-1234, site demo.keen.local
//	go run ./cmd/devuser -email you@x.dev -password '...' -domain example.com
//
// Then fill the site with traffic:
//
//	go run ./cmd/seed history -site <public id> -days 60
//
// Refuses to run when KEEN_ENV=prod.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"keen/internal/auth"
	"keen/internal/config"
	"keen/internal/db"
	"keen/internal/mail"
	"keen/internal/orgs"
	"keen/internal/secretbox"
	"keen/internal/sites"
	"keen/internal/tenant"
)

func main() {
	email := flag.String("email", "demo@keen.local", "account email")
	password := flag.String("password", "keen-demo-1234", "account password")
	name := flag.String("name", "Demo User", "full name")
	company := flag.String("company", "Demo Workspace", "workspace name")
	domain := flag.String("domain", "demo.keen.local", "website domain for the first site (empty: no site)")
	timezone := flag.String("timezone", "Africa/Tunis", "site reporting timezone")
	currency := flag.String("currency", "USD", "site currency")
	flag.Parse()

	cfg, err := config.Load()
	if err != nil {
		fail(err)
	}
	if cfg.IsProd() {
		fail(errors.New("refusing to create a dev user in a production environment"))
	}
	ctx := context.Background()
	log := slog.New(slog.NewTextHandler(os.Stderr, nil))

	pool, err := db.OpenPostgres(ctx, cfg.PostgresURL)
	if err != nil {
		fail(err)
	}
	defer pool.Close()

	authSvc, err := auth.NewService(auth.Options{
		Pool: pool, Mailer: &mail.LogMailer{Log: log}, Log: log, AppOrigin: cfg.AppOrigin,
		SessionTTL: cfg.SessionTTL, MasterKey: cfg.MasterKey,
	})
	if err != nil {
		fail(err)
	}
	authSvc.OnUserCreated(orgs.CreatePersonal)

	addr := strings.ToLower(strings.TrimSpace(*email))
	if msg := auth.ValidatePassword(*password, addr); msg != "" {
		fail(fmt.Errorf("password: %s", msg))
	}

	// Existing account? Reuse it (the password is left unchanged).
	var userID uuid.UUID
	created := false
	err = pool.QueryRow(ctx, `SELECT id FROM users WHERE email = $1`, addr).Scan(&userID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		err = db.InTx(ctx, pool, func(tx pgx.Tx) error {
			u, err := authSvc.Create(ctx, tx, auth.NewUser{Email: addr, Name: *name, Company: *company, Password: *password})
			userID = u.ID
			return err
		})
		if err != nil {
			fail(fmt.Errorf("create user: %w", err))
		}
		created = true
	case err != nil:
		fail(err)
	}

	var orgID uuid.UUID
	if err := pool.QueryRow(ctx, `
		SELECT organization_id FROM memberships WHERE user_id = $1 AND role = 'owner'
		ORDER BY created_at LIMIT 1`, userID).Scan(&orgID); err != nil {
		fail(fmt.Errorf("find workspace: %w", err))
	}

	var publicID, host string
	if *domain != "" {
		host = strings.ToLower(strings.TrimSpace(*domain))
		err := pool.QueryRow(ctx, `
			SELECT s.public_id FROM sites s JOIN site_domains d ON d.site_id = s.id
			WHERE d.hostname = $1 AND s.organization_id = $2 AND s.deleted_at IS NULL`, host, orgID).Scan(&publicID)
		if errors.Is(err, pgx.ErrNoRows) {
			box, err := secretbox.New(cfg.MasterKey)
			if err != nil {
				fail(err)
			}
			s, err := sites.NewService(pool, box).Create(ctx,
				tenant.Scope{UserID: userID, OrgID: orgID, Role: tenant.Owner},
				sites.CreateInput{Name: host, Domain: host, Timezone: *timezone, Currency: *currency})
			if err != nil {
				fail(fmt.Errorf("create site: %w", err))
			}
			publicID = s.PublicID
		} else if err != nil {
			fail(err)
		}
	}

	if created {
		fmt.Println("Created a verified dev account.")
	} else {
		fmt.Println("Account already exists (password unchanged).")
	}
	fmt.Printf("\n  Sign in:   %s/login\n  Email:     %s\n", strings.TrimRight(cfg.AppOrigin, "/"), addr)
	if created {
		fmt.Printf("  Password:  %s\n", *password)
	}
	if publicID != "" {
		fmt.Printf("  Site:      %s (public id %s)\n\nAdd demo traffic:\n  pnpm seed:history -site %s -days 60\n", host, publicID, publicID)
	}
}

func fail(err error) {
	fmt.Fprintln(os.Stderr, "devuser:", err)
	os.Exit(1)
}
