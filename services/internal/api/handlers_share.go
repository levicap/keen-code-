package api

import (
	"context"
	"net/http"

	"keen/internal/auth"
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

// PublicMinK is the smallest group a public dashboard may show, whatever the
// site's own setting: a link can travel anywhere, so single visitors must
// never be visible through it.
const PublicMinK = 5

type sharedKey struct{}

// effectiveK is the site's minimum group size, raised to PublicMinK on
// public dashboards.
func effectiveK(r *http.Request, site sites.Site) int {
	if _, ok := r.Context().Value(sharedKey{}).(sites.Site); ok {
		return max(site.KThreshold, PublicMinK)
	}
	return site.KThreshold
}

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
