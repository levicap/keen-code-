package api

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"time"

	"keen/internal/analytics"
	"keen/internal/auth"
	"keen/internal/httpx"
	"keen/internal/privacy"
	"keen/internal/sites"
	"keen/internal/tenant"
)

// writeSafe is the only way analytics results are written to clients: it
// accepts nothing but privacy.Safe values.
func writeSafe[T any](w http.ResponseWriter, v privacy.Safe[T]) error {
	httpx.JSON(w, http.StatusOK, v)
	return nil
}

const maxRangeDays = 400

var errBadPeriod = httpx.NewError(http.StatusBadRequest, "bad_period",
	"Unknown period. Use today, yesterday, 7d, 30d, 90d, 12m or custom with from and to (YYYY-MM-DD).")

// parseQuery reads ?period=…[&from=&to=] and f.<dim> filters. Periods are
// whole days in the site's timezone; returns the query and a sensible chart
// interval.
func parseQuery(r *http.Request, site sites.Site, now time.Time) (analytics.Query, string, error) {
	tz, err := time.LoadLocation(site.Timezone)
	if err != nil {
		tz = time.UTC
	}
	local := now.In(tz)
	today := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, tz)
	q := analytics.Query{TZ: tz, K: site.KThreshold, Filters: analytics.ParseFilters(r.URL.Query())}
	interval := "day"

	switch period := r.URL.Query().Get("period"); period {
	case "today":
		q.From, q.To, interval = today, today.AddDate(0, 0, 1), "hour"
	case "yesterday":
		q.From, q.To, interval = today.AddDate(0, 0, -1), today, "hour"
	case "7d":
		q.From, q.To = today.AddDate(0, 0, -6), today.AddDate(0, 0, 1)
	case "", "30d":
		q.From, q.To = today.AddDate(0, 0, -29), today.AddDate(0, 0, 1)
	case "90d":
		q.From, q.To = today.AddDate(0, 0, -89), today.AddDate(0, 0, 1)
	case "12m":
		q.From, q.To = today.AddDate(-1, 0, 1), today.AddDate(0, 0, 1)
	case "custom":
		from, err1 := time.ParseInLocation(time.DateOnly, r.URL.Query().Get("from"), tz)
		to, err2 := time.ParseInLocation(time.DateOnly, r.URL.Query().Get("to"), tz)
		if err1 != nil || err2 != nil || to.Before(from) || to.Sub(from) > maxRangeDays*24*time.Hour {
			return q, "", errBadPeriod
		}
		q.From, q.To = from, to.AddDate(0, 0, 1)
		if q.To.Sub(q.From) <= 48*time.Hour {
			interval = "hour"
		}
	default:
		return q, "", errBadPeriod
	}
	if i := r.URL.Query().Get("interval"); i == "hour" || i == "day" {
		if i == "hour" && q.To.Sub(q.From) > 31*24*time.Hour {
			return q, "", httpx.NewError(http.StatusBadRequest, "bad_interval", "Hourly data is available for ranges up to 31 days.")
		}
		interval = i
	}
	return q, interval, nil
}

func (a *API) siteQuery(r *http.Request, sc tenant.Scope) (analytics.Query, string, error) {
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return analytics.Query{}, "", err
	}
	return parseQuery(r, site, time.Now())
}

func (a *API) statsOverview(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	q, _, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	res, err := a.analytics.Overview(r.Context(), sc, q)
	if err != nil {
		return err
	}
	return writeSafe(w, res)
}

func (a *API) statsTimeseries(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	q, interval, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	res, err := a.analytics.Timeseries(r.Context(), sc, q, interval)
	if err != nil {
		return err
	}
	return writeSafe(w, privacy.Map(res, func(p []analytics.Point) map[string]any {
		return map[string]any{"interval": interval, "points": p}
	}))
}

func limitParam(r *http.Request, def, max int) int {
	n, err := strconv.Atoi(r.URL.Query().Get("limit"))
	if err != nil || n <= 0 {
		return def
	}
	return min(n, max)
}

