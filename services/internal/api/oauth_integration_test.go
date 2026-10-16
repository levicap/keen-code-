//go:build integration

package api_test

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
)

const redirectURI = "https://claude.ai/api/mcp/auth_callback"

func pkce(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func (e *env) postForm(path string, form url.Values) (int, map[string]any) {
	e.t.Helper()
	res, err := http.PostForm(e.srv.URL+path, form)
	if err != nil {
		e.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	var out map[string]any
	_ = json.Unmarshal(raw, &out)
	return res.StatusCode, out
}

func (e *env) getJSON(path string) (int, map[string]any, http.Header) {
	e.t.Helper()
	res, err := http.Get(e.srv.URL + path)
	if err != nil {
		e.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	var out map[string]any
	_ = json.Unmarshal(raw, &out)
	return res.StatusCode, out, res.Header
}

// authorize runs the consent step as u and returns the code.
func authorize(t *testing.T, u *user, clientID, scope, verifier string, allowWrite bool) string {
	t.Helper()
	q := url.Values{"response_type": {"code"}, "client_id": {clientID}, "redirect_uri": {redirectURI},
		"code_challenge": {pkce(verifier)}, "code_challenge_method": {"S256"}, "scope": {scope}, "state": {"st-1"},
		"resource": {u.e.cfg.PublicAPIURL + "/api/v1/mcp"}}
	info := u.must(http.StatusOK, "GET", "/api/v1/oauth/authorize?"+q.Encode(), nil).Body
	if info["client"].(map[string]any)["name"] != "Claude" || info["client"].(map[string]any)["redirect_host"] != "claude.ai" {
		t.Fatalf("consent info = %v", info)
	}
	out := u.must(http.StatusOK, "POST", "/api/v1/oauth/authorize", map[string]any{
		"query": q.Encode(), "organization_id": u.OrgID, "approve": true, "allow_write": allowWrite}).Body
	to, err := url.Parse(out["redirect_to"].(string))
	if err != nil || !strings.HasPrefix(to.String(), redirectURI+"?") || to.Query().Get("state") != "st-1" || to.Query().Get("code") == "" {
		t.Fatalf("redirect = %v", out)
	}
	return to.Query().Get("code")
}

func TestOAuthAndMCPTools(t *testing.T) {
	e := newEnv(t)
	owner := e.signup("oauth-owner@example.com")
	site := owner.createSite("oauth.example")
	siteID := site["id"].(string)
	other := e.signup("oauth-other@example.com")
	otherSite := other.createSite("other.example")

	// Discovery.
	code, meta, _ := e.getJSON("/.well-known/oauth-protected-resource")
	if code != 200 || meta["resource"] != e.cfg.PublicAPIURL+"/api/v1/mcp" {
		t.Fatalf("protected resource metadata: %d %v", code, meta)
	}
	_, as, _ := e.getJSON("/.well-known/oauth-authorization-server")
	if as["authorization_endpoint"] != e.cfg.AppOrigin+"/oauth/authorize" || as["code_challenge_methods_supported"].([]any)[0] != "S256" {
		t.Fatalf("authorization server metadata = %v", as)
	}
	req, _ := http.NewRequest("POST", e.srv.URL+"/api/v1/mcp", strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"initialize"}`))
	res, _ := http.DefaultClient.Do(req)
	res.Body.Close()
	if res.StatusCode != 401 || !strings.Contains(res.Header.Get("WWW-Authenticate"), "resource_metadata=") {
		t.Fatalf("unauthenticated MCP: %d %q", res.StatusCode, res.Header.Get("WWW-Authenticate"))
	}

	// Registration.
	reg := e.client().must(http.StatusCreated, "POST", "/api/v1/oauth/register", map[string]any{
		"client_name": "Claude", "redirect_uris": []string{redirectURI}, "token_endpoint_auth_method": "none"}).Body
	clientID := reg["client_id"].(string)
	e.client().must(http.StatusBadRequest, "POST", "/api/v1/oauth/register", map[string]any{"redirect_uris": []string{"http://evil.example/cb"}})

	// Bad requests: unknown redirect URI never redirects; missing PKCE does.
	bad := url.Values{"response_type": {"code"}, "client_id": {clientID}, "redirect_uri": {"https://evil.example/cb"},
		"code_challenge": {pkce(strings.Repeat("v", 50))}, "code_challenge_method": {"S256"}}
	if r := owner.do("GET", "/api/v1/oauth/authorize?"+bad.Encode(), nil); r.Status != 400 || r.Body["redirect_to"] != nil {
		t.Fatalf("unregistered redirect: %d %v", r.Status, r.Body)
	}
	noPKCE := url.Values{"response_type": {"code"}, "client_id": {clientID}, "redirect_uri": {redirectURI}, "state": {"s"}}
	r := owner.must(http.StatusOK, "GET", "/api/v1/oauth/authorize?"+noPKCE.Encode(), nil).Body
	if !strings.Contains(r["redirect_to"].(string), "error=invalid_request") {
		t.Fatalf("missing PKCE = %v", r)
	}
	e.client().must(http.StatusUnauthorized, "GET", "/api/v1/oauth/authorize?"+noPKCE.Encode(), nil)

	// Consent and token exchange.
	verifier := strings.Repeat("a1b2c3d4", 6)
	authCode := authorize(t, owner, clientID, "read write", verifier, true)
	exchange := func(code, verifier string) (int, map[string]any) {
		return e.postForm("/api/v1/oauth/token", url.Values{"grant_type": {"authorization_code"}, "code": {code},
			"client_id": {clientID}, "redirect_uri": {redirectURI}, "code_verifier": {verifier}, "resource": {e.cfg.PublicAPIURL + "/api/v1/mcp"}})
	}
	if status, out := exchange(authCode, strings.Repeat("x", 48)); status != 400 || out["error"] != "invalid_grant" {
		t.Fatalf("wrong verifier: %d %v", status, out)
	}
	status, tok := exchange(authCode, verifier)
	if status != 200 || tok["token_type"] != "Bearer" || tok["scope"] != "read write" {
		t.Fatalf("exchange: %d %v", status, tok)
	}
	access := tok["access_token"].(string)

	call := func(token, name string, args map[string]any) map[string]any {
		t.Helper()
		_, r := e.mcpCall(token, map[string]any{"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": map[string]any{"name": name, "arguments": args}})
		res, ok := r["result"].(map[string]any)
		if !ok {
			t.Fatalf("%s: %v", name, r)
		}
		return res
	}
	content := func(res map[string]any) map[string]any {
		t.Helper()
		if res["isError"] == true {
			t.Fatalf("tool error: %v", res["content"])
		}
		return res["structuredContent"].(map[string]any)
	}

	_, lr := e.mcpCall(access, map[string]any{"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
	names := map[string]bool{}
	for _, tl := range lr["result"].(map[string]any)["tools"].([]any) {
		m := tl.(map[string]any)
		names[m["name"].(string)] = true
		if m["name"] == "delete_goal" && m["annotations"].(map[string]any)["destructiveHint"] != true {
			t.Errorf("delete_goal should be marked destructive: %v", m)
		}
	}
	for _, want := range []string{"list_sites", "get_overview", "get_breakdown", "get_hourly_heatmap", "get_funnel", "get_revenue",
		"get_web_vitals", "list_insights", "compare_periods", "create_goal", "delete_goal", "create_segment", "refresh_insights"} {
		if !names[want] {
			t.Errorf("tools/list lacks %s", want)
		}
	}

	sites := content(call(access, "list_sites", nil))["sites"].([]any)
	if len(sites) != 1 || sites[0].(map[string]any)["id"] != siteID {
		t.Fatalf("list_sites = %v", sites)
	}
	// One site in the workspace: site_id is optional.
	ov := content(call(access, "get_overview", map[string]any{"period": "7d", "compare": "year",
		"filters": []any{map[string]any{"dim": "country", "op": "is_not", "values": []any{"FR"}}}}))
	if ov["compare"].(map[string]any)["mode"] != "year" {
		t.Fatalf("overview = %v", ov)
	}
	if res := call(access, "get_overview", map[string]any{"site_id": otherSite["id"]}); res["isError"] != true {
		t.Fatalf("another workspace's site was readable: %v", res)
	}
	if res := call(access, "get_overview", map[string]any{"filters": []any{map[string]any{"dim": "email", "values": []any{"x"}}}}); res["isError"] != true {
		t.Fatalf("bad filter accepted: %v", res)
	}

	// Write tools.
	g := content(call(access, "create_goal", map[string]any{"site_id": siteID, "name": "Signup", "kind": "event", "match": "Signup"}))
	if g["name"] != "Signup" {
		t.Fatalf("create_goal = %v", g)
	}
	seg := content(call(access, "create_segment", map[string]any{"name": "Mobile FR", "filters": []any{
		map[string]any{"dim": "device", "values": []any{"mobile"}}, map[string]any{"dim": "country", "op": "is", "values": []any{"FR"}}}}))
	segs := owner.must(http.StatusOK, "GET", "/api/v1/sites/"+siteID+"/segments", nil).Body["segments"].([]any)
	if len(segs) != 1 || segs[0].(map[string]any)["name"] != "Mobile FR" {
		t.Fatalf("segments = %v", segs)
	}
	content(call(access, "delete_segment", map[string]any{"segment_id": seg["id"]}))
	content(call(access, "delete_goal", map[string]any{"goal_id": g["id"]}))
	var audited int
	if err := e.pool.QueryRow(context.Background(), `SELECT count(*) FROM audit_log WHERE action = 'mcp.tool_call'`).Scan(&audited); err != nil || audited != 4 {
		t.Fatalf("audited MCP writes = %d (%v)", audited, err)
	}

	// Refresh rotates; replaying an old refresh token revokes the grant.
	refresh := tok["refresh_token"].(string)
	status, tok2 := e.postForm("/api/v1/oauth/token", url.Values{"grant_type": {"refresh_token"}, "refresh_token": {refresh}, "client_id": {clientID}})
	if status != 200 || tok2["access_token"] == access {
		t.Fatalf("refresh: %d %v", status, tok2)
	}
	access2 := tok2["access_token"].(string)
	content(call(access2, "list_sites", nil))
	if status, out := e.postForm("/api/v1/oauth/token", url.Values{"grant_type": {"refresh_token"}, "refresh_token": {refresh}, "client_id": {clientID}}); status != 400 || out["error"] != "invalid_grant" {
		t.Fatalf("refresh replay: %d %v", status, out)
	}
	if code, _ := e.mcpCall(access2, map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}); code != 401 {
		t.Fatalf("token survived refresh replay: %d", code)
	}

	// A reused authorization code revokes its grant too.
	v2 := strings.Repeat("z9y8x7w6", 6)
	code2 := authorize(t, owner, clientID, "read", v2, false)
	_, t3 := exchange(code2, v2)
	if status, _ := exchange(code2, v2); status != 400 {
		t.Fatalf("code reuse: %d", status)
	}
	if code, _ := e.mcpCall(t3["access_token"].(string), map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}); code != 401 {
		t.Fatalf("token survived code reuse: %d", code)
	}

	// A read-only grant hides and refuses write tools.
	v3 := strings.Repeat("q1w2e3r4", 6)
	_, t4 := exchange(authorize(t, owner, clientID, "read write", v3, false), v3)
	ro := t4["access_token"].(string)
	if t4["scope"] != "read" {
		t.Fatalf("write without consent: %v", t4)
	}
	_, lr = e.mcpCall(ro, map[string]any{"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
	for _, tl := range lr["result"].(map[string]any)["tools"].([]any) {
		if tl.(map[string]any)["name"] == "create_goal" {
			t.Fatal("read-only grant lists write tools")
		}
	}
	if res := call(ro, "create_goal", map[string]any{"name": "X", "kind": "purchase"}); res["isError"] != true {
		t.Fatalf("read-only grant wrote: %v", res)
	}

	// Connected apps: listed and revocable from the dashboard.
	grants := owner.must(http.StatusOK, "GET", "/api/v1/oauth/grants", nil).Body["grants"].([]any)
	if len(grants) != 1 || grants[0].(map[string]any)["client_name"] != "Claude" {
		t.Fatalf("grants = %v", grants)
	}
	other.must(http.StatusNotFound, "DELETE", "/api/v1/oauth/grants/"+grants[0].(map[string]any)["id"].(string), nil)
	owner.must(http.StatusNoContent, "DELETE", "/api/v1/oauth/grants/"+grants[0].(map[string]any)["id"].(string), nil)
	if code, _ := e.mcpCall(ro, map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}); code != 401 {
		t.Fatalf("revoked grant still works: %d", code)
	}

	// RFC 7009 revocation endpoint.
	v4 := strings.Repeat("m5n6b7v8", 6)
	_, t5 := exchange(authorize(t, owner, clientID, "read", v4, false), v4)
	if status, _ := e.postForm("/api/v1/oauth/revoke", url.Values{"token": {t5["access_token"].(string)}}); status != 200 {
		t.Fatalf("revoke: %d", status)
	}
	if code, _ := e.mcpCall(t5["access_token"].(string), map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}); code != 401 {
		t.Fatalf("revoked token still works: %d", code)
	}
}

func TestOAuthViewerCannotGetWriteScope(t *testing.T) {
	e := newEnv(t)
	owner := e.signup("oauth-admin@example.com")
	owner.createSite("viewer.example")
	owner.must(http.StatusCreated, "POST", "/api/v1/orgs/"+owner.OrgID+"/invitations", map[string]string{"email": "viewer@example.com", "role": "viewer"})
	viewer := e.client()
	viewer.must(http.StatusOK, "POST", "/api/v1/invitations/accept", map[string]string{"token": e.lastToken("viewer@example.com"), "password": "viewer password 1"})
	reg := e.client().must(http.StatusCreated, "POST", "/api/v1/oauth/register", map[string]any{"client_name": "Claude", "redirect_uris": []string{redirectURI}}).Body
	vu := &user{client: viewer, OrgID: owner.OrgID}
	verifier := strings.Repeat("k1l2m3n4", 6)
	code := authorize(t, vu, reg["client_id"].(string), "read write", verifier, true)
	status, tok := e.postForm("/api/v1/oauth/token", url.Values{"grant_type": {"authorization_code"}, "code": {code},
		"client_id": {reg["client_id"].(string)}, "redirect_uri": {redirectURI}, "code_verifier": {verifier}})
	if status != 200 || tok["scope"] != "read" {
		t.Fatalf("viewer token: %d %v", status, tok)
	}
}
