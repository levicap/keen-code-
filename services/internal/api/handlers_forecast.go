package api

import (
	"context"
	"net/http"
	"time"

	"github.com/google/uuid"

	"keen/internal/auth"
	"keen/internal/forecast"
	"keen/internal/httpx"
	"keen/internal/tenant"
)

// forecastSite loads what Forecast Duel needs about the site in scope.
func (a *API) forecastSite(ctx context.Context, sc tenant.Scope) (forecast.Site, bool, error) {
	site, err := a.sites.Get(ctx, sc)
	if err != nil {
		return forecast.Site{}, false, err
	}
	tz, err := time.LoadLocation(site.Timezone)
	if err != nil {
		tz = time.UTC
	}
	revenue, err := a.revenueConnected(ctx, sc.SiteID)
	return forecast.Site{TZ: tz, Currency: site.Currency, K: site.KThreshold}, revenue, err
}

func (a *API) revenueConnected(ctx context.Context, siteID uuid.UUID) (bool, error) {
	var ok bool
	err := a.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM stripe_connections WHERE site_id = $1)
		OR EXISTS (SELECT 1 FROM revenuecat_connections WHERE site_id = $1)`, siteID).Scan(&ok)
	return ok, err
}

// getForecast: this week's duel, last week's result and the leaderboard.
func (a *API) getForecast(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	site, revenue, err := a.forecastSite(r.Context(), sc)
	if err != nil {
		return err
	}
	st, err := a.forecasts.Get(r.Context(), sc, site, revenue)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, st)
	return nil
}

// putForecast: the viewer's prediction for this week (open until Monday ends).
func (a *API) putForecast(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	var in forecast.Numbers
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	site, revenue, err := a.forecastSite(r.Context(), sc)
	if err != nil {
		return err
	}
	if !revenue {
		in.Revenue = nil
	}
	if err := a.forecasts.Put(r.Context(), sc, site, in); err != nil {
		return err
	}
	st, err := a.forecasts.Get(r.Context(), sc, site, revenue)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, st)
	return nil
}
