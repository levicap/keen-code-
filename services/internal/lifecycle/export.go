package lifecycle

import (
	"archive/zip"
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"reflect"
	"strconv"
	"time"

	"github.com/ClickHouse/clickhouse-go/v2/lib/driver"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/goals"
	"keen/internal/objstore"
	"keen/internal/sites"
	"keen/internal/tenant"
)

// ExportTTL is how long a finished export can be downloaded.
const ExportTTL = 7 * 24 * time.Hour

// ExportPrefix is where a site's exports live in object storage.
func ExportPrefix(orgID, siteID uuid.UUID) string {
	return "exports/" + orgID.String() + "/" + siteID.String() + "/"
}

// Export is an export request as shown to admins.
type Export struct {
	ID          uuid.UUID  `json:"id"`
	Status      string     `json:"status"`
	SizeBytes   int64      `json:"size_bytes"`
	Error       string     `json:"error,omitempty"`
	CreatedAt   time.Time  `json:"created_at"`
	CompletedAt *time.Time `json:"completed_at"`
	ExpiresAt   *time.Time `json:"expires_at"`
	objectKey   string
}

// Exporter writes a site's data to a zip of CSV and JSON files.
type Exporter struct {
	Pool  *pgxpool.Pool
	CH    driver.Conn
	Store objstore.Store
	Sites *sites.Service
	Goals *goals.Service
	Log   *slog.Logger
	Now   func() time.Time
}

// The export's contents: one CSV per ClickHouse table (raw data within the
// retention window), daily aggregates, and the site's configuration.
var exportQueries = []struct{ File, SQL string }{
	{"events.csv", `SELECT * EXCEPT (site_id) FROM events WHERE site_id = ? ORDER BY ts`},
	{"web_vitals.csv", `SELECT * EXCEPT (site_id) FROM web_vitals WHERE site_id = ? ORDER BY ts`},
	{"clicks.csv", `SELECT * EXCEPT (site_id) FROM clicks WHERE site_id = ? ORDER BY ts`},
	{"bot_requests.csv", `SELECT ts, pathname, crawler, category, verified, sum(requests) AS requests FROM bot_requests WHERE site_id = ? GROUP BY ts, pathname, crawler, category, verified ORDER BY ts`},
	{"daily_stats.csv", `SELECT toDate(hour) AS day, dim, value, uniqMerge(visitors) AS visitors, uniqMerge(sessions) AS sessions,
		sum(pageviews) AS pageviews, sum(events) AS events FROM stats_hourly WHERE site_id = ? GROUP BY day, dim, value ORDER BY day, dim, value`},
	{"revenue_events.csv", `SELECT * EXCEPT (site_id, version) FROM revenue_events FINAL WHERE site_id = ? ORDER BY ts`},
	{"customer_attribution.csv", `SELECT * EXCEPT (site_id, version) FROM customer_attribution FINAL WHERE site_id = ? ORDER BY touched_at`},
	{"subscriptions.csv", `SELECT * EXCEPT (site_id, version) FROM subscriptions FINAL WHERE site_id = ? ORDER BY started_at`},
}

const exportReadme = `Keen Analytics data export
===================

events.csv               Every pageview and custom event still within the raw retention period.
                         visitor_id and session_id are pseudonymous hashes; they cannot be
                         linked back to a person, IP address or device.
web_vitals.csv           Core Web Vitals measurements (milliseconds; CLS is unitless).
clicks.csv               Heatmap clicks: page position in pixels, viewport width and page height.
bot_requests.csv         Separate crawler request counts by minute, path, identity and IP-verification status.
daily_stats.csv          Daily visitors, sessions, pageviews and events per dimension value
                         (dim is empty for site totals). Kept for the aggregate retention period.
revenue_events.csv       Stripe payments and refunds in minor currency units (cents).
                         customer_ref is a keyed hash of the Stripe customer, not the Stripe ID.
customer_attribution.csv The first visit attributed to each paying customer.
subscriptions.csv        Current subscription state and monthly recurring revenue.
site.json                Site settings, domains, goals and funnels.
insights.json            Automated insights and the numbers behind them.

Timestamps are UTC (RFC 3339).
`

