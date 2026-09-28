package api

import (
	"net/http"
	"strconv"

	"github.com/google/uuid"

	"keen/internal/analytics"
	"keen/internal/auth"
	"keen/internal/goals"
	"keen/internal/httpx"
	"keen/internal/tenant"
)

// statsGeoFlows: GET /stats/geo-flows?period=…&level=country|region&goal=<id>&min=25
func (a *API) statsGeoFlows(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	q, currency, err := a.revenueQuery(r, sc)
	if err != nil {
		return err
	}
	if len(q.Filters) > maxJourneyFilters {
		return httpx.Invalid(map[string]string{"filters": "Use at most 3 filters."})
	}
	v := r.URL.Query()
	o := analytics.GeoOptions{Region: v.Get("level") == "region"}
	if m := v.Get("min"); m != "" {
		if o.Min, err = strconv.Atoi(m); err != nil || o.Min < 0 || o.Min > 100000 {
			return httpx.Invalid(map[string]string{"min": "Use a whole number."})
		}
	}
	if id := v.Get("goal"); id != "" {
		m, err := a.goalMatcher(r, sc, id)
		if err != nil {
			return err
		}
		o.Goal = m
	}
	res, err := a.analytics.GeoFlows(r.Context(), sc, q, currency, o)
	if err != nil {
		return err
	}
	return writeSafe(w, res)
}

// goalMatcher looks up one of the site's goals by ID.
func (a *API) goalMatcher(r *http.Request, sc tenant.Scope, id string) (*goals.Matcher, error) {
	gid, err := uuid.Parse(id)
	if err != nil {
		return nil, httpx.Invalid(map[string]string{"goal": "Unknown goal."})
	}
	list, err := a.goals.Goals(r.Context(), sc)
	if err != nil {
		return nil, err
	}
	for _, g := range list {
		if g.ID == gid {
			m := g.Matcher
			return &m, nil
		}
	}
	return nil, httpx.Invalid(map[string]string{"goal": "Unknown goal."})
}
