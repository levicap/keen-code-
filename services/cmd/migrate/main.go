// Command migrate applies PostgreSQL and ClickHouse schema migrations.
//
//	go run ./cmd/migrate            # both databases
//	go run ./cmd/migrate postgres   # one database
package main

import (
	"context"
	"fmt"
	"os"

	"github.com/pressly/goose/v3"

	"keen/internal/config"
	"keen/internal/db"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "migrate:", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	target := "all"
	if len(os.Args) > 1 {
		target = os.Args[1]
	}
	ctx := context.Background()

	if target == "all" || target == "postgres" {
		res, err := db.MigratePostgres(ctx, cfg.PostgresURL)
		if err != nil {
			return fmt.Errorf("postgres: %w", err)
		}
		report("postgres", res)
	}
	if target == "all" || target == "clickhouse" {
		res, err := db.MigrateClickHouse(ctx, cfg.ClickHouseURL)
		if err != nil {
			return fmt.Errorf("clickhouse: %w", err)
		}
		report("clickhouse", res)
	}
	return nil
}

func report(name string, res []*goose.MigrationResult) {
	if len(res) == 0 {
		fmt.Printf("%s: up to date\n", name)
		return
	}
	for _, r := range res {
		fmt.Printf("%s: applied %s (%s)\n", name, r.Source.Path, r.Duration)
	}
}
