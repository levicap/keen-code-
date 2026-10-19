// Package collector receives events from the tracking script.
//
// Per request, the client address and user agent are used in memory to
// derive a site-scoped visitor hash, a coarse location and device family, and
// for rate limiting. None of them is stored or logged.
package collector

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"

	"keen/internal/attribution"
	"keen/internal/botfilter"
	"keen/internal/geo"
	"keen/internal/httpx"
	"keen/internal/identity"
	"keen/internal/ratelimit"
	"keen/internal/sources"
	"keen/internal/ua"
)

const maxBody = 4 << 10

var (
	metricAccepted = promauto.NewCounter(prometheus.CounterOpts{
		Name: "keen_collector_accepted_events_total", Help: "Events accepted for storage."})
	metricDropped = promauto.NewCounterVec(prometheus.CounterOpts{
		Name: "keen_collector_dropped_events_total", Help: "Events rejected or lost, by reason."}, []string{"reason"})
)

type SaltSource interface {
	For(ctx context.Context, t time.Time) ([]byte, error)
}

type Handler struct {
	Log         *slog.Logger
	Sites       SiteLookup
	Salts       SaltSource
	Sessions    SessionStore
	Sink        Sink
	Vitals      VitalsSink // nil disables Core Web Vitals
	Clicks      ClickSink  // nil disables heatmaps
	Bots        BotSink
	BotVerifier CrawlerVerifier
	Geo         geo.Locator
	DataCenters botfilter.DataCenters // nil: no data-center filtering
	TrustProxy  bool
	VisitorRate ratelimit.Limiter // per site and client
	SiteRate    ratelimit.Limiter // per site
	Hasher      *ratelimit.KeyHasher
	Now         func() time.Time

	// Server-side events (POST /api/v1/events with a site API key).
	KeyPepper          []byte
	KeyRate            ratelimit.Limiter // per API key
	Entries            SessionEntries
	OnKeyUsed          func(keyHash []byte)
	CrawlerConnections *CrawlerConnections
}

// payload is what the tracker sends. Field names are short to keep the
// script small.
type payload struct {
	Site     string            `json:"s"`
	Name     string            `json:"n"`
	Host     string            `json:"h"`
	Path     string            `json:"p"`
	Referrer string            `json:"r"` // referring hostname only
	Width    int               `json:"w"`
	UTM      map[string]string `json:"u"`
	Paid     int               `json:"c"` // 1 if a click ID (gclid...) was present; the ID itself is never sent
	Visitor  string            `json:"v"` // first-party mode only
	Props    map[string]any    `json:"pr"`
	// Core Web Vitals (/v only)
	LCP  *float64 `json:"lcp"`
	INP  *float64 `json:"inp"`
	CLS  *float64 `json:"cls"`
	FCP  *float64 `json:"fcp"`
	TTFB *float64 `json:"ttfb"`
	// Heatmap clicks (/c only): [x, y] in page pixels, and the page height
	Clicks [][]float64 `json:"k"`
	PageH  float64     `json:"ph"`
}

func (h *Handler) Routes(mux *http.ServeMux) {
	mux.HandleFunc("POST /e", h.event)
	mux.HandleFunc("OPTIONS /e", preflight)
	mux.HandleFunc("POST /r", h.ref)
	mux.HandleFunc("OPTIONS /r", preflight)
	mux.HandleFunc("POST /v", h.vitals)
	mux.HandleFunc("OPTIONS /v", preflight)
	mux.HandleFunc("POST /c", h.clicks)
	mux.HandleFunc("OPTIONS /c", preflight)
	if h.KeyPepper != nil {
		mux.HandleFunc("POST /api/v1/events", h.serverEvent)
		mux.HandleFunc("POST /api/v1/bot-events", h.serverBot)
		mux.HandleFunc("POST /api/v1/bot-connection", h.botConnection)
	}
}

func preflight(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "POST")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
	w.Header().Set("Access-Control-Max-Age", "86400")
	w.WriteHeader(http.StatusNoContent)
}

func drop(w http.ResponseWriter, reason string) {
	metricDropped.WithLabelValues(reason).Inc()
	// Beacons ignore the response; 202 avoids telling probes which check failed.
	w.WriteHeader(http.StatusAccepted)
}

