package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"github.com/google/uuid"

	"keen/internal/auth"
	"keen/internal/httpx"
	"keen/internal/oauth"
	"keen/internal/ratelimit"
	"keen/internal/tenant"
)

// OAuth 2.1 authorization server for the MCP server. The API is both the
// resource server (/api/v1/mcp) and the authorization server; the consent
// screen is the dashboard page /oauth/authorize, which reads and answers the
// request through the session-authenticated endpoints below.

var (
	oauthRegisterLimit = ratelimit.NewMemory(10, 10) // per client IP
	oauthTokenLimit    = ratelimit.NewMemory(60, 30) // per client IP
)

// bearerPaths take no cookies: they are called by MCP clients, not the
// dashboard, so neither the session nor its CSRF rules apply.
func bearerPath(path string) bool {
	return path == "/api/v1/mcp" || strings.HasPrefix(path, "/.well-known/") ||
		path == "/api/v1/oauth/token" || path == "/api/v1/oauth/register" || path == "/api/v1/oauth/revoke"
}

// protectedResource: GET /.well-known/oauth-protected-resource (RFC 9728).
func (a *API) protectedResource(w http.ResponseWriter, r *http.Request) error {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	httpx.JSON(w, http.StatusOK, map[string]any{
		"resource":                 a.mcpResource(),
		"authorization_servers":    []string{a.cfg.PublicAPIURL},
		"scopes_supported":         oauth.Scopes,
		"bearer_methods_supported": []string{"header"},
		"resource_name":            "Keen Analytics",
		"resource_documentation":   a.cfg.AppOrigin + "/docs#mcp",
	})
	return nil
}

// authServerMetadata: GET /.well-known/oauth-authorization-server (RFC 8414).
func (a *API) authServerMetadata(w http.ResponseWriter, r *http.Request) error {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	httpx.JSON(w, http.StatusOK, map[string]any{
		"issuer":                                     a.cfg.PublicAPIURL,
		"authorization_endpoint":                     a.cfg.AppOrigin + "/oauth/authorize",
		"token_endpoint":                             a.cfg.PublicAPIURL + "/api/v1/oauth/token",
		"registration_endpoint":                      a.cfg.PublicAPIURL + "/api/v1/oauth/register",
		"revocation_endpoint":                        a.cfg.PublicAPIURL + "/api/v1/oauth/revoke",
		"response_types_supported":                   []string{"code"},
		"grant_types_supported":                      []string{"authorization_code", "refresh_token"},
		"code_challenge_methods_supported":           []string{"S256"},
		"token_endpoint_auth_methods_supported":      []string{"none"},
		"revocation_endpoint_auth_methods_supported": []string{"none"},
		"scopes_supported":                           oauth.Scopes,
	})
	return nil
}

func writeOAuthError(w http.ResponseWriter, err error) error {
	var oe *oauth.Error
	if !errors.As(err, &oe) {
		return err
	}
	status := http.StatusBadRequest
	if oe.Code == "invalid_client" {
		status = http.StatusUnauthorized
	}
	w.Header().Set("Cache-Control", "no-store")
	httpx.JSON(w, status, oe)
	return nil
}

