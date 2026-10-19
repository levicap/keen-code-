// Command collector receives events from the tracking script and writes them
// to ClickHouse.
package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/prometheus/client_golang/prometheus/promhttp"

	"keen/internal/apikeys"
	"keen/internal/botfilter"
	"keen/internal/ch"
	"keen/internal/collector"
	"keen/internal/config"
	"keen/internal/db"
	"keen/internal/geo"
	"keen/internal/identity"
	"keen/internal/logx"
	"keen/internal/ratelimit"
	"keen/internal/secretbox"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "collector:", err)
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
	locator, err := geo.Open(cfg.GeoIPPath)
	if err != nil {
		return fmt.Errorf("open geoip database: %w", err)
	}
	defer locator.Close()
	if cfg.GeoIPPath == "" {
		log.Warn("KEEN_GEOIP_PATH not set; countries will be recorded as unknown")
	}
	dataCenters, err := botfilter.OpenDataCenters(cfg.ASNPath)
	if err != nil {
		return fmt.Errorf("open ASN database: %w", err)
	}
	defer dataCenters.Close()
	if cfg.ASNPath == "" {
		log.Warn("KEEN_ASN_PATH not set; traffic from data centers will not be filtered")
	}

	sessions := collector.NewMemorySessions(2_000_000)
	sites := collector.NewSiteCache(pool, box, log)
	sites.EnforceBilling = cfg.BillingStripeKey != ""
	sites.OnRemoved = sessions.Purge // a deleted site's sessions are forgotten at once
	if err := sites.Load(ctx); err != nil {
		return fmt.Errorf("load sites: %w", err)
	}
	go sites.Run(ctx)

	salts := identity.NewSalts(pool) // expired salts are purged by the worker

	writerCtx, stopWriter := context.WithCancel(context.Background())
	writer := collector.NewBatchWriter(chConn, log, 100_000, 5_000, time.Second)
	go writer.Run(writerCtx)
	vitals := collector.NewVitalsWriter(chConn, log, 50_000, 5_000, time.Second)
	go vitals.Run(writerCtx)
	clicks := collector.NewClickWriter(chConn, log, 100_000, 10_000, time.Second)
	go clicks.Run(writerCtx)
	bots := collector.NewBotWriter(chConn, log, 20_000, 5_000, time.Second)
	go bots.Run(writerCtx)
	botVerifier := botfilter.NewVerifier()
	go botVerifier.Run(ctx)

	h := &collector.Handler{
		Log:                log,
		Sites:              sites,
		Salts:              salts,
		Sessions:           sessions,
		Sink:               writer,
		Vitals:             vitals,
		Clicks:             clicks,
		Bots:               bots,
		BotVerifier:        botVerifier,
		Geo:                locator,
		DataCenters:        dataCenters,
		TrustProxy:         cfg.TrustProxy,
		VisitorRate:        ratelimit.NewMemory(120, 60),
		SiteRate:           ratelimit.NewMemory(30_000, 5_000),
		Hasher:             ratelimit.NewKeyHasher(),
		Now:                time.Now,
		KeyPepper:          apikeys.Pepper(cfg.MasterKey),
		KeyRate:            ratelimit.NewMemory(1_200, 200),
		Entries:            collector.CHSessionEntries{Conn: chConn},
		OnKeyUsed:          (&apikeys.UsageRecorder{Pool: pool}).Record,
		CrawlerConnections: &collector.CrawlerConnections{Pool: pool},
	}
	mux := http.NewServeMux()
	h.Routes(mux)
	collector.ServeScripts(mux)
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusOK) })

	if cfg.MetricsAddr != "" {
		go func() {
			m := http.NewServeMux()
			m.Handle("GET /metrics", promhttp.Handler())
			if err := http.ListenAndServe(cfg.MetricsAddr, m); err != nil {
				log.Error("metrics server", "err", err)
			}
		}()
	}

	srv := &http.Server{
		Addr:              cfg.CollectorAddr,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    16 << 10,
	}
	errCh := make(chan error, 1)
	go func() {
		log.Info("collector listening", "addr", cfg.CollectorAddr)
		errCh <- srv.ListenAndServe()
	}()
	select {
	case err := <-errCh:
		if !errors.Is(err, http.ErrServerClosed) {
			stopWriter()
			return err
		}
	case <-ctx.Done():
	}
	log.Info("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	err = srv.Shutdown(shutdownCtx)
	stopWriter()
	writer.Wait()
	vitals.Wait()
	clicks.Wait()
	bots.Wait()
	return err
}
