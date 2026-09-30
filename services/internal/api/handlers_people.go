package api

import (
	"net/http"
	"time"

	"keen/internal/analytics"
	"keen/internal/auth"
	"keen/internal/httpx"
	"keen/internal/privacy"
	"keen/internal/tenant"
)

// statsGoalSeries: daily visitors per goal (aggregate, thresholded).
func (a *API) statsGoalSeries(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	q, _, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	list, err := a.goals.Goals(r.Context(), sc)
	if err != nil {
		return err
	}
	res, err := a.analytics.GoalSeries(r.Context(), sc, q, list)
	if err != nil {
		return err
	}
	return writeSafe(w, privacy.Map(res, func(g []analytics.GoalSeries) map[string]any {
		return map[string]any{"goals": g}
	}))
}

// peopleQuery parses the period for the per-visitor reports. ok is false
// (and a disabled response is written) unless the site owner turned
// small-group hiding off: these reports describe single people.
func (a *API) peopleQuery(w http.ResponseWriter, r *http.Request, sc tenant.Scope) (q analytics.Query, currency string, ok bool, err error) {
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return q, "", false, err
	}
	if site.KThreshold > 1 {
		httpx.JSON(w, http.StatusOK, map[string]any{"enabled": false})
		return q, "", false, nil
	}
	q, _, err = parseQuery(r, site, time.Now())
	return q, site.Currency, err == nil, err
}

// statsPeople: the period's visitors, one row each.
func (a *API) statsPeople(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	q, currency, ok, err := a.peopleQuery(w, r, sc)
	if !ok || err != nil {
		return err
	}
	res, err := a.analytics.People(r.Context(), sc, q, currency)
	if err != nil {
		return err
	}
	return writeSafe(w, privacy.Map(res, func(p []analytics.Person) map[string]any {
		return map[string]any{"enabled": true, "currency": currency, "people": p}
	}))
}

// statsGoalConverters: the period's visitors who reached a goal.
func (a *API) statsGoalConverters(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	id, err := pathUUID(r, "goalID")
	if err != nil {
		return err
	}
	q, currency, ok, err := a.peopleQuery(w, r, sc)
	if !ok || err != nil {
		return err
	}
	list, err := a.goals.Goals(r.Context(), sc)
	if err != nil {
		return err
	}
	for _, g := range list {
		if g.ID != id {
			continue
		}
		res, err := a.analytics.Converters(r.Context(), sc, q, g, currency)
		if err != nil {
			return err
		}
		return writeSafe(w, privacy.Map(res, func(p []analytics.Person) map[string]any {
			return map[string]any{"enabled": true, "currency": currency, "people": p}
		}))
	}
	return httpx.ErrNotFound
}

// statsPersonTimeline: one visitor's events in the period.
func (a *API) statsPersonTimeline(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	visitor, valid := analytics.ParsePersonKey(r.PathValue("key"))
	if !valid {
		return httpx.ErrNotFound
	}
	q, currency, ok, err := a.peopleQuery(w, r, sc)
	if !ok || err != nil {
		return err
	}
	res, err := a.analytics.Timeline(r.Context(), sc, q, visitor, currency)
	if err != nil {
		return err
	}
	var missing bool
	out := privacy.Map(res, func(t *analytics.Timeline) map[string]any {
		missing = t == nil
		return map[string]any{"enabled": true, "currency": currency, "timeline": t}
	})
	if missing {
		return httpx.ErrNotFound
	}
	return writeSafe(w, out)
}