// oauthRegister: POST /api/v1/oauth/register — dynamic client registration (RFC 7591).
func (a *API) oauthRegister(w http.ResponseWriter, r *http.Request) error {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	if !oauthRegisterLimit.Allow(a.clientKey(r)) {
		return httpx.ErrRateLimited
	}
	var in struct {
		ClientName              string   `json:"client_name"`
		RedirectURIs            []string `json:"redirect_uris"`
		GrantTypes              []string `json:"grant_types"`
		ResponseTypes           []string `json:"response_types"`
		TokenEndpointAuthMethod string   `json:"token_endpoint_auth_method"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 16<<10)
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		return writeOAuthError(w, &oauth.Error{Code: "invalid_client_metadata", Description: "Send the client metadata as JSON."})
	}
	if m := in.TokenEndpointAuthMethod; m != "" && m != "none" {
		return writeOAuthError(w, &oauth.Error{Code: "invalid_client_metadata",
			Description: "Only public clients are supported: use token_endpoint_auth_method none, with PKCE."})
	}
	for _, g := range in.GrantTypes {
		if g != "authorization_code" && g != "refresh_token" {
			return writeOAuthError(w, &oauth.Error{Code: "invalid_client_metadata", Description: "Unsupported grant type " + g + "."})
		}
	}
	c, err := a.oauth.Register(r.Context(), in.ClientName, in.RedirectURIs)
	if err != nil {
		return writeOAuthError(w, err)
	}
	httpx.JSON(w, http.StatusCreated, map[string]any{
		"client_id": c.ID, "client_name": c.Name, "redirect_uris": c.RedirectURIs,
		"client_id_issued_at": c.CreatedAt.Unix(), "token_endpoint_auth_method": "none",
		"grant_types": []string{"authorization_code", "refresh_token"}, "response_types": []string{"code"},
	})
	return nil
}

// oauthAuthorizeInfo: GET /api/v1/oauth/authorize?<the client's request> —
// what the consent screen shows: the client, the scopes asked for, and the
// workspaces the member can grant.
func (a *API) oauthAuthorizeInfo(w http.ResponseWriter, r *http.Request, sess *auth.Session) error {
	req, err := a.oauth.ValidateRequest(r.Context(), r.URL.Query(), a.mcpResource())
	var rerr oauth.RedirectError
	if errors.As(err, &rerr) {
		// The client is known: send it the error through its redirect URI.
		httpx.JSON(w, http.StatusOK, map[string]any{"redirect_to": errorRedirect(req, rerr.Err)})
		return nil
	}
	if err != nil {
		return writeOAuthError(w, err)
	}
	orgs, err := a.orgs.ListForUser(r.Context(), sess.User.ID)
	if err != nil {
		return err
	}
	redirect, _ := url.Parse(req.RedirectURI)
	httpx.JSON(w, http.StatusOK, map[string]any{
		"client":        map[string]any{"name": req.Client.Name, "redirect_host": redirect.Host},
		"scopes":        req.Scopes,
		"organizations": orgs,
	})
	return nil
}

// oauthAuthorize: POST /api/v1/oauth/authorize {query, organization_id, approve, allow_write}
// records the member's decision and returns where to send the browser.
func (a *API) oauthAuthorize(w http.ResponseWriter, r *http.Request, sess *auth.Session) error {
	var in struct {
		Query          string `json:"query"`
		OrganizationID string `json:"organization_id"`
		Approve        bool   `json:"approve"`
		AllowWrite     bool   `json:"allow_write"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	v, err := url.ParseQuery(strings.TrimPrefix(in.Query, "?"))
	if err != nil {
		return httpx.Invalid(map[string]string{"query": "Invalid authorization request."})
	}
	req, err := a.oauth.ValidateRequest(r.Context(), v, a.mcpResource())
	var rerr oauth.RedirectError
	if errors.As(err, &rerr) {
		httpx.JSON(w, http.StatusOK, map[string]any{"redirect_to": errorRedirect(req, rerr.Err)})
		return nil
	}
	if err != nil {
		return writeOAuthError(w, err)
	}
	if !in.Approve {
		httpx.JSON(w, http.StatusOK, map[string]any{"redirect_to": errorRedirect(req,
			&oauth.Error{Code: "access_denied", Description: "The user declined access."})})
		return nil
	}
	orgID, err := uuid.Parse(in.OrganizationID)
	if err != nil {
		return httpx.Invalid(map[string]string{"organization_id": "Choose a workspace."})
	}
	sc, err := a.rt.tenants.Org(r.Context(), sess.User.ID, orgID, tenant.Viewer)
	if err != nil {
		return err
	}
	// Changes need the write scope, the member's consent, and admin rights.
	scopes := []string{oauth.ScopeRead}
	if slices.Contains(req.Scopes, oauth.ScopeWrite) && in.AllowWrite && sc.Role.AtLeast(tenant.Admin) {
		scopes = append(scopes, oauth.ScopeWrite)
	}
	code, err := a.oauth.Approve(r.Context(), req, sess.User.ID, orgID, scopes)
	if err != nil {
		return err
	}
	u, _ := url.Parse(req.RedirectURI)
	q := u.Query()
	q.Set("code", code)
	if req.State != "" {
		q.Set("state", req.State)
	}
	q.Set("iss", a.cfg.PublicAPIURL)
	u.RawQuery = q.Encode()
	httpx.JSON(w, http.StatusOK, map[string]any{"redirect_to": u.String()})
	return nil
}

func errorRedirect(req oauth.Request, e *oauth.Error) string {
	u, _ := url.Parse(req.RedirectURI)
	q := u.Query()
	q.Set("error", e.Code)
	if e.Description != "" {
		q.Set("error_description", e.Description)
	}
	if req.State != "" {
		q.Set("state", req.State)
	}
	u.RawQuery = q.Encode()
	return u.String()
}

// oauthToken: POST /api/v1/oauth/token (form-encoded).
func (a *API) oauthToken(w http.ResponseWriter, r *http.Request) error {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Cache-Control", "no-store")
	if !oauthTokenLimit.Allow(a.clientKey(r)) {
		return httpx.ErrRateLimited
	}
	r.Body = http.MaxBytesReader(w, r.Body, 16<<10)
	if err := r.ParseForm(); err != nil {
		return writeOAuthError(w, &oauth.Error{Code: "invalid_request", Description: "Send a form-encoded body."})
	}
	f := r.PostForm
	var tokens oauth.Tokens
	var err error
	switch f.Get("grant_type") {
	case "authorization_code":
		tokens, err = a.oauth.Exchange(r.Context(), f.Get("client_id"), f.Get("code"), f.Get("redirect_uri"), f.Get("code_verifier"), f.Get("resource"))
	case "refresh_token":
		tokens, err = a.oauth.Refresh(r.Context(), f.Get("client_id"), f.Get("refresh_token"))
	default:
		err = &oauth.Error{Code: "unsupported_grant_type", Description: "Use authorization_code or refresh_token."}
	}
	if err != nil {
		return writeOAuthError(w, err)
	}
	httpx.JSON(w, http.StatusOK, tokens)
	return nil
}

// oauthRevoke: POST /api/v1/oauth/revoke (RFC 7009).
func (a *API) oauthRevoke(w http.ResponseWriter, r *http.Request) error {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	if !oauthTokenLimit.Allow(a.clientKey(r)) {
		return httpx.ErrRateLimited
	}
	r.Body = http.MaxBytesReader(w, r.Body, 16<<10)
	if err := r.ParseForm(); err != nil {
		return writeOAuthError(w, &oauth.Error{Code: "invalid_request", Description: "Send a form-encoded body."})
	}
	if err := a.oauth.Revoke(r.Context(), r.PostForm.Get("token")); err != nil {
		return err
	}
	w.WriteHeader(http.StatusOK)
	return nil
}

// oauthGrants: GET /api/v1/oauth/grants — the member's connected apps.
func (a *API) oauthGrants(w http.ResponseWriter, r *http.Request, sess *auth.Session) error {
	list, err := a.oauth.Grants(r.Context(), sess.User.ID)
	if err != nil {
		return err
	}
	if list == nil {
		list = []oauth.Grant{}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"grants": list})
	return nil
}

// oauthRevokeGrant: DELETE /api/v1/oauth/grants/{grantID}
func (a *API) oauthRevokeGrant(w http.ResponseWriter, r *http.Request, sess *auth.Session) error {
	id, err := pathUUID(r, "grantID")
	if err != nil {
		return err
	}
	if err := a.oauth.RevokeGrant(r.Context(), sess.User.ID, id); errors.Is(err, oauth.ErrNotFound) {
		return httpx.ErrNotFound
	} else if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}
