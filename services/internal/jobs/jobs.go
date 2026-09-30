// Package jobs defines background jobs (River, backed by Postgres) and the
// client used to enqueue and run them.
package jobs

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"

	"keen/internal/identity"
	"keen/internal/insights"
	"keen/internal/lifecycle"
	"keen/internal/revenue"
)

// StripeEvent processes one (minimized) Stripe webhook event.
type StripeEvent struct {
	SiteID uuid.UUID   `json:"site_id"`
	Job    revenue.Job `json:"job"`
}

func (StripeEvent) Kind() string { return "stripe_event" }

func (StripeEvent) InsertOpts() river.InsertOpts {
	// Retries cover Stripe/ClickHouse hiccups and the short delay before a
	// session's events reach ClickHouse.
	return river.InsertOpts{MaxAttempts: 10}
}

type stripeEventWorker struct {
	river.WorkerDefaults[StripeEvent]
	processor *revenue.Processor
}

func (w *stripeEventWorker) Work(ctx context.Context, job *river.Job[StripeEvent]) error {
	return w.processor.Handle(ctx, job.Args.SiteID, job.Args.Job)
}

// RevenueCatEvent processes one (minimized) RevenueCat webhook event.
type RevenueCatEvent struct {
	SiteID uuid.UUID             `json:"site_id"`
	Job    revenue.RevenueCatJob `json:"job"`
}

func (RevenueCatEvent) Kind() string { return "revenuecat_event" }

func (RevenueCatEvent) InsertOpts() river.InsertOpts { return river.InsertOpts{MaxAttempts: 10} }

type revenueCatEventWorker struct {
	river.WorkerDefaults[RevenueCatEvent]
	processor *revenue.Processor
}

func (w *revenueCatEventWorker) Work(ctx context.Context, job *river.Job[RevenueCatEvent]) error {
	return w.processor.HandleRevenueCat(ctx, job.Args.SiteID, job.Args.Job)
}

// PurgeSalts destroys expired daily visitor-hash salts.
type PurgeSalts struct{}

func (PurgeSalts) Kind() string { return "purge_salts" }

type purgeSaltsWorker struct {
	river.WorkerDefaults[PurgeSalts]
	salts *identity.Salts
	log   *slog.Logger
}

func (w *purgeSaltsWorker) Work(ctx context.Context, _ *river.Job[PurgeSalts]) error {
	n, err := w.salts.Purge(ctx, time.Now())
	if err == nil && n > 0 {
		w.log.Info("purged expired salts", "count", n)
	}
	return err
}

// Client enqueues jobs; it may also run them (see NewRunner).
// GenerateInsights runs the insights rules for every site. It runs hourly so
// each site's day boundary (in its own timezone) is picked up soon after it
// passes; insights are deduplicated per period, so reruns add nothing.
type GenerateInsights struct{}

func (GenerateInsights) Kind() string { return "generate_insights" }

func (GenerateInsights) InsertOpts() river.InsertOpts {
	return river.InsertOpts{MaxAttempts: 3, UniqueOpts: river.UniqueOpts{ByPeriod: time.Hour}}
}

type generateInsightsWorker struct {
	river.WorkerDefaults[GenerateInsights]
	generator *insights.Generator
}

func (w *generateInsightsWorker) Timeout(*river.Job[GenerateInsights]) time.Duration {
	return 30 * time.Minute
}

func (w *generateInsightsWorker) Work(ctx context.Context, _ *river.Job[GenerateInsights]) error {
	return w.generator.RunAll(ctx)
}

// DeleteData carries out a deletion request (see lifecycle.Deleter).
type DeleteData struct {
	RequestID uuid.UUID `json:"request_id"`
}

func (DeleteData) Kind() string { return "delete_data" }

func (DeleteData) InsertOpts() river.InsertOpts { return river.InsertOpts{MaxAttempts: 25} }

type deleteDataWorker struct {
	river.WorkerDefaults[DeleteData]
	deleter *lifecycle.Deleter
}

func (w *deleteDataWorker) Timeout(*river.Job[DeleteData]) time.Duration { return time.Hour }

func (w *deleteDataWorker) Work(ctx context.Context, job *river.Job[DeleteData]) error {
	err := w.deleter.Run(ctx, job.Args.RequestID)
	var settling lifecycle.ErrSettling
	if errors.As(err, &settling) {
		return river.JobSnooze(settling.Wait)
	}
	return err
}

// ExportSite builds a data export. site_id lets a site deletion cancel it.
type ExportSite struct {
	ExportID uuid.UUID `json:"export_id"`
	SiteID   uuid.UUID `json:"site_id"`
}