func (a *API) statsBreakdown(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	dim := r.PathValue("dim")
	if _, ok := analytics.Dimensions[dim]; !ok {
		return httpx.ErrNotFound
	}
	q, _, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	res, err := a.analytics.Breakdown(r.Context(), sc, q, dim, limitParam(r, 10, 100))
	if err != nil {
		return err
	}
	return writeSafe(w, res)
}

func (a *API) statsPages(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	q, _, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	res, err := a.analytics.Pages(r.Context(), sc, q, limitParam(r, 25, 100))
	if err != nil {
		return err
	}
	return writeSafe(w, res)
}

func (a *API) statsRealtime(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	res, err := a.analytics.Realtime(r.Context(), sc, site.KThreshold, time.Now())
	if err != nil {
		return err
	}
	return writeSafe(w, res)
}

// statsLiveVisits lists the visits active right now, one row each. It is
// only available when the site owner has turned small-group hiding off
// (minimum group size 1); otherwise it reports that it is disabled.
func (a *API) statsLiveVisits(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	if site.KThreshold > 1 {
		httpx.JSON(w, http.StatusOK, map[string]any{"enabled": false, "visits": []any{}})
		return nil
	}
	res, err := a.analytics.LiveVisits(r.Context(), sc, time.Now())
	if err != nil {
		return err
	}
	return writeSafe(w, privacy.Map(res, func(v []analytics.LiveVisit) map[string]any {
		return map[string]any{"enabled": true, "visits": v}
	}))
}

const (
	streamInterval = 5 * time.Second
	// Streams end periodically; the browser reconnects, which re-checks the
	// session and membership.
	streamLifetime = 5 * time.Minute
)

const (
	onlineCheck     = time.Second
	onlineHeartbeat = 15 * time.Second
)

// statsOnlineStream pushes the "online now" count as server-sent events,
// checking every second and sending only when it changes (plus a periodic
// heartbeat), so the number follows visitors within a second or two.
func (a *API) statsOnlineStream(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	rc := http.NewResponseController(w)
	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-cache")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	ctx := r.Context()
	deadline := time.Now().Add(streamLifetime)
	tick := time.NewTicker(onlineCheck)
	defer tick.Stop()
	last, lastSent := int64(-1), time.Time{}
	for {
		n, err := a.analytics.Online(ctx, sc, time.Now())
		if err != nil {
			if ctx.Err() == nil {
				a.log.Error("online stream", "site_id", sc.SiteID, "err", err)
			}
			return nil
		}
		var msg string
		switch {
		case int64(n) != last:
			msg = fmt.Sprintf("event: online\ndata: %d\n\n", n)
			last = int64(n)
		case time.Since(lastSent) >= onlineHeartbeat:
			msg = ": ping\n\n"
		}
		if msg != "" {
			_ = rc.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if _, err := io.WriteString(w, msg); err != nil {
				return nil
			}
			if err := rc.Flush(); err != nil {
				return nil
			}
			lastSent = time.Now()
		}
		select {
		case <-ctx.Done():
			return nil
		case <-tick.C:
			if time.Now().After(deadline) {
				return nil
			}
		}
	}
}

// statsRealtimeStream pushes a realtime snapshot every few seconds as
// server-sent events.
func (a *API) statsRealtimeStream(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	rc := http.NewResponseController(w)
	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	ctx := r.Context()
	deadline := time.Now().Add(streamLifetime)
	tick := time.NewTicker(streamInterval)
	defer tick.Stop()
	for {
		snap, err := a.analytics.Realtime(ctx, sc, site.KThreshold, time.Now())
		if err != nil {
			if ctx.Err() == nil {
				a.log.Error("realtime stream", "site_id", sc.SiteID, "err", err)
			}
			return nil
		}
		b, _ := json.Marshal(snap)
		_ = rc.SetWriteDeadline(time.Now().Add(10 * time.Second))
		if _, err := fmt.Fprintf(w, "event: snapshot\ndata: %s\n\n", b); err != nil {
			return nil
		}
		if err := rc.Flush(); err != nil {
			return nil
		}
		select {
		case <-ctx.Done():
			return nil
		case <-tick.C:
			if time.Now().After(deadline) {
				return nil
			}
		}
	}
}

func (a *API) installStatus(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	res, err := a.analytics.InstallStatus(r.Context(), sc)
	if err != nil {
		return err
	}
	return writeSafe(w, res)
}
