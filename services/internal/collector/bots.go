package collector

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/netip"
	"strings"
	"time"

	"github.com/ClickHouse/clickhouse-go/v2/lib/driver"
	"github.com/google/uuid"

	"keen/internal/apikeys"
	"keen/internal/botfilter"
)

// BotRequest contains only aggregate dimensions. Addresses and raw headers
// must never be added here: they are discarded before a request is buffered.
type BotRequest struct {
	SiteID                      uuid.UUID
	TS                          time.Time
	Pathname, Crawler, Category string
	Verified                    bool
	Requests                    uint64
}

type BotSink interface{ Add(BotRequest) bool }
type CrawlerVerifier interface {
	Verified(name, address string) bool
}

func NewBotWriter(conn driver.Conn, log *slog.Logger, buffer, maxBatch int, interval time.Duration) *Batcher[BotRequest] {
	return NewBatcher(func(ctx context.Context, batch []BotRequest) error {
		b, err := conn.PrepareBatch(ctx, `INSERT INTO bot_requests (site_id, ts, pathname, crawler, category, verified, requests)`)
		if err != nil {
			return err
		}
		for _, row := range batch {
			var verified uint8
			if row.Verified {
				verified = 1
			}
			if err := b.Append(row.SiteID, row.TS, row.Pathname, row.Crawler, row.Category, verified, row.Requests); err != nil {
				return err
			}
		}
		return b.Send()
	}, log, buffer, maxBatch, interval)
}

func (h *Handler) recordBot(site *Site, path, address string, crawler botfilter.Crawler) bool {
	if h.Bots == nil {
		return true
	}
	verified := h.BotVerifier != nil && h.BotVerifier.Verified(crawler.Name, address)
	return h.Bots.Add(BotRequest{SiteID: site.ID, TS: h.Now().UTC().Truncate(time.Minute),
		Pathname: cleanPath(path), Crawler: crawler.Name, Category: crawler.Category, Verified: verified, Requests: 1})
}

// serverBot receives a forwarded request from a site's trusted backend. Most
// crawlers never execute the JS tracker, so browser events cannot measure them.
func (h *Handler) serverBot(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("Origin") != "" {
		apiError(w, http.StatusForbidden, "browser_request", "Forward crawler requests from your backend only.")
		return
	}
	key, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !apikeys.LooksLikeKey(key) {
		apiError(w, http.StatusUnauthorized, "unauthorized", "Send a site API key.")
		return
	}
	hash := apikeys.Hash(h.KeyPepper, key)
	site, ok := h.Sites.SiteForKey(hash)
	if !ok {
		apiError(w, http.StatusUnauthorized, "unauthorized", "Invalid or revoked API key.")
		return
	}
	if !h.KeyRate.Allow(string(hash)) || !h.SiteRate.Allow(site.ID.String()) {
		apiError(w, http.StatusTooManyRequests, "rate_limited", "Too many requests. Slow down and retry.")
		return
	}
	var in struct {
		Host    string `json:"hostname"`
		Path    string `json:"path"`
		Agent   string `json:"user_agent"`
		Address string `json:"client_ip"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
	if err != nil {
		apiError(w, http.StatusRequestEntityTooLarge, "too_large", "Requests are limited to 4 KB.")
		return
	}
	if json.Unmarshal(body, &in) != nil || len(in.Agent) > 2048 || len(in.Path) > 2048 || !strings.HasPrefix(in.Path, "/") || strings.HasPrefix(in.Path, "//") {
		apiError(w, http.StatusUnprocessableEntity, "invalid_request", "Supply hostname, a page path starting with /, and user_agent.")
		return
	}
	if !site.AllowsHost(in.Host) {
		apiError(w, http.StatusForbidden, "host_mismatch", "This hostname does not belong to this site.")
		return
	}
	if in.Address != "" {
		addr, err := netip.ParseAddr(in.Address)
		if err != nil {
			apiError(w, http.StatusUnprocessableEntity, "invalid_request", "client_ip must be an IP address, without a port.")
			return
		}
		in.Address = addr.Unmap().String()
	}
	crawler, detected := botfilter.Classify(in.Agent)
	if !detected && in.Address != "" && h.DataCenters != nil && h.DataCenters.IsDataCenter(in.Address) {
		crawler = botfilter.Crawler{Name: "Suspected data-center traffic", Category: "suspected"}
		detected = true
	}
	if !detected {
		httpxBotAccepted(w, false)
		return
	}
	if h.Bots == nil || !h.recordBot(site, in.Path, in.Address, crawler) {
		apiError(w, http.StatusServiceUnavailable, "unavailable", "Crawler reporting is unavailable. Retry shortly.")
		return
	}
	if h.OnKeyUsed != nil {
		h.OnKeyUsed(hash)
	}
	httpxBotAccepted(w, true)
}

func httpxBotAccepted(w http.ResponseWriter, recorded bool) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusAccepted)
	_ = json.NewEncoder(w).Encode(map[string]bool{"recorded": recorded})
}
