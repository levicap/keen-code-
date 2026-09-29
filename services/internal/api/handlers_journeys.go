package api

import (
	"net/http"
	"strconv"

	"keen/internal/analytics"
	"keen/internal/auth"
	"keen/internal/goals"
	"keen/internal/httpx"
	"keen/internal/tenant"
)

// maxJourneyFilters bounds how narrowly journeys can be sliced; each result
// group still needs k visits.
const maxJourneyFilters = 3

// statsJourneys: GET /stats/journeys?period=…&anchor_kind=page&anchor=/pricing
// &direction=after&depth=3&goal=<goal id>&outcome=all|converted|not_converted
func (a *API) statsJourneys(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	q, _, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	if len(q.Filters) > maxJourneyFilters {
		return httpx.Invalid(map[string]string{"filters": "Use at most 3 filters for journeys."})
	}
	v := r.URL.Query()
	o := analytics.JourneyOptions{Direction: v.Get("direction"), Outcome: v.Get("outcome")}
	o.Depth, _ = strconv.Atoi(v.Get("depth"))
	if kind := v.Get("anchor_kind"); kind != "" {
		if kind == "scroll" {
			return httpx.Invalid(map[string]string{"anchor": "Start from a page, an event or a purchase."})
		}
		m := goals.Matcher{Kind: kind, Match: v.Get("anchor")}
		if msg := m.Validate(); msg != "" {
			return httpx.Invalid(map[string]string{"anchor": msg})
		}
		o.Anchor = &m
	}
	if id := v.Get("goal"); id != "" {
		if o.Goal, err = a.goalMatcher(r, sc, id); err != nil {
			return err
		}
	}
	res, err := a.analytics.Journeys(r.Context(), sc, q, o)
	if err != nil {
		return err
	}
	return writeSafe(w, res)
}