// Run builds an export and uploads it.
func (e *Exporter) Run(ctx context.Context, id uuid.UUID) error {
	var orgID, siteID uuid.UUID
	var status string
	err := e.Pool.QueryRow(ctx, `SELECT organization_id, site_id, status FROM exports WHERE id = $1`, id).Scan(&orgID, &siteID, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil // site deleted meanwhile
	}
	if err != nil {
		return err
	}
	if status == "ready" || status == "expired" {
		return nil
	}
	if _, err := e.Pool.Exec(ctx, `UPDATE exports SET status = 'running' WHERE id = $1`, id); err != nil {
		return err
	}

	key := ExportPrefix(orgID, siteID) + id.String() + ".zip"
	size, err := e.build(ctx, tenant.Scope{OrgID: orgID, SiteID: siteID}, key)
	if err != nil {
		_, _ = e.Pool.Exec(ctx, `UPDATE exports SET status = 'failed', error = 'The export could not be created. Try again.' WHERE id = $1`, id)
		return fmt.Errorf("export %s: %w", id, err)
	}
	now := e.Now()
	_, err = e.Pool.Exec(ctx, `UPDATE exports SET status = 'ready', object_key = $2, size_bytes = $3, error = '',
		completed_at = $4, expires_at = $5 WHERE id = $1`, id, key, size, now, now.Add(ExportTTL))
	return err
}

func (e *Exporter) build(ctx context.Context, sc tenant.Scope, key string) (int64, error) {
	tmp, err := os.CreateTemp("", "keen-export-*.zip")
	if err != nil {
		return 0, err
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()

	zw := zip.NewWriter(tmp)
	add := func(name string) (io.Writer, error) {
		return zw.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Deflate, Modified: e.Now()})
	}
	w, err := add("README.txt")
	if err != nil {
		return 0, err
	}
	if _, err := io.WriteString(w, exportReadme); err != nil {
		return 0, err
	}
	for _, q := range exportQueries {
		w, err := add(q.File)
		if err != nil {
			return 0, err
		}
		if err := e.csv(ctx, w, q.SQL, sc.SiteID); err != nil {
			return 0, fmt.Errorf("%s: %w", q.File, err)
		}
	}
	if err := e.siteJSON(ctx, sc, add); err != nil {
		return 0, err
	}
	var insightsJSON []byte
	if err := e.Pool.QueryRow(ctx, `SELECT coalesce(json_agg(i ORDER BY i.period_end), '[]') FROM (
		SELECT kind, severity, title, body, evidence, period_start, period_end, created_at FROM insights WHERE site_id = $1) i`,
		sc.SiteID).Scan(&insightsJSON); err != nil {
		return 0, err
	}
	if w, err = add("insights.json"); err != nil {
		return 0, err
	}
	if _, err := w.Write(insightsJSON); err != nil {
		return 0, err
	}
	if err := zw.Close(); err != nil {
		return 0, err
	}

	size, err := tmp.Seek(0, io.SeekCurrent)
	if err != nil {
		return 0, err
	}
	if _, err := tmp.Seek(0, io.SeekStart); err != nil {
		return 0, err
	}
	return size, e.Store.Put(ctx, key, tmp, size, "application/zip")
}

func (e *Exporter) siteJSON(ctx context.Context, sc tenant.Scope, add func(string) (io.Writer, error)) error {
	site, err := e.Sites.Get(ctx, sc)
	if err != nil {
		return err
	}
	goalList, err := e.Goals.Goals(ctx, sc)
	if err != nil {
		return err
	}
	funnels, err := e.Goals.Funnels(ctx, sc)
	if err != nil {
		return err
	}
	w, err := add("site.json")
	if err != nil {
		return err
	}
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	return enc.Encode(map[string]any{"site": site, "goals": goalList, "funnels": funnels})
}

