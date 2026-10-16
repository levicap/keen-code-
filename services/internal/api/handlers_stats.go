package api

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"time"

	"keen/internal/analytics"
	"keen/internal/auth"
	"keen/internal/goals"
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

// parseQuery reads ?period=…[&from=&to=] and filters (see
// analytics.ParseFilters). Periods are whole days in the site's timezone;
// returns the query and a sensible chart interval (or ?interval=).
func parseQuery(r *http.Request, site sites.Site, now time.Time) (analytics.Query, string, error) {
	tz, err := time.LoadLocation(site.Timezone)
	if err != nil {
		tz = time.UTC
	}
	local := now.In(tz)
	today := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, tz)
	q := analytics.Query{TZ: tz, K: site.KThreshold, RawFrom: rawFrom(site, now)}
	fs, err := analytics.ParseFilters(r.URL.Query())
	if err != nil {
		return q, "", httpx.NewError(http.StatusBadRequest, "bad_filter", err.Error())
	}
	q.Filters = fs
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
		from, to, ok := dateRange(r.URL.Query().Get("from"), r.URL.Query().Get("to"), tz)
		if !ok {
			return q, "", errBadPeriod
		}
		q.From, q.To = from, to
		if q.To.Sub(q.From) <= 48*time.Hour {
			interval = "hour"
		}
	default:
		return q, "", errBadPeriod
	}
	if i := r.URL.Query().Get("interval"); i != "" {
		if !slices.Contains(analytics.Intervals, i) {
			return q, "", httpx.NewError(http.StatusBadRequest, "bad_interval", "Unknown interval. Use hour, day, week or month.")
		}
		if i == "hour" && q.To.Sub(q.From) > 31*24*time.Hour {
			return q, "", httpx.NewError(http.StatusBadRequest, "bad_interval", "Hourly data is available for ranges up to 31 days.")
		}
		interval = i
	}
	return q, interval, nil
}

// dateRange parses an inclusive YYYY-MM-DD range into [from, to).
func dateRange(fromS, toS string, tz *time.Location) (time.Time, time.Time, bool) {
	from, err1 := time.ParseInLocation(time.DateOnly, fromS, tz)
	to, err2 := time.ParseInLocation(time.DateOnly, toS, tz)
	if err1 != nil || err2 != nil || to.Before(from) || to.Sub(from) > maxRangeDays*24*time.Hour {
		return time.Time{}, time.Time{}, false
	}
	return from, to.AddDate(0, 0, 1), true
}

// rawFrom is where the site's raw events start: older data has been
// deleted, and only hourly aggregates remain.
func rawFrom(site sites.Site, now time.Time) time.Time {
	if site.RawRetentionDays <= 0 {
		return time.Time{}
	}
	return now.AddDate(0, 0, -site.RawRetentionDays)
}

var errBadCompare = httpx.NewError(http.StatusBadRequest, "bad_compare",
	"Unknown comparison. Use compare=previous, year, or custom with compare_from and compare_to (YYYY-MM-DD).")

// Comparison describes the period a report is compared with.
type Comparison struct {
	Mode string `json:"mode"` // previous | year | custom
	From string `json:"from"` // first day
	To   string `json:"to"`   // last day, inclusive
	// Available is false when the comparison period is older than the raw
	// events and the filters need them; its numbers are then left out.
	Available bool   `json:"available"`
	Note      string `json:"note,omitempty"`
}

// parseCompare reads ?compare=previous|year|custom[&compare_from=&compare_to=].
// It returns nil when no comparison was asked for.
func parseCompare(v url.Values, q analytics.Query) (*analytics.Query, *Comparison, error) {
	var cmp analytics.Query
	mode := v.Get("compare")
	switch mode {
	case "", "none":
		return nil, nil, nil
	case "previous":
		cmp = q.Previous()
	case "year":
		cmp = q.YearBefore()
	case "custom":
		from, to, ok := dateRange(v.Get("compare_from"), v.Get("compare_to"), q.TZ)
		if !ok {
			return nil, nil, errBadCompare
		}
		cmp = q.Between(from, to)
	default:
		return nil, nil, errBadCompare
	}
	return &cmp, describeComparison(mode, cmp), nil
}

func describeComparison(mode string, cmp analytics.Query) *Comparison {
	day := func(t time.Time) string { return t.In(cmp.TZ).Format(time.DateOnly) }
	c := &Comparison{Mode: mode, From: day(cmp.From), To: day(cmp.To.Add(-time.Nanosecond)), Available: !cmp.NeedsRawData()}
	if !c.Available {
		c.Note = "This period is older than the site's raw data retention, which these filters need. Only unfiltered numbers, or a single \"is\" filter, are kept longer."
	}
	return c
}

