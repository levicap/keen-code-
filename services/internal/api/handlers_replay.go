package api

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"syscall"
	"time"

	"keen/internal/auth"
	"keen/internal/httpx"
	"keen/internal/tenant"
)

// Visit replays show the site's live page in a frame when the site allows
// it. Browsers can't tell the dashboard whether a frame was refused, so the
// API checks the site's framing headers once and caches the answer.

// A yes is kept for an hour; a no is rechecked sooner, so fixing a site's
// headers shows up quickly, and a failed request sooner still.
const (
	frameOKTTL      = time.Hour
	frameBlockedTTL = 5 * time.Minute
	frameErrorTTL   = time.Minute
)

type frameCheck struct {
	ok     bool
	reason string // why not, when ok is false
	host   string // where the page is served from after redirects
	exp    time.Time
}

var (
	frameMu    sync.Mutex
	frameCache = map[string]frameCheck{}
)

// publicOnly refuses connections to loopback, private, link-local and other
// non-public addresses, so a site's domain can't point the check at the
// server's own network.
func publicOnly(_, address string, _ syscall.RawConn) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return err
	}
	ip := net.ParseIP(host)
	if ip == nil || !ip.IsGlobalUnicast() || ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() {
		return errors.New("address not allowed")
	}
	return nil
}

var frameClient = &http.Client{
	Timeout: 6 * time.Second,
	Transport: &http.Transport{
		DialContext:           (&net.Dialer{Timeout: 4 * time.Second, Control: publicOnly}).DialContext,
		TLSHandshakeTimeout:   4 * time.Second,
		ResponseHeaderTimeout: 5 * time.Second,
		MaxIdleConns:          10,
		IdleConnTimeout:       30 * time.Second,
	},
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 3 || req.URL.Scheme != "https" {
			return errors.New("redirect not followed")
		}
		return nil
	},
}

// frameable reports whether the page's headers let appOrigin frame it.
// pageOrigin is where the page was finally served from: "self" and
// SAMEORIGIN allow the dashboard only when that is the dashboard's origin.
func frameable(h http.Header, pageOrigin, appOrigin string) bool {
	same := strings.EqualFold(pageOrigin, appOrigin)
	if xfo := strings.TrimSpace(h.Get("X-Frame-Options")); xfo != "" && !(same && strings.EqualFold(xfo, "SAMEORIGIN")) {
		return false
	}
	for _, csp := range h.Values("Content-Security-Policy") {
		for _, d := range strings.Split(csp, ";") {
			f := strings.Fields(strings.TrimSpace(d))
			if len(f) == 0 || !strings.EqualFold(f[0], "frame-ancestors") {
				continue
			}
			for _, src := range f[1:] {
				src = strings.Trim(src, "'")
				if src == "*" || (src == "self" && same) || strings.EqualFold(strings.TrimRight(src, "/"), appOrigin) {
					return true
				}
				if strings.HasPrefix(src, "https://*.") && strings.HasSuffix(appOrigin, src[len("https://*"):]) {
					return true
				}
			}
			return false
		}
	}
	return true
}

func (a *API) checkFrame(ctx context.Context, domain string) (frameCheck, string) {
	frameMu.Lock()
	c, hit := frameCache[domain]
	frameMu.Unlock()
	if hit && time.Now().Before(c.exp) {
		return c, c.host
	}
	c = frameCheck{host: domain, reason: "unreachable"}
	ttl := frameErrorTTL
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://"+domain+"/", nil)
	if err == nil {
		req.Header.Set("User-Agent", "KeenAnalytics-ReplayCheck/1.0")
		if res, err := frameClient.Do(req); err == nil {
			_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 64<<10))
			res.Body.Close()
			final := res.Request.URL
			c.host = final.Host
			switch {
			case res.StatusCode >= 400:
				c.reason = "error"
			case frameable(res.Header, final.Scheme+"://"+final.Host, a.cfg.AppOrigin):
				c.ok, c.reason, ttl = true, "", frameOKTTL
			default:
				c.reason, ttl = "blocked", frameBlockedTTL
			}
		}
	}
	frameMu.Lock()
	c.exp = time.Now().Add(ttl)
	frameCache[domain] = c
	frameMu.Unlock()
	return c, c.host
}

// replayFrame: whether visit replays can show the site's live pages, and
// from which domain.
func (a *API) replayFrame(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	out := map[string]any{"frameable": false, "domain": nil, "reason": "no_domain"}
	if len(site.Domains) > 0 {
		d := strings.ToLower(strings.TrimPrefix(site.Domains[0], "*."))
		c, host := a.checkFrame(r.Context(), d)
		out["frameable"], out["domain"], out["reason"] = c.ok, host, c.reason
	}
	httpx.JSON(w, http.StatusOK, out)
	return nil
}
