package api

import (
	"context"
	"log/slog"
	"time"

	"github.com/ClickHouse/clickhouse-go/v2/lib/driver"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/ai"
	"keen/internal/analytics"
	"keen/internal/apikeys"
	"keen/internal/auth"
	"keen/internal/billing"
	"keen/internal/config"
	"keen/internal/goals"
	"keen/internal/insights"
	"keen/internal/jobs"
	"keen/internal/mail"
	"keen/internal/objstore"
	"keen/internal/orgs"
	"keen/internal/revenue"
	"keen/internal/searchconsole"
	"keen/internal/secretbox"
	"keen/internal/sites"
)

// Build wires the API's services. Production and integration tests both use
// it so tests exercise the real wiring.
func Build(cfg config.Config, log *slog.Logger, pool *pgxpool.Pool, chConn driver.Conn, mailer mail.Mailer) (*API, *auth.Service, error) {
	box, err := secretbox.New(cfg.MasterKey)
	if err != nil {
		return nil, nil, err
	}
	authSvc, err := auth.NewService(auth.Options{
		Pool: pool, Mailer: mailer, Log: log, AppOrigin: cfg.AppOrigin,
		SessionTTL: cfg.SessionTTL, MasterKey: cfg.MasterKey,
	})
	if err != nil {
		return nil, nil, err
	}
	authSvc.OnUserCreated(orgs.CreatePersonal)
	inserter, err := jobs.NewInserter(pool)
	if err != nil {
		return nil, nil, err
	}
	store, err := objstore.Open(context.Background(), cfg.ObjectStoreURL)
	if err != nil {
		return nil, nil, err
	}
	engine := analytics.NewEngine(chConn)
	goalSvc := goals.NewService(pool)
	gen := &insights.Generator{Pool: pool, Engine: engine, Log: log, Now: time.Now}
	tools := &ai.EngineToolbox{Engine: engine, Goals: goalSvc, Insights: gen, Now: time.Now}
	var analyst *ai.Analyst
	if cfg.AnthropicAPIKey != "" {
		analyst = &ai.Analyst{LLM: ai.NewClaude(cfg.AnthropicAPIKey), Tools: tools, Model: cfg.AIModel, Log: log}
	}
	a := New(Deps{
		Config:    cfg,
		Log:       log,
		Pool:      pool,
		Auth:      authSvc,
		Orgs:      orgs.NewService(pool, authSvc, cfg.AppOrigin),
		Sites:     sites.NewService(pool, box),
		Analytics: engine,
		Stripe:    &revenue.Connections{Pool: pool, Box: box, StripeBaseURL: cfg.StripeAPIURL, PublicAPIURL: cfg.PublicAPIURL},
		Goals:     goalSvc,
		Jobs:      inserter,
		Analyst:   analyst,
		AITools:   tools,
		AIStore:   &ai.Store{Pool: pool},
		Insights:  gen,
		Store:     store,
		APIKeys:   &apikeys.Service{Pool: pool, Pepper: apikeys.Pepper(cfg.MasterKey)},
		SearchConsole: &searchconsole.Service{Pool: pool, Box: box, Client: &searchconsole.Client{
			ClientID:     cfg.GoogleClientID,
			ClientSecret: cfg.GoogleClientSecret,
			RedirectURL:  cfg.PublicAPIURL + "/api/v1/search-console/callback",
		}},
		Billing: billing.NewService(pool, chConn, billing.Config{
			StripeKey: cfg.BillingStripeKey, WebhookSecret: cfg.BillingWebhookSecret, StripeBaseURL: cfg.StripeAPIURL,
			AppOrigin: cfg.AppOrigin, Prices: cfg.BillingPrices,
		}),
	})
	return a, authSvc, nil
}
