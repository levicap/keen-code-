package ch

import (
	"context"
	"testing"

	"github.com/google/uuid"

	"keen/internal/tenant"
)

func mustPanic(t *testing.T, name string, fn func()) {
	t.Helper()
	defer func() {
		if recover() == nil {
			t.Errorf("%s: expected panic", name)
		}
	}()
	fn()
}

func TestScopedGuards(t *testing.T) {
	s := Scoped{siteID: uuid.NewString()}
	ctx := context.Background()

	mustPanic(t, "missing site filter", func() { s.ctx(ctx, "SELECT count() FROM events", nil) })
	mustPanic(t, "subquery without filter", func() {
		s.ctx(ctx, "SELECT count() FROM events WHERE site_id = {site_id:UUID} AND session_id IN (SELECT session_id FROM events)", nil)
	})
	mustPanic(t, "caller-supplied site", func() {
		s.ctx(ctx, "SELECT 1 FROM events WHERE site_id = {site_id:UUID}", Params{"site_id": uuid.NewString()})
	})
	mustPanic(t, "scope without site", func() { For(nil, tenant.Scope{OrgID: uuid.New()}) })

	mustPanic(t, "join without filter", func() {
		s.ctx(ctx, "SELECT 1 FROM events AS e WHERE site_id = {site_id:UUID} JOIN stats_hourly h ON 1", nil)
	})
	// Derived tables do not need their own filter; the inner FROM does.
	s.ctx(ctx, "SELECT count() FROM (SELECT session_id FROM events WHERE site_id = {site_id:UUID} GROUP BY session_id)", nil)
	// A correctly scoped query passes.
	s.ctx(ctx, "SELECT count() FROM events WHERE site_id = {site_id:UUID}", Params{"from": "2026-01-01"})
}
