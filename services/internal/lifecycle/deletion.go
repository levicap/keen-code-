package lifecycle

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"time"

	"github.com/ClickHouse/clickhouse-go/v2"
	"github.com/ClickHouse/clickhouse-go/v2/lib/driver"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/audit"
	"keen/internal/db"
	"keen/internal/httpx"
	"keen/internal/objstore"
	"keen/internal/revenue"
	"keen/internal/tenant"
)

// Deletion scopes.
const (
	ScopeSiteData = "site_data" // all analytics collected so far; the site and its settings stay
	ScopeSite     = "site"      // the site, its settings and all its data
	ScopeOrg      = "org"       // the organization, its sites and all their data
)

// Begin records a deletion request and immediately hides what is being
// deleted: a deleted site stops accepting events (collectors reload on the
// change) and disappears from the dashboard, as does a deleted organization.
// The caller enqueues the job that does the work in the same transaction.
// An existing unfinished request for the same target is returned instead of
// a new one.
func Begin(ctx context.Context, tx pgx.Tx, scope string, orgID, siteID, userID uuid.UUID) (uuid.UUID, error) {
	var site *uuid.UUID
	if scope != ScopeOrg {
		site = &siteID
	}
	var existing uuid.UUID
	err := tx.QueryRow(ctx, `SELECT id FROM deletion_requests
		WHERE organization_id = $1 AND site_id IS NOT DISTINCT FROM $2 AND scope = $3 AND status <> 'done'`,
		orgID, site, scope).Scan(&existing)
	if err == nil {
		return existing, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, err
	}

	switch scope {
	case ScopeSite:
		if _, err := tx.Exec(ctx, `UPDATE sites SET deleted_at = now() WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL`,
			siteID, orgID); err != nil {
			return uuid.Nil, err
		}
	case ScopeOrg:
		if _, err := tx.Exec(ctx, `UPDATE organizations SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL`, orgID); err != nil {
			return uuid.Nil, err
		}
		if _, err := tx.Exec(ctx, `UPDATE sites SET deleted_at = now() WHERE organization_id = $1 AND deleted_at IS NULL`, orgID); err != nil {
			return uuid.Nil, err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM invitations WHERE organization_id = $1`, orgID); err != nil {
			return uuid.Nil, err
		}
	case ScopeSiteData:
	default:
		return uuid.Nil, fmt.Errorf("unknown deletion scope %q", scope)
	}

	id := uuid.Must(uuid.NewV7())
	if _, err := tx.Exec(ctx, `INSERT INTO deletion_requests (id, organization_id, site_id, scope, requested_by)
		VALUES ($1, $2, $3, $4, $5)`, id, orgID, site, scope, userID); err != nil {
		return uuid.Nil, err
	}
	target, targetID := "site", siteID.String()
	if scope == ScopeOrg {
		target, targetID = "org", orgID.String()
	}
	return id, audit.Record(ctx, tx, audit.Entry{OrgID: orgID, ActorID: userID, Action: "deletion.request", TargetType: target,
		TargetID: targetID, Metadata: map[string]any{"scope": scope, "request_id": id}})
}

// Request is a deletion request and its progress.
type Request struct {
	ID          uuid.UUID  `json:"id"`
	OrgID       uuid.UUID  `json:"organization_id"`
	SiteID      *uuid.UUID `json:"site_id"`
	Scope       string     `json:"scope"`
	Status      string     `json:"status"`
	StepsDone   []string   `json:"steps_done"`
	CreatedAt   time.Time  `json:"created_at"`
	CompletedAt *time.Time `json:"completed_at"`
	requestedBy uuid.UUID
}

// ErrSettling asks the caller to retry later: collectors and writers get a
// moment to stop accepting and flush the site's data before it is purged.
type ErrSettling struct{ Wait time.Duration }

func (e ErrSettling) Error() string { return fmt.Sprintf("deletion settling, retry in %s", e.Wait) }

// Deleter carries out deletion requests. Every step is idempotent and
// recorded, so a retried request resumes where it failed.
type Deleter struct {
	Pool   *pgxpool.Pool
	CH     driver.Conn
	Store  objstore.Store
	Stripe *revenue.Connections
	Log    *slog.Logger
	// Settle is how long to wait after a request before purging (default 30s).
	Settle time.Duration
}

func (d *Deleter) steps(scope string) []string {
	switch scope {
	case ScopeSiteData:
		return []string{"jobs", "clickhouse", "objects", "postgres", "verify"}
	default:
		return []string{"stripe", "jobs", "clickhouse", "objects", "postgres", "verify"}
	}
}

// Run executes a deletion request.
func (d *Deleter) Run(ctx context.Context, id uuid.UUID) error {
	var r Request
	var requestedBy *uuid.UUID
	// The requester may have deleted their account since; audit entries then have no actor.
	err := d.Pool.QueryRow(ctx, `SELECT id, organization_id, site_id, scope, status, steps_done, created_at,
		(SELECT u.id FROM users u WHERE u.id = r.requested_by)
		FROM deletion_requests r WHERE id = $1`, id).
		Scan(&r.ID, &r.OrgID, &r.SiteID, &r.Scope, &r.Status, &r.StepsDone, &r.CreatedAt, &requestedBy)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil // nothing to do
	}
	if err != nil {
		return err
	}
	if requestedBy != nil {
		r.requestedBy = *requestedBy
	}
	if r.Status == "done" {
		return nil
	}
	settle := d.Settle
	if settle == 0 {
		settle = 30 * time.Second
	}
	if wait := settle - time.Since(r.CreatedAt); settle > 0 && wait > 0 {
		return ErrSettling{Wait: wait}
	}
	if _, err := d.Pool.Exec(ctx, `UPDATE deletion_requests SET status = 'running', updated_at = now() WHERE id = $1`, id); err != nil {
		return err
	}

	sites := []uuid.UUID{}
	if r.SiteID != nil {
		sites = append(sites, *r.SiteID)
	} else {
		rows, err := d.Pool.Query(ctx, `SELECT id FROM sites WHERE organization_id = $1`, r.OrgID)
		if err != nil {
			return err
		}
		if sites, err = pgx.CollectRows(rows, pgx.RowTo[uuid.UUID]); err != nil {
			return err
		}
	}

	for _, step := range d.steps(r.Scope) {
		if slices.Contains(r.StepsDone, step) {
			continue
		}
		if err := d.step(ctx, &r, step, sites); err != nil {
			_, _ = d.Pool.Exec(ctx, `UPDATE deletion_requests SET status = 'failed', last_error = $2, updated_at = now() WHERE id = $1`,
				id, step+": "+err.Error())
			return fmt.Errorf("deletion %s step %s: %w", id, step, err)
		}
		if _, err := d.Pool.Exec(ctx, `UPDATE deletion_requests SET steps_done = array_append(steps_done, $2), updated_at = now()
			WHERE id = $1`, id, step); err != nil {
			return err
		}
	}
	_, err = d.Pool.Exec(ctx, `UPDATE deletion_requests SET status = 'done', last_error = '', completed_at = now(), updated_at = now()
		WHERE id = $1`, id)
	if err == nil && d.Log != nil {
		d.Log.Info("deletion completed", "request_id", id, "scope", r.Scope, "sites", len(sites))
	}
	return err
}

func (d *Deleter) step(ctx context.Context, r *Request, step string, sites []uuid.UUID) error {
	switch step {
	case "stripe":
		// Remove the webhook endpoint from the customer's Stripe account and
		// forget the encrypted key.
		for _, s := range sites {
			err := d.Stripe.Disconnect(ctx, tenant.Scope{OrgID: r.OrgID, SiteID: s, UserID: r.requestedBy})
			if err != nil && !errors.Is(err, httpx.ErrNotFound) {
				return err
			}
		}
		return nil

	case "jobs":
		// Queued work for these sites (Stripe events, exports) would otherwise
		// write data back after the purge.
		ids := make([]string, len(sites))
		for i, s := range sites {
			ids[i] = s.String()
		}
		_, err := d.Pool.Exec(ctx, `DELETE FROM river_job
			WHERE state IN ('available', 'pending', 'scheduled', 'retryable') AND args->>'site_id' = ANY($1)`, ids)
		return err

	case "clickhouse":
		if len(sites) == 0 {
			return nil
		}
		// A mutation rewrites the affected parts, so the rows are physically
		// gone when it returns (mutations_sync = 2 waits for all replicas).
		chCtx := clickhouse.Context(ctx, clickhouse.WithSettings(clickhouse.Settings{"mutations_sync": 2}))
		for _, t := range siteTables {
			if err := d.CH.Exec(chCtx, "ALTER TABLE "+t.Name+" DELETE WHERE site_id IN ?", sites); err != nil {
				return fmt.Errorf("%s: %w", t.Name, err)
			}
		}
		return nil

	case "objects":
		if r.Scope == ScopeOrg {
			return d.Store.DeletePrefix(ctx, "exports/"+r.OrgID.String()+"/")
		}
		return d.Store.DeletePrefix(ctx, ExportPrefix(r.OrgID, *r.SiteID))

	case "postgres":
		return db.InTx(ctx, d.Pool, func(tx pgx.Tx) error {
			switch r.Scope {
			case ScopeOrg:
				// Cascades to memberships, invitations, sites, the audit log and
				// everything else under the organization. The deletion request
				// row remains as the record.
				_, err := tx.Exec(ctx, `DELETE FROM organizations WHERE id = $1`, r.OrgID)
				return err
			case ScopeSite:
				if _, err := tx.Exec(ctx, `DELETE FROM sites WHERE id = $1 AND organization_id = $2`, *r.SiteID, r.OrgID); err != nil {
					return err
				}
			case ScopeSiteData:
				for _, q := range []string{
					`DELETE FROM insights WHERE site_id = $1`,
					`DELETE FROM ai_conversations WHERE site_id = $1`,
					`DELETE FROM attribution_links WHERE site_id = $1`,
					`DELETE FROM exports WHERE site_id = $1`,
				} {
					if _, err := tx.Exec(ctx, q, *r.SiteID); err != nil {
						return err
					}
				}
			}
			return audit.Record(ctx, tx, audit.Entry{OrgID: r.OrgID, ActorID: r.requestedBy, Action: "deletion.complete",
				TargetType: "site", TargetID: r.SiteID.String(), Metadata: map[string]any{"scope": r.Scope, "request_id": r.ID}})
		})

	case "verify":
		for _, t := range siteTables {
			var n uint64
			if len(sites) == 0 {
				break
			}
			if err := d.CH.QueryRow(ctx, "SELECT count() FROM "+t.Name+" WHERE site_id IN ?", sites).Scan(&n); err != nil {
				return err
			}
			if n > 0 {
				return fmt.Errorf("%d rows remain in %s", n, t.Name)
			}
		}
		return nil
	}
	return fmt.Errorf("unknown step %q", step)
}

// Requests lists an organization's deletion requests, newest first.
func Requests(ctx context.Context, pool *pgxpool.Pool, orgID uuid.UUID) ([]Request, error) {
	rows, err := pool.Query(ctx, `SELECT id, organization_id, site_id, scope, status, steps_done, created_at, completed_at
		FROM deletion_requests WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 50`, orgID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (Request, error) {
		var r Request
		err := row.Scan(&r.ID, &r.OrgID, &r.SiteID, &r.Scope, &r.Status, &r.StepsDone, &r.CreatedAt, &r.CompletedAt)
		return r, err
	})
}