// resolveGoals loads the goals that goal filters refer to.
func (a *API) resolveGoals(ctx context.Context, sc tenant.Scope, q *analytics.Query) error {
	ids := q.Filters.GoalIDs()
	if len(ids) == 0 {
		return nil
	}
	list, err := a.goals.Goals(ctx, sc)
	if err != nil {
		return err
	}
	q.Goals = map[string]goals.Matcher{}
	for _, g := range list {
		q.Goals[g.ID.String()] = g.Matcher
	}
	for _, id := range ids {
		if _, ok := q.Goals[id]; !ok {
			return httpx.NewError(http.StatusBadRequest, "bad_filter", "Unknown goal "+strconv.Quote(id)+" in the goal filter.")
		}
	}
	return nil
}

// querySite parses the request's query for a site and resolves its goal filters.
func (a *API) querySite(r *http.Request, sc tenant.Scope, site sites.Site) (analytics.Query, string, error) {
	q, interval, err := parseQuery(r, site, time.Now())
	if err != nil {
		return q, interval, err
	}
	return q, interval, a.resolveGoals(r.Context(), sc, &q)
}

func (a *API) siteQuery(r *http.Request, sc tenant.Scope) (analytics.Query, string, error) {
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return analytics.Query{}, "", err
	}
	return a.querySite(r, sc, site)
}

func (a *API) statsOverview(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	q, _, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	cmp, info, err := parseCompare(r.URL.Query(), q)
	if err != nil {
		return err
	}
	if cmp == nil {
		p := q.Previous()
		cmp, info = &p, describeComparison("previous", p)
	}
	res, err := a.analytics.OverviewVs(r.Context(), sc, q, *cmp)
	if err != nil {
		return err
	}
	return writeSafe(w, privacy.Map(res, func(o analytics.Overview) map[string]any {
		// previous stays an object for older clients; check compare.available.
		return map[string]any{"current": o.Current, "previous": o.Previous, "compare": info}
	}))
}

func (a *API) statsTimeseries(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	q, interval, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	cmp, info, err := parseCompare(r.URL.Query(), q)
	if err != nil {
		return err
	}
	res, err := a.analytics.Timeseries(r.Context(), sc, q, interval)
	if err != nil {
		return err
	}
	prev := privacy.Unsegmented([]analytics.Point(nil))
	if cmp != nil && info.Available {
		if prev, err = a.analytics.Timeseries(r.Context(), sc, *cmp, interval); err != nil {
			return err
		}
	}
	return writeSafe(w, privacy.Join(res, prev, func(p, cp []analytics.Point) map[string]any {
		out := map[string]any{"interval": interval, "points": p}
		if info != nil {
			// Comparison points line up with points by position.
			out["compare"], out["compare_points"] = info, cp
		}
		return out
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
	if !analytics.IsBreakdownDim(dim) {
		return httpx.ErrNotFound
	}
	q, _, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	cmp, info, err := parseCompare(r.URL.Query(), q)
	if err != nil {
		return err
	}
	res, err := a.analytics.Breakdown(r.Context(), sc, q, dim, limitParam(r, 10, 100))
	if err != nil {
		return err
	}
	if cmp == nil {
		return writeSafe(w, res)
	}
	prev := privacy.Unsegmented(privacy.BreakdownResult[analytics.Row]{})
	if info.Available {
		if prev, err = a.analytics.Breakdown(r.Context(), sc, *cmp, dim, 0); err != nil {
			return err
		}
	}
	return writeSafe(w, privacy.Map(analytics.CompareBreakdowns(res, prev), func(b privacy.BreakdownResult[analytics.CompareRow]) comparedBreakdown {
		return comparedBreakdown{BreakdownResult: b, Compare: info}
	}))
}

type comparedBreakdown struct {
	privacy.BreakdownResult[analytics.CompareRow]
	Compare *Comparison `json:"compare"`
}

// statsHourly: GET /stats/hourly — visitors per hour of each weekday.
func (a *API) statsHourly(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	q, _, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	res, err := a.analytics.HourlyHeatmap(r.Context(), sc, q)
	if err != nil {
		return err
	}
	return writeSafe(w, privacy.Map(res, func(c []analytics.HourCell) map[string]any {
		return map[string]any{"timezone": q.TZ.String(), "cells": c}
	}))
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
