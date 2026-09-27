// Package db opens database connections and applies migrations.
package db

import (
	"context"
	"database/sql"
	"fmt"
	"io/fs"
	"time"

	_ "github.com/ClickHouse/clickhouse-go/v2" // registers the "clickhouse" database/sql driver
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib" // registers the "pgx" database/sql driver
	"github.com/pressly/goose/v3"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivermigrate"

	"keen/migrations"
)

// OpenPostgres returns a connection pool and verifies connectivity.
func OpenPostgres(ctx context.Context, url string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, fmt.Errorf("parse postgres url: %w", err)
	}
	cfg.MaxConnIdleTime = 5 * time.Minute
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := pool.Ping(pingCtx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("connect postgres: %w", err)
	}
	return pool, nil
}

// InTx runs fn in a transaction, committing on success and rolling back on error.
func InTx(ctx context.Context, pool *pgxpool.Pool, fn func(pgx.Tx) error) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// MigratePostgres applies all pending PostgreSQL migrations, then the River
// job-queue schema.
func MigratePostgres(ctx context.Context, url string) ([]*goose.MigrationResult, error) {
	sqlDB, err := sql.Open("pgx", url)
	if err != nil {
		return nil, err
	}
	defer sqlDB.Close()
	res, err := migrate(ctx, goose.DialectPostgres, sqlDB, migrations.Postgres, "postgres")
	if err != nil {
		return res, err
	}
	pool, err := OpenPostgres(ctx, url)
	if err != nil {
		return res, err
	}
	defer pool.Close()
	migrator, err := rivermigrate.New(riverpgxv5.New(pool), nil)
	if err != nil {
		return res, err
	}
	if _, err := migrator.Migrate(ctx, rivermigrate.DirectionUp, nil); err != nil {
		return res, fmt.Errorf("river migrations: %w", err)
	}
	return res, nil
}

// MigrateClickHouse applies all pending ClickHouse migrations.
func MigrateClickHouse(ctx context.Context, url string) ([]*goose.MigrationResult, error) {
	sqlDB, err := sql.Open("clickhouse", url)
	if err != nil {
		return nil, err
	}
	defer sqlDB.Close()
	return migrate(ctx, goose.DialectClickHouse, sqlDB, migrations.ClickHouse, "clickhouse")
}

func migrate(ctx context.Context, dialect goose.Dialect, sqlDB *sql.DB, fsys fs.FS, dir string) ([]*goose.MigrationResult, error) {
	sub, err := fs.Sub(fsys, dir)
	if err != nil {
		return nil, err
	}
	p, err := goose.NewProvider(dialect, sqlDB, sub)
	if err != nil {
		return nil, err
	}
	return p.Up(ctx)
}
