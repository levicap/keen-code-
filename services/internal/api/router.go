package api

import (
	"context"
	"log/slog"
	"net/http"

	"github.com/google/uuid"

	"keen/internal/auth"
	"keen/internal/httpx"
	"keen/internal/tenant"
)

// Access describes how a route is protected. Every route must declare one;
// the cross-tenant test suite iterates Routes() and attacks every Org and
// Site route with a foreign user's session.
type Access int

const (
	Public  Access = iota // no session required (may use one if present)
	Authed                // any signed-in user; must not take org/site IDs
	Org                   // path has {orgID}; caller must be a member
	Site                  // path has {siteID}; caller must be a member of its org
	Webhook               // no session; the request must carry a valid third-party signature
	Shared                // no session; path has {token}, a site's public dashboard link (read-only)
)

type Route struct {
	Method  string
	Pattern string
	Access  Access
	MinRole tenant.Role
}

type (
	authedHandler func(w http.ResponseWriter, r *http.Request, sess *auth.Session) error
	scopedHandler func(w http.ResponseWriter, r *http.Request, sess *auth.Session, sc tenant.Scope) error
)

type router struct {
	mux     *http.ServeMux
	log     *slog.Logger
	tenants *tenant.Resolver
	routes  []Route
}

func (rt *router) add(route Route, h http.Handler) {
	rt.routes = append(rt.routes, route)
	rt.mux.Handle(route.Method+" "+route.Pattern, httpx.Measure(route.Pattern, h))
}

func (rt *router) public(method, pattern string, h httpx.HandlerFunc) {
	rt.add(Route{Method: method, Pattern: pattern, Access: Public}, httpx.Handle(rt.log, h))
}

// webhook registers a signature-authenticated endpoint. The handler must
// verify the signature before acting on anything in the request.
func (rt *router) webhook(method, pattern string, h httpx.HandlerFunc) {
	rt.add(Route{Method: method, Pattern: pattern, Access: Webhook}, httpx.Handle(rt.log, h))
}

func (rt *router) authed(method, pattern string, h authedHandler) {
	rt.add(Route{Method: method, Pattern: pattern, Access: Authed}, httpx.Handle(rt.log, func(w http.ResponseWriter, r *http.Request) error {
		sess := sessionFrom(r.Context())
		if sess == nil {
			return httpx.ErrUnauthorized
		}
		return h(w, r, sess)
	}))
}

func (rt *router) org(method, pattern string, min tenant.Role, h scopedHandler) {
	rt.add(Route{Method: method, Pattern: pattern, Access: Org, MinRole: min}, httpx.Handle(rt.log, func(w http.ResponseWriter, r *http.Request) error {
		sess := sessionFrom(r.Context())
		if sess == nil {
			return httpx.ErrUnauthorized
		}
		orgID, err := uuid.Parse(r.PathValue("orgID"))
		if err != nil {
			return httpx.ErrNotFound
		}
		sc, err := rt.tenants.Org(r.Context(), sess.User.ID, orgID, min)
		if err != nil {
			return err
		}
		return h(w, r, sess, sc)
	}))
}

func (rt *router) site(method, pattern string, min tenant.Role, h scopedHandler) {
	rt.add(Route{Method: method, Pattern: pattern, Access: Site, MinRole: min}, httpx.Handle(rt.log, func(w http.ResponseWriter, r *http.Request) error {
		sess := sessionFrom(r.Context())
		if sess == nil {
			return httpx.ErrUnauthorized
		}
		siteID, err := uuid.Parse(r.PathValue("siteID"))
		if err != nil {
			return httpx.ErrNotFound
		}
		sc, err := rt.tenants.Site(r.Context(), sess.User.ID, siteID, min)
		if err != nil {
			return err
		}
		return h(w, r, sess, sc)
	}))
}

type sessionKey struct{}

func sessionFrom(ctx context.Context) *auth.Session {
	s, _ := ctx.Value(sessionKey{}).(*auth.Session)
	return s
}

func pathUUID(r *http.Request, name string) (uuid.UUID, error) {
	id, err := uuid.Parse(r.PathValue(name))
	if err != nil {
		return uuid.Nil, httpx.ErrNotFound
	}
	return id, nil
}
