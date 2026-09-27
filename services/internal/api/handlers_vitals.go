package api

import (
	"net/http"

	"github.com/google/uuid"

	"keen/internal/analytics"
	"keen/internal/auth"
	"keen/internal/goals"
	"keen/internal/httpx"
	"keen/internal/privacy"
	"keen/internal/tenant"
)

func (a *API) statsVitals(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	q, _, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	res, err := a.analytics.VitalsSummary(r.Context(), sc, q)
	if err != nil {
		return err
	}
	return writeSafe(w, privacy.Map(res, func(s analytics.VitalsSummary) map[string]any {
		return map[string]any{"summary": s, "thresholds": analytics.VitalThresholds}
	}))
}

func (a *API) statsVitalsBreakdown(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	dim := r.PathValue("dim")
	if dim != "page" && dim != "device" && dim != "country" {
		return httpx.ErrNotFound
	}
	q, _, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	res, err := a.analytics.VitalsBreakdown(r.Context(), sc, q, dim, limitParam(r, 25, 100))
	if err != nil {
		return err
	}
	return writeSafe(w, res)
}

var errBadMetric = httpx.NewError(http.StatusBadRequest, "bad_metric", "Use metric=lcp, inp, cls, fcp or ttfb.")

// statsVitalsConversion compares conversion across a metric's ratings. The
// conversion is a Stripe purchase unless ?goal=<goal id> selects a goal.
func (a *API) statsVitalsConversion(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	metric := r.URL.Query().Get("metric")
	if metric == "" {
		metric = "lcp"
	}
	if _, ok := analytics.VitalThresholds[metric]; !ok {
		return errBadMetric
	}
	conversion := goals.Matcher{Kind: "purchase"}
	label := "Purchase"
	if id := r.URL.Query().Get("goal"); id != "" {
		gid, err := uuid.Parse(id)
		if err != nil {
			return httpx.ErrNotFound
		}
		list, err := a.goals.Goals(r.Context(), sc)
		if err != nil {
			return err
		}
		found := false
		for _, g := range list {
			if g.ID == gid {
				conversion, label, found = g.Matcher, g.Name, true
			}
		}
		if !found {
			return httpx.ErrNotFound
		}
	}
	q, _, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	res, err := a.analytics.VitalsConversion(r.Context(), sc, q, metric, conversion)
	if err != nil {
		return err
	}
	return writeSafe(w, privacy.Map(res, func(rows []analytics.RatingConversion) map[string]any {
		return map[string]any{"metric": metric, "conversion": label, "ratings": rows}
	}))
}
