package collector

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"keen/internal/apikeys"
)

type CrawlerConnections struct{ Pool *pgxpool.Pool }

func (h *Handler) botSiteForKey(hash []byte) (*Site, bool) {
	if keys, ok := h.Sites.(interface{ SiteForBotKey([]byte) (*Site, bool) }); ok {
		return keys.SiteForBotKey(hash)
	}
	return h.Sites.SiteForKey(hash)
}

var sdkVersion = regexp.MustCompile(`^[0-9]+\.[0-9]+\.[0-9]+$`)

// Authenticated connectivity metadata, never a synthetic crawler/pageview.
func (h *Handler) botConnection(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("Origin") != "" {
		apiError(w, 403, "browser_request", "SDK diagnostics are server-only.")
		return
	}
	key, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !apikeys.LooksLikeKey(key) {
		apiError(w, 401, "unauthorized", "Send a server ingestion key.")
		return
	}
	hash := apikeys.Hash(h.KeyPepper, key)
	site, ok := h.botSiteForKey(hash)
	if !ok {
		apiError(w, 401, "unauthorized", "Invalid or revoked key.")
		return
	}
	if !h.KeyRate.Allow(string(hash)) {
		apiError(w, 429, "rate_limited", "Slow down and retry.")
		return
	}
	var in struct {
		Host    string `json:"hostname"`
		Site    string `json:"site"`
		Version string `json:"sdk_version"`
		Runtime bool   `json:"runtime"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
	if err != nil {
		apiError(w, 413, "too_large", "Diagnostics are limited to 4 KB.")
		return
	}
	if json.Unmarshal(body, &in) != nil || !sdkVersion.MatchString(in.Version) || len(in.Version) > 30 {
		apiError(w, 422, "invalid_request", "Supply hostname, site and sdk_version.")
		return
	}
	if !site.AllowsHost(in.Host) || in.Site != site.PublicID {
		apiError(w, 403, "host_mismatch", "Site and hostname must match the key.")
		return
	}
	if h.CrawlerConnections == nil {
		apiError(w, 503, "unavailable", "Connection diagnostics unavailable.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	tag, err := h.CrawlerConnections.Pool.Exec(ctx, `INSERT INTO crawler_connections (site_id,key_hash,sdk_version,last_runtime_at)
        SELECT $1,$2,$3,CASE WHEN $4 THEN now() ELSE NULL END WHERE EXISTS (SELECT 1 FROM api_keys WHERE key_hash=$2 AND site_id=$1 AND revoked_at IS NULL)
        ON CONFLICT (site_id,key_hash) DO UPDATE SET last_seen_at=now(),sdk_version=EXCLUDED.sdk_version,
        last_runtime_at=COALESCE(EXCLUDED.last_runtime_at,crawler_connections.last_runtime_at)`, site.ID, hash, in.Version, in.Runtime)
	if err != nil {
		apiError(w, 503, "unavailable", "Could not save connection check.")
		return
	}
	if tag.RowsAffected() == 0 {
		apiError(w, 401, "unauthorized", "Invalid or revoked key.")
		return
	}
	if h.OnKeyUsed != nil {
		h.OnKeyUsed(hash)
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"connected": true, "site": site.PublicID, "hostname": in.Host, "sdk_version": in.Version})
}
