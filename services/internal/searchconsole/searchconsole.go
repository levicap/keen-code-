// Package searchconsole connects a site to Google Search Console (read-only)
// and reads the search queries and pages that brought people to it. Data is
// Google's own aggregate (it already leaves out rare queries); nothing about
// individual searchers is involved.
package searchconsole

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/secretbox"
	"keen/internal/tenant"
)

// Scope is read-only access to Search Console data.
const Scope = "https://www.googleapis.com/auth/webmasters.readonly"

// ErrReconnect: Google refused the stored grant (revoked, or the account lost
// access to the property). The site has to connect again.
var ErrReconnect = errors.New("search console: reconnect needed")

// Client talks to Google's OAuth and Search Console APIs. URLs default to
// Google's and are overridden in tests.
type Client struct {
	ClientID     string
	ClientSecret string
	RedirectURL  string // <public API>/api/v1/search-console/callback

	AuthURL  string
	TokenURL string
	APIBase  string // https://www.googleapis.com
	HTTP     *http.Client
}

func (c *Client) Enabled() bool { return c != nil && c.ClientID != "" && c.ClientSecret != "" }

func (c *Client) urls() (authURL, tokenURL, api string) {
	authURL, tokenURL, api = c.AuthURL, c.TokenURL, c.APIBase
	if authURL == "" {
		authURL = "https://accounts.google.com/o/oauth2/v2/auth"
	}
	if tokenURL == "" {
		tokenURL = "https://oauth2.googleapis.com/token"
	}
	if api == "" {
		api = "https://www.googleapis.com"
	}
	return
}

func (c *Client) http() *http.Client {
	if c.HTTP != nil {
		return c.HTTP
	}
	return &http.Client{Timeout: 15 * time.Second}
}

// AuthCodeURL asks for offline, read-only access (a refresh token), with PKCE.
func (c *Client) AuthCodeURL(state, verifier string) string {
	authURL, _, _ := c.urls()
	sum := sha256.Sum256([]byte(verifier))
	q := url.Values{
		"client_id":             {c.ClientID},
		"redirect_uri":          {c.RedirectURL},
		"response_type":         {"code"},
		"scope":                 {Scope},
		"access_type":           {"offline"},
		"prompt":                {"consent"}, // always return a refresh token
		"state":                 {state},
		"code_challenge":        {base64.RawURLEncoding.EncodeToString(sum[:])},
		"code_challenge_method": {"S256"},
	}
	return authURL + "?" + q.Encode()
}

type token struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	ExpiresIn    int    `json:"expires_in"`
}

func (c *Client) tokenCall(ctx context.Context, form url.Values) (token, error) {
	_, tokenURL, _ := c.urls()
	form.Set("client_id", c.ClientID)
	form.Set("client_secret", c.ClientSecret)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, tokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return token{}, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	var t token
	status, err := c.do(req, &t)
	if status == http.StatusBadRequest || status == http.StatusUnauthorized {
		return token{}, ErrReconnect // invalid_grant: revoked or expired
	}
	if err != nil {
		return token{}, err
	}
	if t.AccessToken == "" {
		return token{}, errors.New("search console: no access token")
	}
	return t, nil
}

// Exchange trades the authorization code for tokens.
func (c *Client) Exchange(ctx context.Context, code, verifier string) (refresh, access string, err error) {
	t, err := c.tokenCall(ctx, url.Values{
		"code": {code}, "redirect_uri": {c.RedirectURL}, "grant_type": {"authorization_code"}, "code_verifier": {verifier},
	})
	if err != nil {
		return "", "", err
	}
	if t.RefreshToken == "" {
		return "", "", errors.New("search console: Google returned no refresh token")
	}
	return t.RefreshToken, t.AccessToken, nil
}

// do sends req and decodes a JSON reply. Response bodies are never logged:
// they may echo tokens.
func (c *Client) do(req *http.Request, out any) (int, error) {
	res, err := c.http().Do(req)
	if err != nil {
		return 0, err
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	if err != nil {
		return res.StatusCode, err
	}
	if res.StatusCode != http.StatusOK {
		return res.StatusCode, fmt.Errorf("search console: status %d", res.StatusCode)
	}
	return res.StatusCode, json.Unmarshal(body, out)
}

func (c *Client) api(ctx context.Context, access, method, path string, body, out any) error {
	_, _, base := c.urls()
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return err
		}
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, base+path, rd)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+access)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	status, err := c.do(req, out)
	if status == http.StatusUnauthorized || status == http.StatusForbidden {
		return ErrReconnect
	}
	return err
}

// Properties lists the Search Console properties the account can read.
func (c *Client) Properties(ctx context.Context, access string) ([]string, error) {
	var res struct {
		SiteEntry []struct {
			SiteURL         string `json:"siteUrl"`
			PermissionLevel string `json:"permissionLevel"`
		} `json:"siteEntry"`
	}
	if err := c.api(ctx, access, http.MethodGet, "/webmasters/v3/sites", nil, &res); err != nil {
		return nil, err
	}
	out := []string{}
	for _, s := range res.SiteEntry {
		if s.PermissionLevel != "siteUnverifiedUser" {
			out = append(out, s.SiteURL)
		}
	}
	sort.Strings(out)
	return out, nil
}

