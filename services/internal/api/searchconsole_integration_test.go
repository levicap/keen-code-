//go:build integration

package api_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"

	"keen/internal/searchconsole"
)

// fakeSearchConsole plays Google's OAuth and Search Console APIs. revoked
// makes the refresh token stop working.
func fakeSearchConsole(t *testing.T, revoked *atomic.Bool) *httptest.Server {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		bearer := r.Header.Get("Authorization")
		switch {
		case r.URL.Path == "/auth":
			q := r.URL.Query()
			if q.Get("scope") != searchconsole.Scope || q.Get("access_type") != "offline" || q.Get("code_challenge") == "" {
				t.Errorf("auth request: %v", q)
			}
			http.Redirect(w, r, q.Get("redirect_uri")+"?code=c0de&state="+url.QueryEscape(q.Get("state")), http.StatusFound)
		case r.URL.Path == "/token":
			_ = r.ParseForm()
			switch {
			case r.Form.Get("grant_type") == "authorization_code" && r.Form.Get("code") == "c0de" && r.Form.Get("code_verifier") != "":
				_ = json.NewEncoder(w).Encode(map[string]any{"access_token": "at", "refresh_token": "rt", "expires_in": 3600})
			case r.Form.Get("grant_type") == "refresh_token" && r.Form.Get("refresh_token") == "rt" && !revoked.Load():
				_ = json.NewEncoder(w).Encode(map[string]any{"access_token": "at", "expires_in": 3600})
			default:
				http.Error(w, `{"error":"invalid_grant"}`, http.StatusBadRequest)
			}
		case bearer != "Bearer at":
			http.Error(w, "unauthorized", http.StatusUnauthorized)
		case r.URL.Path == "/webmasters/v3/sites":
			_ = json.NewEncoder(w).Encode(map[string]any{"siteEntry": []map[string]string{
				{"siteUrl": "https://other.example/", "permissionLevel": "siteFullUser"},
				{"siteUrl": "sc-domain:gsc.example", "permissionLevel": "siteOwner"},
				{"siteUrl": "https://pending.example/", "permissionLevel": "siteUnverifiedUser"},
			}})
		case strings.HasSuffix(r.URL.Path, "/searchAnalytics/query"):
			var body struct {
				StartDate  string   `json:"startDate"`
				Dimensions []string `json:"dimensions"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			if body.StartDate == "" {
				t.Errorf("query without dates")
			}
			if len(body.Dimensions) == 0 {
				_ = json.NewEncoder(w).Encode(map[string]any{"rows": []map[string]any{
					{"clicks": 30, "impressions": 900, "ctr": 0.033, "position": 7.2}}})
				return
			}
			key := map[string]string{"query": "privacy analytics", "page": "https://gsc.example/pricing"}[body.Dimensions[0]]
			_ = json.NewEncoder(w).Encode(map[string]any{"rows": []map[string]any{
				{"keys": []string{key}, "clicks": 21, "impressions": 400, "ctr": 0.0525, "position": 3.4}}})
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestSearchConsole(t *testing.T) {
	e := newEnv(t)
	var revoked atomic.Bool
	g := fakeSearchConsole(t, &revoked)
	e.api.UseSearchConsole(&searchconsole.Client{
		ClientID: "id", ClientSecret: "secret", RedirectURL: e.srv.URL + "/api/v1/search-console/callback",
		AuthURL: g.URL + "/auth", TokenURL: g.URL + "/token", APIBase: g.URL,
	})
	u := e.signup("seo@example.com")
	site := u.createSite("gsc.example")
	base := "/api/v1/sites/" + site["id"].(string)

	st := u.must(http.StatusOK, "GET", base+"/search-console", nil).Body
	if st["available"] != true || st["status"].(map[string]any)["connected"] != false {
		t.Fatalf("before = %v", st)
	}
	if r := u.must(http.StatusOK, "GET", base+"/stats/search?period=30d", nil).Body; r["connected"] != false {
		t.Fatalf("report before connecting = %v", r)
	}

	// Connect: API -> Google -> callback -> back to the dashboard's settings.
	var landed string
	u.http.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		if strings.HasPrefix(req.URL.String(), e.cfg.AppOrigin) {
			landed = req.URL.String()
			return http.ErrUseLastResponse
		}
		return nil
	}
	res, err := u.http.Get(e.srv.URL + base + "/search-console/connect")
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	u.http.CheckRedirect = nil
	if !strings.HasSuffix(landed, "/settings?tab=integrations&gsc=connected") {
		t.Fatalf("landed on %q", landed)
	}

	// The Domain property matching the site was picked; unverified ones aren't offered.
	st = u.must(http.StatusOK, "GET", base+"/search-console", nil).Body["status"].(map[string]any)
	props := st["properties"].([]any)
	if st["connected"] != true || st["property"] != "sc-domain:gsc.example" || len(props) != 2 {
		t.Fatalf("status = %v", st)
	}

	// Report: totals plus rows, by query and by page.
	r := u.must(http.StatusOK, "GET", base+"/stats/search?period=30d", nil).Body
	rows := r["rows"].([]any)
	if r["totals"].(map[string]any)["clicks"].(float64) != 30 || len(rows) != 1 || rows[0].(map[string]any)["key"] != "privacy analytics" {
		t.Fatalf("report = %v", r)
	}
	if p := u.must(http.StatusOK, "GET", base+"/stats/search?period=30d&dim=page", nil).Body["rows"].([]any); p[0].(map[string]any)["key"] != "https://gsc.example/pricing" {
		t.Fatalf("pages = %v", p)
	}
	u.must(http.StatusUnprocessableEntity, "GET", base+"/stats/search?dim=country", nil)

	// Property: only one of the account's own.
	u.must(http.StatusUnprocessableEntity, "PUT", base+"/search-console", map[string]string{"property": "sc-domain:not-mine.com"})
	u.must(http.StatusNoContent, "PUT", base+"/search-console", map[string]string{"property": "https://other.example/"})

	// Another organization can't see or change it.
	other := e.signup("nosy@example.com")
	other.must(http.StatusNotFound, "GET", base+"/search-console", nil)
	other.must(http.StatusNotFound, "GET", base+"/stats/search", nil)
	other.must(http.StatusNotFound, "DELETE", base+"/search-console", nil)

	// A revoked grant asks to reconnect instead of failing.
	revoked.Store(true)
	e.api.UseSearchConsole(&searchconsole.Client{ // fresh client: no cached access token
		ClientID: "id", ClientSecret: "secret", RedirectURL: e.srv.URL + "/api/v1/search-console/callback",
		AuthURL: g.URL + "/auth", TokenURL: g.URL + "/token", APIBase: g.URL,
	})
	if r := u.must(http.StatusOK, "GET", base+"/stats/search?period=7d", nil).Body; r["error"] != "reconnect" {
		t.Fatalf("revoked = %v", r)
	}

	u.must(http.StatusNoContent, "DELETE", base+"/search-console", nil)
	if st := u.must(http.StatusOK, "GET", base+"/search-console", nil).Body["status"].(map[string]any); st["connected"] != false {
		t.Fatalf("after disconnect = %v", st)
	}
}
