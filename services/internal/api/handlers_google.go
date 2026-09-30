package api

import (
	"crypto/rand"
	"encoding/base64"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"keen/internal/auth"
	"keen/internal/httpx"
)

// Sign in with Google. The browser goes API → Google → API → dashboard; the
// session cookie is set on the API origin exactly as a password login does.

const googleStateCookie = "keen_google_oauth"

func (a *API) authProviders(w http.ResponseWriter, r *http.Request) error {
	httpx.JSON(w, http.StatusOK, map[string]bool{"google": a.google.Enabled()})
	return nil
}

func randomString() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func (a *API) googleStart(w http.ResponseWriter, r *http.Request) error {
	if !a.google.Enabled() {
		return httpx.NewError(http.StatusNotFound, "not_configured", "Sign in with Google isn't set up on this server.")
	}
	if !a.auth.AllowClient("google:" + a.clientKey(r)) {
		return httpx.ErrRateLimited
	}
	state, verifier := randomString(), randomString()
	// Lax: sent back on Google's top-level redirect to the callback.
	http.SetCookie(w, &http.Cookie{
		Name: googleStateCookie, Value: state + "." + verifier, Path: "/api/v1/auth/google/",
		MaxAge: int((10 * time.Minute).Seconds()), HttpOnly: true, Secure: a.cookies.secure, SameSite: http.SameSiteLaxMode,
	})
	http.Redirect(w, r, a.google.AuthCodeURL(state, verifier), http.StatusFound)
	return nil
}

func (a *API) googleCallback(w http.ResponseWriter, r *http.Request) error {
	fail := func(reason string) error {
		http.Redirect(w, r, a.cfg.AppOrigin+"/login?error="+url.QueryEscape(reason), http.StatusFound)
		return nil
	}
	http.SetCookie(w, &http.Cookie{Name: googleStateCookie, Value: "", Path: "/api/v1/auth/google/", MaxAge: -1,
		HttpOnly: true, Secure: a.cookies.secure, SameSite: http.SameSiteLaxMode})
	if !a.google.Enabled() {
		return fail("google_unavailable")
	}
	q := r.URL.Query()
	if q.Get("error") != "" {
		return fail("google_cancelled") // the person closed or declined the Google screen
	}
	c, err := r.Cookie(googleStateCookie)
	state, verifier, ok := strings.Cut(valueOr(c, err), ".")
	if !ok || q.Get("state") == "" || q.Get("state") != state || q.Get("code") == "" {
		return fail("google_failed")
	}
	profile, err := a.google.Exchange(r.Context(), q.Get("code"), verifier)
	if err != nil {
		a.log.Warn("google sign-in: exchange failed", "err", err)
		return fail("google_failed")
	}
	token, _, created, err := a.auth.SignInWithGoogle(r.Context(), profile)
	if errors.Is(err, auth.ErrGoogleEmailUnverified) {
		return fail("google_unverified")
	}
	if err != nil {
		a.log.Error("google sign-in failed", "err", err)
		return fail("google_failed")
	}
	a.cookies.set(w, token)
	// A new account lands on /app?welcome=google, so the dashboard can count
	// the sign-up (the Signup event on Keen Analytics' own site).
	dest := "/app"
	if created {
		dest += "?welcome=google"
	}
	http.Redirect(w, r, a.cfg.AppOrigin+dest, http.StatusFound)
	return nil
}

func valueOr(c *http.Cookie, err error) string {
	if err != nil {
		return ""
	}
	return c.Value
}
