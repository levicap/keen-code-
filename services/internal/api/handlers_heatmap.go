package api

import (
	"net/http"

	"keen/internal/analytics"
	"keen/internal/auth"
	"keen/internal/httpx"
	"keen/internal/privacy"
	"keen/internal/tenant"
)

// heatmapDevice reads ?device=, desktop by default: click positions only
// line up within one kind of layout.
func heatmapDevice(r *http.Request) (string, error) {
	switch d := r.URL.Query().Get("device"); d {
	case "", "desktop":
		return "desktop", nil
	case "mobile", "tablet":
		return d, nil
	default:
		return "", httpx.Invalid(map[string]string{"device": "Choose desktop, tablet or mobile."})
	}
}

// statsHeatmapPages: the most clicked pages, for the heatmap's page picker.
func (a *API) statsHeatmapPages(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	device, err := heatmapDevice(r)
	if err != nil {
		return err
	}
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	q, _, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	res, err := a.analytics.HeatmapPages(r.Context(), sc, q, device, limitParam(r, 25, 100))
	if err != nil {
		return err
	}
	return writeSafe(w, privacy.Map(res, func(p []analytics.HeatPage) map[string]any {
		return map[string]any{"enabled": site.HeatmapsEnabled, "pages": p}
	}))
}

// statsHeatmap: clicks and scroll reach for one page.
func (a *API) statsHeatmap(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	device, err := heatmapDevice(r)
	if err != nil {
		return err
	}
	page := r.URL.Query().Get("page")
	if page == "" || page[0] != '/' || len(page) > 2048 {
		return httpx.Invalid(map[string]string{"page": "Choose a page, starting with /."})
	}
	q, _, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	res, err := a.analytics.Heatmap(r.Context(), sc, q, page, device)
	if err != nil {
		return err
	}
	return writeSafe(w, res)
}