// csv streams a ClickHouse query as CSV with a header row. The query must
// filter on site_id = ? (bound to the export's site).
func (e *Exporter) csv(ctx context.Context, w io.Writer, sql string, siteID uuid.UUID) error {
	rows, err := e.CH.Query(ctx, sql, siteID)
	if err != nil {
		return err
	}
	defer rows.Close()
	cols := rows.ColumnTypes()
	cw := csv.NewWriter(w)
	header := make([]string, len(cols))
	for i, c := range cols {
		header[i] = c.Name()
	}
	if err := cw.Write(header); err != nil {
		return err
	}
	dest := make([]any, len(cols))
	record := make([]string, len(cols))
	for rows.Next() {
		for i, c := range cols {
			dest[i] = reflect.New(c.ScanType()).Interface()
		}
		if err := rows.Scan(dest...); err != nil {
			return err
		}
		for i, d := range dest {
			record[i] = csvValue(reflect.ValueOf(d).Elem().Interface())
		}
		if err := cw.Write(record); err != nil {
			return err
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	cw.Flush()
	return cw.Error()
}

func csvValue(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case time.Time:
		return x.UTC().Format(time.RFC3339Nano)
	case *time.Time:
		if x == nil {
			return ""
		}
		return x.UTC().Format(time.RFC3339Nano)
	case uuid.UUID:
		return x.String()
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64)
	case float32:
		return strconv.FormatFloat(float64(x), 'f', -1, 32)
	case map[string]string:
		if len(x) == 0 {
			return ""
		}
		b, _ := json.Marshal(x)
		return string(b)
	}
	rv := reflect.ValueOf(v)
	if rv.Kind() == reflect.Pointer {
		if rv.IsNil() {
			return ""
		}
		return csvValue(rv.Elem().Interface())
	}
	return fmt.Sprint(v)
}

// Exports lists a site's recent exports.
func Exports(ctx context.Context, pool *pgxpool.Pool, sc tenant.Scope) ([]Export, error) {
	rows, err := pool.Query(ctx, `SELECT id, status, size_bytes, error, created_at, completed_at, expires_at, object_key
		FROM exports WHERE site_id = $1 AND organization_id = $2 ORDER BY created_at DESC LIMIT 20`, sc.SiteID, sc.OrgID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Export, error) {
		var x Export
		err := r.Scan(&x.ID, &x.Status, &x.SizeBytes, &x.Error, &x.CreatedAt, &x.CompletedAt, &x.ExpiresAt, &x.objectKey)
		return x, err
	})
}

// ErrExportUnavailable is returned for exports that are not ready or have expired.
var ErrExportUnavailable = errors.New("export not available")

// OpenExport returns a ready export's contents.
func OpenExport(ctx context.Context, pool *pgxpool.Pool, store objstore.Store, sc tenant.Scope, id uuid.UUID, now time.Time) (io.ReadCloser, int64, error) {
	var key, status string
	var expires *time.Time
	err := pool.QueryRow(ctx, `SELECT object_key, status, expires_at FROM exports WHERE id = $1 AND site_id = $2 AND organization_id = $3`,
		id, sc.SiteID, sc.OrgID).Scan(&key, &status, &expires)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, 0, ErrExportUnavailable
	}
	if err != nil {
		return nil, 0, err
	}
	if status != "ready" || expires == nil || now.After(*expires) {
		return nil, 0, ErrExportUnavailable
	}
	return store.Get(ctx, key)
}

// ExpireExports deletes export files past their expiry.
func (e *Exporter) ExpireExports(ctx context.Context) (int, error) {
	rows, err := e.Pool.Query(ctx, `SELECT id, object_key FROM exports WHERE status = 'ready' AND expires_at < $1`, e.Now())
	if err != nil {
		return 0, err
	}
	type expired struct {
		ID  uuid.UUID
		Key string
	}
	list, err := pgx.CollectRows(rows, pgx.RowToStructByPos[expired])
	if err != nil {
		return 0, err
	}
	for _, x := range list {
		if err := e.Store.DeletePrefix(ctx, x.Key); err != nil {
			return 0, err
		}
		if _, err := e.Pool.Exec(ctx, `UPDATE exports SET status = 'expired' WHERE id = $1`, x.ID); err != nil {
			return 0, err
		}
	}
	return len(list), nil
}
