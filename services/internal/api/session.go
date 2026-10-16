package api

import (
	"context"
	"crypto/subtle"
	"net/http"
	"time"

	"keen/internal/auth"
	"keen/internal/httpx"
)

const sessionCookie = "keen_session"

type cookieConfig struct {
	domain string
	secure bool
	ttl    time.Duration
}

func (c cookieConfig) set(w http.ResponseWriter, token string) {
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: token, Path: "/", Domain: c.domain,
		MaxAge: int(c.ttl.Seconds()), HttpOnly: true, Secure: c.secure, SameSite: http.SameSiteLaxMode,
	})
}

func (c cookieConfig) clear(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: "", Path: "/", Domain: c.domain,
		MaxAge: -1, HttpOnly: true, Secure: c.secure, SameSite: http.SameSiteLaxMode,
	})
}

func isUnsafe(method string) bool {
	return method != http.MethodGet && method != http.MethodHead && method != http.MethodOptions
}

// credentialPaths are the public endpoints that start a new session or
// change credentials without one.
var credentialPaths = map[string]bool{
	"/api/v1/auth/login":           true,
	"/api/v1/auth/signup":          true,
	"/api/v1/auth/signup/complete": true,
	"/api/v1/auth/password/forgot": true,
	"/api/v1/auth/password/reset":  true,
}

var errCSRF = httpx.NewError(http.StatusForbidden, "csrf", "Request blocked by CSRF protection. Reload the page and try again.")

// withSession loads the session from the cookie and enforces CSRF rules on
// state-changing requests:
//   - a present Origin header must be the dashboard origin;
//   - if a session cookie is used, X-CSRF-Token must match the token bound to it.
func (a *API) withSession(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if bearerPath(r.URL.Path) {
			next.ServeHTTP(w, r)
			return
		}
		unsafe := isUnsafe(r.Method)
		if unsafe {
			if origin := r.Header.Get("Origin"); origin != "" && origin != a.cfg.AppOrigin {
				httpx.WriteError(a.log, w, r, errCSRF)
				return
			}
		}
		c, err := r.Cookie(sessionCookie)
		// Signing in, signing up and resetting a password don't act on the
		// current session, so they neither need its CSRF token nor see it.
		// Otherwise a leftover cookie (the token lives only in page memory)
		// would block the login page. The Origin check above still applies.
		if err != nil || c.Value == "" || credentialPaths[r.URL.Path] {
			next.ServeHTTP(w, r)
			return
		}
		sess, err := a.auth.Authenticate(r.Context(), c.Value)
		if err != nil {
			httpx.WriteError(a.log, w, r, err)
			return
		}
		if sess == nil {
			a.cookies.clear(w)
			next.ServeHTTP(w, r)
			return
		}
		if unsafe && subtle.ConstantTimeCompare([]byte(r.Header.Get("X-CSRF-Token")), []byte(sess.CSRFToken)) != 1 {
			httpx.WriteError(a.log, w, r, errCSRF)
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), sessionKey{}, sess)))
	})
}

// clientKey is a keyed hash of the client address for rate limiting. The raw
// address is not retained.
func (a *API) clientKey(r *http.Request) string {
	return a.hasher.Hash(httpx.ClientAddr(r, a.cfg.TrustProxy))
}

// sessionResponse is returned whenever the client obtains or refreshes a session.
type sessionResponse struct {
	User      auth.User `json:"user"`
	CSRFToken string    `json:"csrf_token"`
}