func (ExportSite) Kind() string { return "export_site" }

func (ExportSite) InsertOpts() river.InsertOpts { return river.InsertOpts{MaxAttempts: 3} }

type exportSiteWorker struct {
	river.WorkerDefaults[ExportSite]
	exporter *lifecycle.Exporter
}

func (w *exportSiteWorker) Timeout(*river.Job[ExportSite]) time.Duration { return time.Hour }

func (w *exportSiteWorker) Work(ctx context.Context, job *river.Job[ExportSite]) error {
	return w.exporter.Run(ctx, job.Args.ExportID)
}

// ApplyRetention deletes data past each site's retention period and expired
// export files.
type ApplyRetention struct{}

func (ApplyRetention) Kind() string { return "apply_retention" }

func (ApplyRetention) InsertOpts() river.InsertOpts {
	return river.InsertOpts{MaxAttempts: 3, UniqueOpts: river.UniqueOpts{ByPeriod: time.Hour}}
}

type applyRetentionWorker struct {
	river.WorkerDefaults[ApplyRetention]
	retention *lifecycle.Retention
	exporter  *lifecycle.Exporter
}

func (w *applyRetentionWorker) Timeout(*river.Job[ApplyRetention]) time.Duration { return time.Hour }

func (w *applyRetentionWorker) Work(ctx context.Context, _ *river.Job[ApplyRetention]) error {
	if _, err := w.retention.Run(ctx); err != nil {
		return err
	}
	_, err := w.exporter.ExpireExports(ctx)
	return err
}

type Client = river.Client[pgx.Tx]

// NewInserter returns a client that only enqueues (used by the API).
func NewInserter(pool *pgxpool.Pool) (*Client, error) {
	return river.NewClient(riverpgxv5.New(pool), &river.Config{})
}

type RunnerDeps struct {
	Pool      *pgxpool.Pool
	Processor *revenue.Processor
	// Lifecycle enables deletion, export and retention jobs when set.
	Deleter   *lifecycle.Deleter
	Exporter  *lifecycle.Exporter
	Retention *lifecycle.Retention
	// Insights enables the hourly insights job when set.
	Insights *insights.Generator
	Log      *slog.Logger
	// PollInterval overrides River's job fetch polling (tests use a short one).
	PollInterval time.Duration
}

// NewRunner returns a client that runs all workers and periodic jobs.
func NewRunner(d RunnerDeps) (*Client, error) {
	workers := river.NewWorkers()
	river.AddWorker(workers, &stripeEventWorker{processor: d.Processor})
	river.AddWorker(workers, &revenueCatEventWorker{processor: d.Processor})
	river.AddWorker(workers, &purgeSaltsWorker{salts: identity.NewSalts(d.Pool), log: d.Log})
	periodic := []*river.PeriodicJob{
		river.NewPeriodicJob(river.PeriodicInterval(time.Hour),
			func() (river.JobArgs, *river.InsertOpts) { return PurgeSalts{}, nil },
			&river.PeriodicJobOpts{RunOnStart: true}),
	}
	if d.Deleter != nil {
		river.AddWorker(workers, &deleteDataWorker{deleter: d.Deleter})
		river.AddWorker(workers, &exportSiteWorker{exporter: d.Exporter})
		river.AddWorker(workers, &applyRetentionWorker{retention: d.Retention, exporter: d.Exporter})
		periodic = append(periodic, river.NewPeriodicJob(river.PeriodicInterval(time.Hour),
			func() (river.JobArgs, *river.InsertOpts) { return ApplyRetention{}, nil },
			&river.PeriodicJobOpts{RunOnStart: true}))
	}
	if d.Insights != nil {
		river.AddWorker(workers, &generateInsightsWorker{generator: d.Insights})
		periodic = append(periodic, river.NewPeriodicJob(river.PeriodicInterval(time.Hour),
			func() (river.JobArgs, *river.InsertOpts) { return GenerateInsights{}, nil },
			&river.PeriodicJobOpts{RunOnStart: true}))
	}
	cfg := &river.Config{
		Logger:       d.Log,
		Queues:       map[string]river.QueueConfig{river.QueueDefault: {MaxWorkers: 10}},
		Workers:      workers,
		PeriodicJobs: periodic,
	}
	if d.PollInterval > 0 {
		cfg.FetchPollInterval = d.PollInterval
		cfg.FetchCooldown = d.PollInterval / 2
	}
	return river.NewClient(riverpgxv5.New(d.Pool), cfg)
}
