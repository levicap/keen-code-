package api

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"keen/internal/auth"
	"keen/internal/httpx"
	"keen/internal/tenant"
)

// Project cards show each website's own icon. The dashboard can't load
// images from arbitrary sites (its CSP allows only itself and the API), and a
// third-party favicon service would learn every customer's domain, so the API
// fetches the icon itself, with the replay check's client (public addresses
// only, https, few redirects), and caches it.

const (
	faviconTTL     = 24 * time.Hour
	faviconMissTTL = time.Hour
	maxFaviconSize = 100 << 10
	maxHomePage    = 256 << 10
)

type favicon struct {
	body []byte // nil: the site has no usable icon
	typ  string
	exp  time.Time
}

var (
	faviconMu    sync.Mutex
	faviconCache = map[string]favicon{}
	// <link rel="icon" href="…">, <link rel="shortcut icon" …>, apple-touch-icon…
	linkTag = regexp.MustCompile(`(?is)<link\b[^>]*>`)
	relIcon = regexp.MustCompile(`(?i)\brel\s*=\s*["']?[^"'>]*\bicon\b`)
	hrefAt  = regexp.MustCompile(`(?i)\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))`)
)

// iconLinks lists the icon URLs a page declares, resolved against base.
func iconLinks(page string, base *url.URL) []string {
	var out []string
	for _, tag := range linkTag.FindAllString(page, 50) {
		if !relIcon.MatchString(tag) {
			continue
		}
		m := hrefAt.FindStringSubmatch(tag)
		if m == nil {
			continue
		}
		href := m[1] + m[2] + m[3]
		if u, err := base.Parse(strings.TrimSpace(href)); err == nil && u.Scheme == "https" {
			out = append(out, u.String())
		}
	}
	return out
}

// fetchBody reads up to limit bytes of u. Longer bodies fail unless partial
// is set (a home page: its icon links are in the <head>, near the top).
func fetchBody(ctx context.Context, u string, limit int64, partial bool) ([]byte, string, *url.URL, bool) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, "", nil, false
	}
	req.Header.Set("User-Agent", "KeenAnalytics-Favicon/1.0")
	res, err := frameClient.Do(req)
	if err != nil {
		return nil, "", nil, false
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, "", nil, false
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil || (int64(len(body)) > limit && !partial) {
		return nil, "", nil, false
	}
	return body, res.Header.Get("Content-Type"), res.Request.URL, true
}

// imageType returns the icon's content type, or "" when the bytes aren't an
// image a browser can show (SVG is refused: it can carry scripts).
func imageType(body []byte) string {
	switch t := http.DetectContentType(body); {
	case strings.HasPrefix(t, "image/") && t != "image/svg+xml":
		return t
	case len(body) > 4 && body[0] == 0 && body[1] == 0 && body[2] == 1 && body[3] == 0:
		return "image/x-icon"
	}
	return ""
}

func (a *API) loadFavicon(ctx context.Context, domain string) favicon {
	faviconMu.Lock()
	c, hit := faviconCache[domain]
	faviconMu.Unlock()
	if hit && time.Now().Before(c.exp) {
		return c
	}
	c = favicon{exp: time.Now().Add(faviconMissTTL)}
	candidates := []string{}
	if page, _, final, ok := fetchBody(ctx, "https://"+domain+"/", maxHomePage, true); ok {
		candidates = append(candidates, iconLinks(string(page), final)...)
		candidates = append(candidates, final.Scheme+"://"+final.Host+"/favicon.ico")
	} else {
		candidates = append(candidates, "https://"+domain+"/favicon.ico")
	}
	for i, u := range candidates {
		if i == 4 {
			break
		}
		if body, _, _, ok := fetchBody(ctx, u, maxFaviconSize, false); ok {
			if t := imageType(body); t != "" {
				c = favicon{body: body, typ: t, exp: time.Now().Add(faviconTTL)}
				break
			}
		}
	}
	faviconMu.Lock()
	faviconCache[domain] = c
	faviconMu.Unlock()
	return c
}

// siteFavicon: the website's icon, or 404 when it has none.
func (a *API) siteFavicon(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	if len(site.Domains) == 0 {
		return httpx.ErrNotFound
	}
	f := a.loadFavicon(r.Context(), strings.ToLower(strings.TrimPrefix(site.Domains[0], "*.")))
	if f.body == nil {
		return httpx.ErrNotFound
	}
	h := w.Header()
	h.Set("Content-Type", f.typ)
	h.Set("Cache-Control", "private, max-age=86400")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'")
	h.Set("Cross-Origin-Resource-Policy", "cross-origin")
	_, _ = w.Write(f.body)
	return nil
}
