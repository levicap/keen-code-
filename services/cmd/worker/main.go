// Command worker runs background jobs: Stripe event processing and
// attribution, automated insights, data exports and deletions, and periodic
// privacy maintenance (retention, expired exports, salt purging).
package main

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/prometheus/client_golang/prometheus/promhttp"

	"keen/internal/analytics"
	"keen/internal/ch"
	"keen/internal/config"
	"keen/internal/db"
	"keen/internal/goals"
	"keen/internal/insights"
	"keen/internal/jobs"
	"keen/internal/lifecycle"
	"keen/internal/logx"
	"keen/internal/objstore"
	"keen/internal/revenue"
	"keen/internal/secretbox"
	"keen/internal/sites"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "worker:", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	log := logx.New(cfg.Env)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := db.OpenPostgres(ctx, cfg.PostgresURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	chConn, err := ch.Open(ctx, cfg.ClickHouseURL)
	if err != nil {
		return err
	}
	defer chConn.Close()
	box, err := secretbox.New(cfg.MasterKey)
	if err != nil {
		return err
	}

	store, err := objstore.Open(ctx, cfg.ObjectStoreURL)
	if err != nil {
		return err
	}
	exporter := &lifecycle.Exporter{
		Pool: pool, CH: chConn, Store: store, Sites: sites.NewService(pool, box), Goals: goals.NewService(pool), Log: log, Now: time.Now,
	}

	runner, err := jobs.NewRunner(jobs.RunnerDeps{
		Pool: pool,
		Log:  log,
		Deleter: &lifecycle.Deleter{
			Pool: pool, CH: chConn, Store: store, Log: log,
			Stripe: &revenue.Connections{Pool: pool, Box: box, StripeBaseURL: cfg.StripeAPIURL, PublicAPIURL: cfg.PublicAPIURL},
		},
		Exporter:  exporter,
		Retention: &lifecycle.Retention{Pool: pool, CH: chConn, Log: log, Now: time.Now},
		Insights:  &insights.Generator{Pool: pool, Engine: analytics.NewEngine(chConn), Log: log, Now: time.Now},
		Processor: &revenue.Processor{
			Pool: pool, CH: chConn, Box: box, StripeBaseURL: cfg.StripeAPIURL, Log: log, Now: time.Now,
		},
	})
	if err != nil {
		return err
	}
	if cfg.MetricsAddr != "" {
		go func() {
			m := http.NewServeMux()
			m.Handle("GET /metrics", promhttp.Handler())
			if err := http.ListenAndServe(cfg.MetricsAddr, m); err != nil {
				log.Error("metrics server", "err", err)
			}
		}()
	}
	if err := runner.Start(ctx); err != nil {
		return err
	}
	log.Info("worker started")
	<-ctx.Done()
	log.Info("shutting down")
	stopCtx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	return runner.Stop(stopCtx)
}
