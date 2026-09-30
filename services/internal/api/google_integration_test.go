//go:build integration

package api_test

import (
	"encoding/json"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"keen/internal/auth"
)

func TestSignupRequiresTermsAndKeepsCompany(t *testing.T) {
	e := newEnv(t)
	c := e.client()
	r := c.must(http.StatusUnprocessableEntity, "POST", "/api/v1/auth/signup", map[string]any{"email": "dan@example.com"})
	if !strings.Contains(r.Raw, "accepted_terms") {
		t.Fatalf("expected a terms error, got %s", r.Raw)
	}
	// Date of birth is required, and the person must be 18 or older.
	r = c.must(http.StatusUnprocessableEntity, "POST", "/api/v1/auth/signup",
		map[string]any{"email": "dan@example.com", "accepted_terms": true, "birth_date": time.Now().AddDate(-17, 0, 0).Format(time.DateOnly)})
	if !strings.Contains(r.Raw, "birth_date") {
		t.Fatalf("expected an age error, got %s", r.Raw)
	}
	c.must(http.StatusAccepted, "POST", "/api/v1/auth/signup",
		map[string]any{"email": "dan@example.com", "name": "Dan", "company": "Acme Ltd", "accepted_terms": true, "birth_date": "1990-01-15"})
	c.must(http.StatusCreated, "POST", "/api/v1/auth/signup/complete",
		map[string]string{"token": e.lastToken("dan@example.com"), "password": "a long password 1"})
	if me := c.must(http.StatusOK, "GET", "/api/v1/auth/me", nil).Body["user"].(map[string]any); me["company"] != "Acme Ltd" {
		t.Fatalf("company not saved: %v", me)
	}
	orgs := c.must(http.StatusOK, "GET", "/api/v1/orgs", nil).Body["organizations"].([]any)
	if name := orgs[0].(map[string]any)["name"]; name != "Acme Ltd" {
		t.Fatalf("workspace should be named after the company, got %v", name)
	}
	var accepted bool
	if err := e.pool.QueryRow(t.Context(), `SELECT terms_accepted_at IS NOT NULL FROM users WHERE email = 'dan@example.com'`).Scan(&accepted); err != nil || !accepted {
		t.Fatalf("terms acceptance not recorded (%v)", err)
	}
}

// fakeGoogle plays Google's authorization, token and userinfo endpoints.
func fakeGoogle(t *testing.T, profile auth.GoogleProfile) *httptest.Server {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/auth": // "choose an account": straight back with a code
			q := r.URL.Query()
			if q.Get("code_challenge_method") != "S256" || q.Get("code_challenge") == "" {
				t.Errorf("PKCE missing: %v", q)
			}
			http.Redirect(w, r, q.Get("redirect_uri")+"?code=c0de&state="+url.QueryEscape(q.Get("state")), http.StatusFound)
		case "/token":
			_ = r.ParseForm()
			if r.Form.Get("code") != "c0de" || r.Form.Get("code_verifier") == "" || r.Form.Get("client_secret") != "secret" {
				http.Error(w, "bad grant", http.StatusBadRequest)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]string{"access_token": "at"})
		case "/userinfo":
			if r.Header.Get("Authorization") != "Bearer at" {
				http.Error(w, "no", http.StatusUnauthorized)
				return
			}
			_ = json.NewEncoder(w).Encode(profile)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func (e *env) useGoogle(g *httptest.Server) {
	e.api.UseGoogle(&auth.Google{
		ClientID: "id", ClientSecret: "secret", RedirectURL: e.srv.URL + "/api/v1/auth/google/callback",
		AuthURL: g.URL + "/auth", TokenURL: g.URL + "/token", UserInfoURL: g.URL + "/userinfo",
	})
}

// googleSignIn follows the whole redirect chain and returns where the browser
// lands plus a client holding the resulting session cookie.
func (e *env) googleSignIn() (string, *client) {
	c := e.client()
	jar, _ := cookiejar.New(nil)
	var landed string
	c.http = &http.Client{Jar: jar, CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if strings.HasPrefix(req.URL.String(), e.cfg.AppOrigin) { // back at the dashboard: stop
			landed = req.URL.String()
			return http.ErrUseLastResponse
		}
		return nil
	}}
	res, err := c.http.Get(e.srv.URL + "/api/v1/auth/google/start")
	if err != nil {
		e.t.Fatal(err)
	}
	res.Body.Close()
	if landed == "" {
		landed = res.Header.Get("Location")
	}
	return landed, c
}

func TestGoogleSignInCreatesThenLinksAccounts(t *testing.T) {
	e := newEnv(t)
	if r := e.client().must(http.StatusOK, "GET", "/api/v1/auth/providers", nil); r.Body["google"] != false {
		t.Fatalf("google should be off without keys: %s", r.Raw)
	}
	e.client().must(http.StatusNotFound, "GET", "/api/v1/auth/google/start", nil)

	// New account from Google.
	e.useGoogle(fakeGoogle(t, auth.GoogleProfile{Sub: "g-1", Email: "Erin@Example.com", EmailVerified: true, Name: "Erin"}))
	landed, c := e.googleSignIn()
	// A new account is flagged so the dashboard can count the sign-up.
	if landed != e.cfg.AppOrigin+"/app?welcome=google" {
		t.Fatalf("landed on %q", landed)
	}
	me := c.must(http.StatusOK, "GET", "/api/v1/auth/me", nil).Body["user"].(map[string]any)
	if me["email"] != "erin@example.com" || me["name"] != "Erin" {
		t.Fatalf("me = %v", me)
	}
	if n := len(c.must(http.StatusOK, "GET", "/api/v1/orgs", nil).Body["organizations"].([]any)); n != 1 {
		t.Fatalf("new Google account should get a workspace, got %d", n)
	}
	// No password: password login must fail cleanly, not error.
	e.client().must(http.StatusUnauthorized, "POST", "/api/v1/auth/login", map[string]string{"email": "erin@example.com", "password": ""})
	e.client().must(http.StatusUnauthorized, "POST", "/api/v1/auth/login", map[string]string{"email": "erin@example.com", "password": "anything long enough"})

	// Signing in again reuses the account.
	landed2, c2 := e.googleSignIn()
	if landed2 != e.cfg.AppOrigin+"/app" {
		t.Fatalf("returning user landed on %q", landed2)
	}
	if id := c2.must(http.StatusOK, "GET", "/api/v1/auth/me", nil).Body["user"].(map[string]any)["id"]; id != me["id"] {
		t.Fatalf("second sign-in made a new account")
	}

	// An existing password account is linked by its verified email.
	u := e.signup("frank@example.com")
	e.useGoogle(fakeGoogle(t, auth.GoogleProfile{Sub: "g-2", Email: "frank@example.com", EmailVerified: true}))
	landed3, c3 := e.googleSignIn()
	if landed3 != e.cfg.AppOrigin+"/app" {
		t.Fatalf("linked account landed on %q", landed3)
	}
	if id := c3.must(http.StatusOK, "GET", "/api/v1/auth/me", nil).Body["user"].(map[string]any)["id"]; id != u.ID {
		t.Fatalf("existing account not linked")
	}

	// Unverified Google emails are refused.
	e.useGoogle(fakeGoogle(t, auth.GoogleProfile{Sub: "g-3", Email: "gina@example.com", EmailVerified: false}))
	if landed, _ := e.googleSignIn(); !strings.HasSuffix(landed, "/login?error=google_unverified") {
		t.Fatalf("landed on %q", landed)
	}
}
