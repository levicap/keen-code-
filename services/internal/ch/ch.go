// Package ch connects to ClickHouse and runs tenant-scoped analytics queries.
package ch

import (
	"context"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/ClickHouse/clickhouse-go/v2"
	"github.com/ClickHouse/clickhouse-go/v2/lib/driver"

	"keen/internal/tenant"
)

// Open connects using a clickhouse:// DSN and verifies connectivity.
func Open(ctx context.Context, dsn string) (driver.Conn, error) {
	opts, err := clickhouse.ParseDSN(dsn)
	if err != nil {
		return nil, fmt.Errorf("parse clickhouse url: %w", err)
	}
	opts.DialTimeout = 5 * time.Second
	conn, err := clickhouse.Open(opts)
	if err != nil {
		return nil, err
	}
	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := conn.Ping(pingCtx); err != nil {
		conn.Close()
		return nil, fmt.Errorf("connect clickhouse: %w", err)
	}
	return conn, nil
}

// SiteFilter is the predicate every scoped query must contain. The site ID is
// bound as a server-side parameter from the resolved tenant scope; callers
// cannot supply it.
const SiteFilter = "site_id = {site_id:UUID}"

// tableRef matches a FROM or JOIN of a named table (not a subquery).
var tableRef = regexp.MustCompile(`(?i)\b(FROM|JOIN)\s+[a-z_][a-z0-9_.]*`)

// Scoped runs analytics queries for exactly one site.
type Scoped struct {
	conn   driver.Conn
	siteID string
}

// For returns a query runner bound to the scope's site. It panics if the
// scope has no site, which would be a programming error.
func For(conn driver.Conn, sc tenant.Scope) Scoped {
	if sc.SiteID == [16]byte{} {
		panic("ch.For: scope has no site")
	}
	return Scoped{conn: conn, siteID: sc.SiteID.String()}
}

// Params are additional server-side query parameters ({name:Type} in SQL).
type Params map[string]string

func (s Scoped) ctx(ctx context.Context, sql string, p Params) context.Context {
	// Every table reference (FROM/JOIN a table, not a subquery) must be
	// matched by a site filter.
	if strings.Count(sql, SiteFilter) < len(tableRef.FindAllString(sql, -1)) {
		panic("ch: scoped query must filter every FROM by " + SiteFilter + ":\n" + sql)
	}
	params := make(clickhouse.Parameters, len(p)+1)
	for k, v := range p {
		if k == "site_id" {
			panic("ch: site_id is bound from the tenant scope")
		}
		params[k] = v
	}
	params["site_id"] = s.siteID
	return clickhouse.Context(ctx, clickhouse.WithParameters(params))
}

func (s Scoped) Select(ctx context.Context, dest any, sql string, p Params) error {
	return s.conn.Select(s.ctx(ctx, sql, p), dest, sql)
}

func (s Scoped) QueryRow(ctx context.Context, sql string, p Params) driver.Row {
	return s.conn.QueryRow(s.ctx(ctx, sql, p), sql)
}
