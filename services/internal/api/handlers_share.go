package api

import (
	"context"
	"net/http"

	"keen/internal/auth"
	"keen/internal/billing"
	"keen/internal/httpx"
	"keen/internal/ratelimit"
	"keen/internal/sites"
	"keen/internal/tenant"
)

// Public dashboards: a site owner can share a read-only view of the site's
// stats through a link containing an unguessable token. Anyone with the link
// sees the same aggregated reports as a viewer, minus anything sensitive
// (goals, funnels, AI, settings, exports), and revenue only if the owner
// chose to include it.

type sharedKey struct{}

// sharedLimiter bounds requests per client to public dashboards.
var sharedLimiter = ratelimit.NewMemory(120, 60)

// shared registers a read-only route under /api/v1/share/{token}/…; the
// handler runs with the shared site's scope, as a viewer. revenue routes
// exist only when the owner shares revenue.
func (rt *router) shared(a *API, pattern string, revenue bool, h scopedHandler) {
	rt.add(Route{Method: "GET", Pattern: pattern, Access: Shared}, httpx.Handle(rt.log, func(w http.ResponseWriter, r *http.Request) error {
		if !sharedLimiter.Allow(a.clientKey(r)) {
			return httpx.ErrRateLimited
		}
		site, err := a.sites.ByShareToken(r.Context(), r.PathValue("token"))
		if err != nil {
			return err
		}
		if revenue && !site.ShareRevenue {
			return httpx.ErrNotFound
		}
		// A workspace that no longer has public dashboards stops sharing.
		if a.billing.Require(r.Context(), site.OrgID, billing.Share) != nil {
			return httpx.ErrNotFound
		}
		// Shared links are meant to be public, but not indexed by default.
		w.Header().Set("X-Robots-Tag", "noindex")
		sc := tenant.Scope{OrgID: site.OrgID, SiteID: site.ID, Role: tenant.Viewer}
		r = r.WithContext(context.WithValue(r.Context(), sharedKey{}, site))
		return h(w, r, nil, sc)
	}))
}

// shareInfo: GET /api/v1/share/{token} — what the public page needs to know.
func (a *API) shareInfo(w http.ResponseWriter, r *http.Request, _ *auth.Session, _ tenant.Scope) error {
	site := r.Context().Value(sharedKey{}).(sites.Site)
	domain := ""
	if len(site.Domains) > 0 {
		domain = site.Domains[0]
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"name":     site.Name,
		"domain":   domain,
		"timezone": site.Timezone,
		"currency": site.Currency,
		"revenue":  site.ShareRevenue,
		// Groups smaller than this are hidden (1: nothing is hidden).
		"min_group": site.KThreshold,
	})
	return nil
}

// setShare: PUT /api/v1/sites/{siteID}/share — turn the public dashboard on
// or off, include revenue, or replace the link.
func (a *API) setShare(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	var in sites.ShareInput
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	site, err := a.sites.SetShare(r.Context(), sc, in)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, site)
	return nil
}
