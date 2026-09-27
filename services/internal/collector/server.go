package collector

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/ClickHouse/clickhouse-go/v2/lib/driver"
	"github.com/google/uuid"

	"keen/internal/apikeys"
	"keen/internal/attribution"
	"keen/internal/httpx"
)

// SessionEntries finds the entry attributes (source, landing page, …) of a
// session that is no longer in memory, from its stored events.
type SessionEntries interface {
	Entry(ctx context.Context, siteID uuid.UUID, sessionID uint64, since time.Time) (Entry, bool, error)
}

// CHSessionEntries reads session entries from ClickHouse.
type CHSessionEntries struct{ Conn driver.Conn }

func (c CHSessionEntries) Entry(ctx context.Context, siteID uuid.UUID, sessionID uint64, since time.Time) (Entry, bool, error) {
	var e Entry
	err := c.Conn.QueryRow(ctx, `SELECT source, medium, campaign, referrer_domain, landing_page, country, region, device_type, browser, os
		FROM events WHERE site_id = ? AND session_id = ? AND ts >= ? ORDER BY ts LIMIT 1`, siteID, sessionID, since).
		Scan(&e.Source, &e.Medium, &e.Campaign, &e.Referrer, &e.LandingPage, &e.Country, &e.Region, &e.Device, &e.Browser, &e.OS)
	if errors.Is(err, sql.ErrNoRows) {
		return e, false, nil
	}
	return e, err == nil, err
}

type serverEvent struct {
	Name  string         `json:"name"`
	Ref   string         `json:"ref"`
	Path  string         `json:"path"`
	Props map[string]any `json:"props"`
}

func apiError(w http.ResponseWriter, status int, code, msg string) {
	metricDropped.WithLabelValues("server_" + code).Inc()
	httpx.JSON(w, status, map[string]any{"error": map[string]string{"code": code, "message": msg}})
}

// serverEvent accepts a custom event from the site's backend, authenticated
// with a site API key. It joins the visit that produced the ref token (from
// keen.ref() in the browser), so server-side conversions such as
// "trial_started" are attributed like browser events. No IP address or user
// agent is read: the event inherits the visit's attributes.
func (h *Handler) serverEvent(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("Origin") != "" {
		apiError(w, http.StatusForbidden, "browser_request",
			"API keys are secret. Send server-side events from your backend, not from a browser.")
		return
	}
	key, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !apikeys.LooksLikeKey(key) {
		apiError(w, http.StatusUnauthorized, "unauthorized", "Send a site API key as: Authorization: Bearer keen_sk_…")
		return
	}
	hash := apikeys.Hash(h.KeyPepper, key)
	site, ok := h.Sites.SiteForKey(hash)
	if !ok {
		apiError(w, http.StatusUnauthorized, "unauthorized", "This API key is not valid. It may have been revoked.")
		return
	}
	if !h.KeyRate.Allow(string(hash)) {
		apiError(w, http.StatusTooManyRequests, "rate_limited", "Too many events for this key. Slow down and retry.")
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
	if err != nil {
		apiError(w, http.StatusRequestEntityTooLarge, "too_large", "Events are limited to 4 KB.")
		return
	}
	var in serverEvent
	if err := json.Unmarshal(body, &in); err != nil {
		apiError(w, http.StatusBadRequest, "bad_json", "The body must be JSON: {\"name\", \"ref\", \"path\"?, \"props\"?}.")
		return
	}
	name := strings.TrimSpace(in.Name)
	if !validEventName(name) || name == "pageview" {
		apiError(w, http.StatusUnprocessableEntity, "invalid_name",
			"name must be 1–64 letters, digits, spaces or - _ : . and cannot be \"pageview\".")
		return
	}
	now := h.Now().UTC()
	ref, err := attribution.Verify(site.Key, site.ID, in.Ref, now)
	if err != nil {
		apiError(w, http.StatusUnprocessableEntity, "invalid_ref",
			"ref must be a token from keen.ref() on this site, less than 48 hours old.")
		return
	}
	var entry Entry
	if sess, ok := h.Sessions.Lookup(site.ID, ref.VisitorID, ref.SessionID, now); ok {
		entry = sess.Entry
	} else {
		e, found, err := h.Entries.Entry(r.Context(), site.ID, ref.SessionID, now.Add(-attribution.TokenTTL-time.Hour))
		if err != nil {
			h.Log.Error("look up session entry", "err", err)
			apiError(w, http.StatusServiceUnavailable, "unavailable", "Try again shortly.")
			return
		}
		if !found {
			apiError(w, http.StatusUnprocessableEntity, "unknown_visit", "No visit matches this ref (it may be past the site's retention period).")
			return
		}
		entry = e
	}
	path := entry.LandingPage
	if in.Path != "" {
		path = cleanPath(in.Path)
	}
	if !h.Sink.Add(Event{
		SiteID: site.ID, TS: now, ID: uuid.Must(uuid.NewV7()), Name: name,
		VisitorID: ref.VisitorID, SessionID: ref.SessionID, Pathname: path, Props: scrubProps(in.Props), Entry: entry,
	}) {
		apiError(w, http.StatusServiceUnavailable, "unavailable", "Try again shortly.")
		return
	}
	metricAccepted.Inc()
	if h.OnKeyUsed != nil {
		h.OnKeyUsed(hash)
	}
	httpx.JSON(w, http.StatusAccepted, map[string]bool{"accepted": true})
}