// resolved is a validated request tied to a site and session.
type resolved struct {
	site *Site
	p    payload
	sess Session
	path string
	now  time.Time
}

// resolve runs the checks shared by /e and /r and finds (or starts) the
// visitor's session. On failure it has already written the response.
func (h *Handler) resolve(w http.ResponseWriter, r *http.Request) (*resolved, bool) {
	w.Header().Set("Cache-Control", "no-store")
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
	if err != nil {
		metricDropped.WithLabelValues("too_large").Inc()
		w.WriteHeader(http.StatusRequestEntityTooLarge)
		return nil, false
	}
	var p payload
	if err := json.Unmarshal(body, &p); err != nil || p.Site == "" || len(p.Site) > 64 {
		metricDropped.WithLabelValues("bad_request").Inc()
		w.WriteHeader(http.StatusBadRequest)
		return nil, false
	}

	site, ok := h.Sites.Site(p.Site)
	if !ok {
		drop(w, "unknown_site")
		return nil, false
	}
	if !site.AllowsHost(requestHost(r, p.Host)) {
		drop(w, "host_mismatch")
		return nil, false
	}
	if site.RespectGPC && r.Header.Get("Sec-GPC") == "1" {
		drop(w, "gpc")
		return nil, false
	}
	userAgent := r.UserAgent()
	ip := httpx.ClientAddr(r, h.TrustProxy)
	device := ua.Parse(userAgent, p.Width)
	if device.Bot {
		// Count page requests once, never ref/vitals/click beacons or custom events.
		if !site.CrawlerSDK && r.URL.Path == "/e" && (p.Name == "" || p.Name == "pageview") &&
			h.SiteRate.Allow(site.ID.String()) && h.VisitorRate.Allow(h.Hasher.Hash(site.ID.String(), ip)) {
			crawler, _ := botfilter.Classify(userAgent)
			h.recordBot(site, p.Path, ip, crawler)
		}
		drop(w, "bot")
		return nil, false
	}
	if botfilter.IsSpamReferrer(p.Referrer) {
		drop(w, "referrer_spam")
		return nil, false
	}

	if h.DataCenters != nil && h.DataCenters.IsDataCenter(ip) {
		if !site.CrawlerSDK && r.URL.Path == "/e" && (p.Name == "" || p.Name == "pageview") &&
			h.SiteRate.Allow(site.ID.String()) && h.VisitorRate.Allow(h.Hasher.Hash(site.ID.String(), ip)) {
			h.recordBot(site, p.Path, ip, botfilter.Crawler{Name: "Suspected data-center traffic", Category: "suspected"})
		}
		drop(w, "datacenter")
		return nil, false
	}
	if !h.SiteRate.Allow(site.ID.String()) || !h.VisitorRate.Allow(h.Hasher.Hash(site.ID.String(), ip)) {
		drop(w, "rate_limited")
		return nil, false
	}

	now := h.Now().UTC()
	visitor, prevVisitor, err := h.visitorID(r.Context(), site, p.Visitor, ip, userAgent, now)
	if err != nil {
		h.Log.Error("derive visitor id", "err", err)
		drop(w, "internal")
		return nil, false
	}

	path := cleanPath(p.Path)
	sess := h.Sessions.Touch(site.ID, visitor, prevVisitor, now, func() Entry {
		src := sources.Classify(sources.Input{
			ReferrerHost: p.Referrer,
			UTMSource:    p.UTM["utm_source"],
			UTMMedium:    p.UTM["utm_medium"],
			UTMCampaign:  p.UTM["utm_campaign"],
			Ref:          p.UTM["ref"],
			PaidClick:    p.Paid == 1,
		}, site.AllowsHost)
		loc := h.Geo.Locate(ip)
		return Entry{
			Source: src.Source, Medium: src.Medium, Campaign: src.Campaign, Referrer: src.Referrer,
			LandingPage: path, Country: loc.Country, Region: loc.Region,
			Device: device.Device, Browser: device.Browser, OS: device.OS,
		}
	})
	return &resolved{site: site, p: p, sess: sess, path: path, now: now}, true
}

// ScrollEvent is sent by the tracker when a visitor leaves a page, with how
// far down they scrolled.
const ScrollEvent = "$scroll"