// MatchProperty picks the property for a site's domain: the Domain property
// (sc-domain:example.com) covering it, else a URL-prefix property for the
// same host (with or without www).
func MatchProperty(props []string, domain string) string {
	host := strings.TrimPrefix(strings.ToLower(domain), "www.")
	best := ""
	for _, p := range props {
		if d, ok := strings.CutPrefix(p, "sc-domain:"); ok {
			if host == d || strings.HasSuffix(host, "."+d) {
				if len(d) > len(strings.TrimPrefix(best, "sc-domain:")) || !strings.HasPrefix(best, "sc-domain:") {
					best = p
				}
			}
		}
	}
	if best != "" {
		return best
	}
	for _, p := range props {
		u, err := url.Parse(p)
		if err == nil && strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.") == host {
			return p
		}
	}
	return ""
}

// Row is one query or page with Google's figures for it.
type Row struct {
	Key         string  `json:"key"`
	Clicks      float64 `json:"clicks"`
	Impressions float64 `json:"impressions"`
	CTR         float64 `json:"ctr"`
	Position    float64 `json:"position"`
}

// Report is the search performance for a period.
type Report struct {
	Totals Row   `json:"totals"`
	Rows   []Row `json:"rows"`
}

// Query reads clicks, impressions, CTR and average position for the period
// [start, end] (dates, inclusive), by dimension ("query" or "page").
func (c *Client) Query(ctx context.Context, access, property, start, end, dimension string, limit int) (Report, error) {
	path := "/webmasters/v3/sites/" + url.PathEscape(property) + "/searchAnalytics/query"
	type resp struct {
		Rows []struct {
			Keys        []string `json:"keys"`
			Clicks      float64  `json:"clicks"`
			Impressions float64  `json:"impressions"`
			CTR         float64  `json:"ctr"`
			Position    float64  `json:"position"`
		} `json:"rows"`
	}
	var out Report
	var tot resp
	if err := c.api(ctx, access, http.MethodPost, path, map[string]any{
		"startDate": start, "endDate": end, "dataState": "all",
	}, &tot); err != nil {
		return out, err
	}
	if len(tot.Rows) > 0 {
		t := tot.Rows[0]
		out.Totals = Row{Clicks: t.Clicks, Impressions: t.Impressions, CTR: t.CTR, Position: t.Position}
	}
	var rows resp
	if err := c.api(ctx, access, http.MethodPost, path, map[string]any{
		"startDate": start, "endDate": end, "dataState": "all", "dimensions": []string{dimension}, "rowLimit": limit,
	}, &rows); err != nil {
		return out, err
	}
	out.Rows = make([]Row, 0, len(rows.Rows))
	for _, r := range rows.Rows {
		key := ""
		if len(r.Keys) > 0 {
			key = r.Keys[0]
		}
		out.Rows = append(out.Rows, Row{Key: key, Clicks: r.Clicks, Impressions: r.Impressions, CTR: r.CTR, Position: r.Position})
	}
	return out, nil
}

// --- Stored connections ---

// Service keeps each site's grant (the refresh token, encrypted) and the
// chosen property, and caches access tokens and reports briefly.
type Service struct {
	Pool   *pgxpool.Pool
	Box    *secretbox.Box
	Client *Client

	mu      sync.Mutex
	access  map[uuid.UUID]cachedToken
	reports map[string]cachedReport
}

type cachedToken struct {
	token string
	exp   time.Time
}

type cachedReport struct {
	r   Report
	exp time.Time
}

func refreshAD(siteID uuid.UUID) string { return "search_console_refresh:" + siteID.String() }

// Status is a site's connection, as shown in settings.
type Status struct {
	Connected  bool      `json:"connected"`
	Property   string    `json:"property"`
	Properties []string  `json:"properties,omitempty"`
	Since      time.Time `json:"since,omitzero"`
	Error      string    `json:"error,omitempty"`
}

// Save stores a new grant and property for the site, replacing any previous.
func (s *Service) Save(ctx context.Context, sc tenant.Scope, refresh, property string) error {
	ct, err := s.Box.Seal([]byte(refresh), refreshAD(sc.SiteID))
	if err != nil {
		return err
	}
	_, err = s.Pool.Exec(ctx, `
		INSERT INTO search_console_connections (site_id, organization_id, property, refresh_token_ciphertext, connected_by)
		VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (site_id) DO UPDATE SET property = EXCLUDED.property,
		  refresh_token_ciphertext = EXCLUDED.refresh_token_ciphertext, connected_by = EXCLUDED.connected_by,
		  created_at = now(), updated_at = now()`,
		sc.SiteID, sc.OrgID, property, ct, sc.UserID)
	s.forget(sc.SiteID)
	return err
}

