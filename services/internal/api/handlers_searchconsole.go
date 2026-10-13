package api

import (
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	"keen/internal/auth"
	"keen/internal/httpx"
	"keen/internal/searchconsole"
	"keen/internal/tenant"
)

// Google Search Console: a site admin connects their Google account
// (read-only), the dashboard shows the queries and pages that brought people
// to the site. Uses the same Google OAuth client as "Sign in with Google";
// register <public API>/api/v1/search-console/callback as a redirect URI and
// enable the Search Console API in that Google Cloud project.

const gscStateCookie = "keen_gsc"

func (a *API) gscSettings(siteID uuid.UUID, outcome string) string {
	return a.cfg.AppOrigin + "/app/sites/" + siteID.String() + "/settings?tab=integrations&gsc=" + url.QueryEscape(outcome)
}

// gscConnect sends the browser to Google's consent screen.
func (a *API) gscConnect(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	if !a.gsc.Client.Enabled() {
		http.Redirect(w, r, a.gscSettings(sc.SiteID, "unavailable"), http.StatusFound)
		return nil
	}
	state, verifier := randomString(), randomString()
	http.SetCookie(w, &http.Cookie{
		Name: gscStateCookie, Value: sc.SiteID.String() + "." + state + "." + verifier, Path: "/api/v1/search-console/",
		MaxAge: int((10 * time.Minute).Seconds()), HttpOnly: true, Secure: a.cookies.secure, SameSite: http.SameSiteLaxMode,
	})
	http.Redirect(w, r, a.gsc.Client.AuthCodeURL(state, verifier), http.StatusFound)
	return nil
}

// gscCallback stores the grant and picks the property matching the site.
func (a *API) gscCallback(w http.ResponseWriter, r *http.Request, sess *auth.Session) error {
	http.SetCookie(w, &http.Cookie{Name: gscStateCookie, Value: "", Path: "/api/v1/search-console/", MaxAge: -1,
		HttpOnly: true, Secure: a.cookies.secure, SameSite: http.SameSiteLaxMode})
	c, err := r.Cookie(gscStateCookie)
	parts := strings.Split(valueOr(c, err), ".")
	if len(parts) != 3 {
		http.Redirect(w, r, a.cfg.AppOrigin+"/app", http.StatusFound)
		return nil
	}
	siteID, err := uuid.Parse(parts[0])
	if err != nil {
		return httpx.ErrNotFound
	}
	// Re-check: only an admin of this site may connect it.
	sc, err := a.rt.tenants.Site(r.Context(), sess.User.ID, siteID, tenant.Admin)
	if err != nil {
		return err
	}
	q := r.URL.Query()
	fail := func(outcome string) error {
		http.Redirect(w, r, a.gscSettings(siteID, outcome), http.StatusFound)
		return nil
	}
	if q.Get("error") != "" {
		return fail("cancelled")
	}
	if q.Get("state") == "" || q.Get("state") != parts[1] || q.Get("code") == "" {
		return fail("failed")
	}
	refresh, access, err := a.gsc.Client.Exchange(r.Context(), q.Get("code"), parts[2])
	if err != nil {
		a.log.Warn("search console: exchange failed", "err", err)
		return fail("failed")
	}
	props, err := a.gsc.Client.Properties(r.Context(), access)
	if err != nil {
		a.log.Warn("search console: list properties failed", "err", err)
		return fail("failed")
	}
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	property := ""
	for _, d := range site.Domains {
		if property = searchconsole.MatchProperty(props, d); property != "" {
			break
		}
	}
	if err := a.gsc.Save(r.Context(), sc, refresh, property); err != nil {
		return err
	}
	if property == "" {
		return fail("choose")
	}
	return fail("connected")
}

func (a *API) gscStatus(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	st, err := a.gsc.Status(r.Context(), sc, sc.Role.AtLeast(tenant.Admin))
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"available": a.gsc.Client.Enabled(), "status": st})
	return nil
}

func (a *API) gscSetProperty(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	var in struct {
		Property string `json:"property"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	st, err := a.gsc.Status(r.Context(), sc, true)
	if err != nil {
		return err
	}
	if !st.Connected {
		return httpx.ErrNotFound
	}
	if !slices.Contains(st.Properties, in.Property) {
		return httpx.Invalid(map[string]string{"property": "Choose one of your Search Console properties."})
	}
	if err := a.gsc.SetProperty(r.Context(), sc, in.Property); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (a *API) gscDisconnect(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	if err := a.gsc.Delete(r.Context(), sc); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

// statsSearch: the period's Google search queries or pages.
func (a *API) statsSearch(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	dim := r.URL.Query().Get("dim")
	if dim == "" {
		dim = "query"
	}
	if dim != "query" && dim != "page" {
		return httpx.Invalid(map[string]string{"dim": "Use query or page."})
	}
	q, _, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	tz := q.TZ
	if tz == nil {
		tz = time.UTC
	}
	start := q.From.In(tz).Format(time.DateOnly)
	end := q.To.Add(-time.Nanosecond).In(tz).Format(time.DateOnly)
	rep, connected, err := a.gsc.Report(r.Context(), sc, start, end, dim, limitParam(r, 50, 500))
	out := map[string]any{"connected": connected, "start": start, "end": end}
	switch {
	case errors.Is(err, searchconsole.ErrReconnect):
		out["error"] = "reconnect"
	case err != nil:
		a.log.Warn("search console: report failed", "err", err)
		out["error"] = "unavailable"
	default:
		out["totals"], out["rows"] = rep.Totals, rep.Rows
	}
	httpx.JSON(w, http.StatusOK, out)
	return nil
}