// scrollDepth reads the tracker's {d: 1..100}.
func scrollDepth(props map[string]any) (int, bool) {
	f, ok := props["d"].(float64)
	if !ok || f < 1 || f > 100 || f != float64(int(f)) {
		return 0, false
	}
	return int(f), true
}

func (h *Handler) event(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	res, ok := h.resolve(w, r)
	if !ok {
		return
	}
	name := "pageview"
	var props map[string]string
	if res.p.Name == ScrollEvent {
		// Automatic scroll depth: one validated percentage, nothing else.
		d, ok := scrollDepth(res.p.Props)
		if !ok {
			drop(w, "invalid_event")
			return
		}
		name, props = ScrollEvent, map[string]string{"depth": strconv.Itoa(d)}
	} else if n := res.p.Name; n != "" && n != "pageview" {
		if !validEventName(n) {
			drop(w, "invalid_event")
			return
		}
		name = strings.TrimSpace(n)
		props = scrubProps(res.p.Props)
	}
	if !h.Sink.Add(Event{
		SiteID: res.site.ID, TS: res.now, ID: uuid.Must(uuid.NewV7()), Name: name,
		VisitorID: res.sess.VisitorID, SessionID: res.sess.ID, Pathname: res.path, Props: props, Entry: res.sess.Entry,
	}) {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	metricAccepted.Inc()
	if name == "pageview" {
		// Tell the tracker which optional scripts this site turned on, so it
		// loads them itself and the site needs only one tag.
		if f := features(res.site); f != "" {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusAccepted)
			_, _ = w.Write([]byte(f))
			return
		}
	}
	w.WriteHeader(http.StatusAccepted)
}

// features is the pageview response body: {"v":1} for Core Web Vitals,
// {"h":1} for heatmaps, or "" when neither is on.
func features(s *Site) string {
	var f []string
	if s.VitalsEnabled {
		f = append(f, `"v":1`)
	}
	if s.Heatmaps {
		f = append(f, `"h":1`)
	}
	if len(f) == 0 {
		return ""
	}
	return "{" + strings.Join(f, ",") + "}"
}

// ref returns a signed attribution token for the visitor's current session,
// for the site to pass to Stripe (client_reference_id or metadata.keen_ref).
// The page reads the response, so CORS is granted only to the requesting
// origin, which resolve verifies belongs to the site.
func (h *Handler) ref(w http.ResponseWriter, r *http.Request) {
	w.Header().Add("Vary", "Origin")
	res, ok := h.resolve(w, r)
	if !ok {
		return
	}
	if o := r.Header.Get("Origin"); o != "" {
		w.Header().Set("Access-Control-Allow-Origin", o)
	}
	token := attribution.Sign(res.site.Key, attribution.Ref{
		SiteID: res.site.ID, SessionID: res.sess.ID, VisitorID: res.sess.VisitorID,
		Expires: res.now.Add(attribution.TokenTTL),
	})
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]string{"ref": token})
}

// visitorID returns the site-scoped visitor hash and, shortly after UTC
// midnight, the same visitor's hash under yesterday's salt.
func (h *Handler) visitorID(ctx context.Context, site *Site, clientID, ip, userAgent string, now time.Time) (uint64, uint64, error) {
	if site.IdentityMode == "first_party" && identity.ValidClientID(clientID) {
		return identity.FirstParty(site.Key, clientID), 0, nil
	}
	salt, err := h.Salts.For(ctx, now)
	if err != nil {
		return 0, 0, err
	}
	visitor := identity.Cookieless(salt, site.ID, ip, userAgent)
	var prev uint64
	midnight := now.Truncate(24 * time.Hour)
	if now.Sub(midnight) < SessionTimeout {
		if prevSalt, err := h.Salts.For(ctx, midnight.Add(-time.Hour)); err == nil {
			prev = identity.Cookieless(prevSalt, site.ID, ip, userAgent)
		}
	}
	return visitor, prev, nil
}

// requestHost determines which website sent the event: the Origin header,
// else the Referer header, else the hostname reported by the script.
func requestHost(r *http.Request, reported string) string {
	for _, h := range []string{r.Header.Get("Origin"), r.Header.Get("Referer")} {
		if h == "" || h == "null" {
			continue
		}
		if u, err := url.Parse(h); err == nil && u.Hostname() != "" {
			return u.Hostname()
		}
	}
	return reported
}
