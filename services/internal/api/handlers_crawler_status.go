package api

import (
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"keen/internal/auth"
	"keen/internal/httpx"
	"keen/internal/tenant"
)

func (a *API) crawlerStatus(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	var last time.Time
	var version string
	var runtimeAt *time.Time
	err := a.pool.QueryRow(r.Context(), `SELECT c.last_seen_at,c.sdk_version,c.last_runtime_at FROM crawler_connections c
        JOIN api_keys k ON k.key_hash=c.key_hash AND k.site_id=c.site_id AND k.revoked_at IS NULL
        WHERE c.site_id=$1 ORDER BY c.last_runtime_at DESC NULLS LAST,c.last_seen_at DESC LIMIT 1`, sc.SiteID).Scan(&last, &version, &runtimeAt)
	state := "not_connected"
	var lastCheck *time.Time
	if err == nil {
		lastCheck = &last
		state = "configured"
		if runtimeAt != nil {
			state = "connected"
			if time.Since(*runtimeAt) > 15*time.Minute {
				state = "idle"
			}
		}
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	// Connection checks aren't traffic. Keep the two signals separate.
	w.Header().Set("Cache-Control", "no-store")
	httpx.JSON(w, http.StatusOK, map[string]any{"status": state, "last_check_at": lastCheck, "last_runtime_at": runtimeAt, "sdk_version": version,
		"coverage":                     "Next.js page requests reaching the installed middleware/proxy; upstream CDN cache hits are not guaranteed.",
		"browser_tracking_independent": true})
	return nil
}