// SetProperty changes the property used for reports.
func (s *Service) SetProperty(ctx context.Context, sc tenant.Scope, property string) error {
	tag, err := s.Pool.Exec(ctx, `UPDATE search_console_connections SET property = $3, updated_at = now()
		WHERE site_id = $1 AND organization_id = $2`, sc.SiteID, sc.OrgID, property)
	if err == nil && tag.RowsAffected() == 0 {
		return pgx.ErrNoRows
	}
	s.forget(sc.SiteID)
	return err
}

// Delete forgets the site's grant.
func (s *Service) Delete(ctx context.Context, sc tenant.Scope) error {
	_, err := s.Pool.Exec(ctx, `DELETE FROM search_console_connections WHERE site_id = $1 AND organization_id = $2`, sc.SiteID, sc.OrgID)
	s.forget(sc.SiteID)
	return err
}

func (s *Service) forget(siteID uuid.UUID) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.access, siteID)
	for k := range s.reports {
		if strings.HasPrefix(k, siteID.String()) {
			delete(s.reports, k)
		}
	}
}

// load returns the property and refresh token, or ok=false when not connected.
func (s *Service) load(ctx context.Context, sc tenant.Scope) (property, refresh string, since time.Time, ok bool, err error) {
	var ct []byte
	err = s.Pool.QueryRow(ctx, `SELECT property, refresh_token_ciphertext, created_at FROM search_console_connections
		WHERE site_id = $1 AND organization_id = $2`, sc.SiteID, sc.OrgID).Scan(&property, &ct, &since)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", since, false, nil
	}
	if err != nil {
		return "", "", since, false, err
	}
	pt, err := s.Box.Open(ct, refreshAD(sc.SiteID))
	if err != nil {
		return "", "", since, false, err
	}
	return property, string(pt), since, true, nil
}

func (s *Service) accessToken(ctx context.Context, siteID uuid.UUID, refresh string) (string, error) {
	s.mu.Lock()
	if t, ok := s.access[siteID]; ok && time.Now().Before(t.exp) {
		s.mu.Unlock()
		return t.token, nil
	}
	s.mu.Unlock()
	t, err := s.Client.tokenCall(ctx, url.Values{"refresh_token": {refresh}, "grant_type": {"refresh_token"}})
	if err != nil {
		return "", err
	}
	life := time.Duration(t.ExpiresIn)*time.Second - time.Minute
	if life <= 0 {
		life = 30 * time.Minute
	}
	s.mu.Lock()
	if s.access == nil {
		s.access = map[uuid.UUID]cachedToken{}
	}
	s.access[siteID] = cachedToken{token: t.AccessToken, exp: time.Now().Add(life)}
	s.mu.Unlock()
	return t.AccessToken, nil
}

// Status reports the connection, with the account's properties to choose from.
func (s *Service) Status(ctx context.Context, sc tenant.Scope, withProperties bool) (Status, error) {
	property, refresh, since, ok, err := s.load(ctx, sc)
	if err != nil || !ok {
		return Status{}, err
	}
	st := Status{Connected: true, Property: property, Since: since}
	if withProperties {
		access, err := s.accessToken(ctx, sc.SiteID, refresh)
		if err == nil {
			st.Properties, err = s.Client.Properties(ctx, access)
		}
		if errors.Is(err, ErrReconnect) {
			st.Error = "reconnect"
		} else if err != nil {
			st.Error = "unavailable"
		}
	}
	return st, nil
}

// Report reads the period's search performance, cached for 15 minutes
// (Search Console data only changes a few times a day).
func (s *Service) Report(ctx context.Context, sc tenant.Scope, start, end, dimension string, limit int) (Report, bool, error) {
	property, refresh, _, ok, err := s.load(ctx, sc)
	if err != nil || !ok || property == "" {
		return Report{}, ok, err
	}
	key := fmt.Sprintf("%s|%s|%s|%s|%s|%d", sc.SiteID, property, start, end, dimension, limit)
	s.mu.Lock()
	if c, hit := s.reports[key]; hit && time.Now().Before(c.exp) {
		s.mu.Unlock()
		return c.r, true, nil
	}
	s.mu.Unlock()
	access, err := s.accessToken(ctx, sc.SiteID, refresh)
	if err != nil {
		return Report{}, true, err
	}
	r, err := s.Client.Query(ctx, access, property, start, end, dimension, limit)
	if err != nil {
		return Report{}, true, err
	}
	s.mu.Lock()
	if s.reports == nil {
		s.reports = map[string]cachedReport{}
	}
	s.reports[key] = cachedReport{r: r, exp: time.Now().Add(15 * time.Minute)}
	s.mu.Unlock()
	return r, true, nil
}

// UseClient replaces the Google client and drops cached tokens and reports
// (tests).
func (s *Service) UseClient(c *Client) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.Client, s.access, s.reports = c, nil, nil
}

// Access trades a fresh code's refresh token for an access token, for the
// callback to list properties right away.
func (s *Service) Access(ctx context.Context, siteID uuid.UUID, refresh string) (string, error) {
	return s.accessToken(ctx, siteID, refresh)
}
