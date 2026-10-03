package collector

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"keen/internal/attribution"
	"keen/internal/geo"
	"keen/internal/ratelimit"
)

type fakeSites map[string]*Site

func (f fakeSites) Site(id string) (*Site, bool)    { s, ok := f[id]; return s, ok }
func (f fakeSites) SiteForKey([]byte) (*Site, bool) { return nil, false }

type fakeSalts struct{}

func (fakeSalts) For(_ context.Context, t time.Time) ([]byte, error) {
	return []byte(t.UTC().Format(time.DateOnly)), nil
}

type fakeGeo struct{}

func (fakeGeo) Locate(ip string) geo.Location {
	if ip == "203.0.113.9" {
		return geo.Location{Country: "DE", Region: "DE-BY"}
	}
	return geo.Location{}
}
func (fakeGeo) Close() error { return nil }

type memSink struct {
	mu     sync.Mutex
	events []Event
}

func (s *memSink) Add(e Event) bool {
	s.mu.Lock()
	s.events = append(s.events, e)
	s.mu.Unlock()
	return true
}

type allowAll struct{}

func (allowAll) Allow(string) bool { return true }

const chromeUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"

func newTestHandler(sites fakeSites, now time.Time) (*Handler, *memSink) {
	sink := &memSink{}
	return &Handler{
		Log:   slog.New(slog.NewTextHandler(io.Discard, nil)),
		Sites: sites, Salts: fakeSalts{}, Sessions: &MemorySessions{sessions: map[sessionKey]*Session{}, max: 1000},
		Sink: sink, Geo: fakeGeo{}, VisitorRate: allowAll{}, SiteRate: allowAll{},
		Hasher: ratelimit.NewKeyHasher(), Now: func() time.Time { return now },
	}, sink
}

func site(publicID string, hosts ...string) *Site {
	s := &Site{ID: uuid.New(), PublicID: publicID, IdentityMode: "cookieless", Key: []byte("k-" + publicID), hosts: map[string]bool{}}
	for _, h := range hosts {
		s.hosts[h] = true
	}
	return s
}

func send(h *Handler, body, origin, ip, ua string, hdr ...string) int {
	req := httptest.NewRequest("POST", "/e", strings.NewReader(body))
	req.Header.Set("Content-Type", "text/plain;charset=UTF-8")
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	req.Header.Set("User-Agent", ua)
	req.RemoteAddr = ip + ":51000"
	for i := 0; i+1 < len(hdr); i += 2 {
		req.Header.Set(hdr[i], hdr[i+1])
	}
	rec := httptest.NewRecorder()
	mux := http.NewServeMux()
	h.Routes(mux)
	mux.ServeHTTP(rec, req)
	return rec.Code
}

func TestEventAcceptedAndEnriched(t *testing.T) {
	sites := fakeSites{"s1": site("s1", "shop.example")}
	h, sink := newTestHandler(sites, time.Date(2026, 9, 26, 12, 0, 0, 0, time.UTC))

	code := send(h, `{"s":"s1","p":"/pricing?coupon=X","r":"www.google.de","w":1440,"u":{"utm_campaign":"fall"}}`,
		"https://www.shop.example", "203.0.113.9", chromeUA)
	if code != http.StatusAccepted || len(sink.events) != 1 {
		t.Fatalf("code %d, %d events", code, len(sink.events))
	}
	e := sink.events[0]
	if e.Name != "pageview" || e.Pathname != "/pricing" || e.Source != "Google" || e.Medium != "organic" ||
		e.Campaign != "fall" || e.Country != "DE" || e.Region != "DE-BY" || e.Device != "desktop" ||
		e.Browser != "Chrome" || e.LandingPage != "/pricing" || e.Referrer != "google.de" {
		t.Fatalf("unexpected event %+v", e)
	}

	// Second event in the same session inherits the entry attributes.
	send(h, `{"s":"s1","n":"signup","p":"/signup","pr":{"plan":"pro","email":"a@b.co"}}`, "https://shop.example", "203.0.113.9", chromeUA)
	e2 := sink.events[1]
	if e2.SessionID != e.SessionID || e2.VisitorID != e.VisitorID || e2.Source != "Google" || e2.LandingPage != "/pricing" {
		t.Fatalf("second event not in same session: %+v", e2)
	}
	if e2.Name != "signup" || e2.Props["plan"] != "pro" || e2.Props["email"] != "" {
		t.Fatalf("props not scrubbed: %+v", e2.Props)
	}
}

func TestSameBrowserDifferentSitesUnlinkable(t *testing.T) {
	sites := fakeSites{"a": site("a", "a.example"), "b": site("b", "b.example")}
	h, sink := newTestHandler(sites, time.Now())
	send(h, `{"s":"a","p":"/"}`, "https://a.example", "198.51.100.1", chromeUA)
	send(h, `{"s":"b","p":"/"}`, "https://b.example", "198.51.100.1", chromeUA)
	if len(sink.events) != 2 || sink.events[0].VisitorID == sink.events[1].VisitorID {
		t.Fatal("visitor IDs must differ across sites for the same browser")
	}
}

func TestEventsDropped(t *testing.T) {
	s := site("s1", "shop.example")
	gpcSite := site("g", "gpc.example")
	gpcSite.RespectGPC = true
	h, sink := newTestHandler(fakeSites{"s1": s, "g": gpcSite}, time.Now())

	cases := []struct {
		name, body, origin, ua string
		hdr                    []string
		code                   int
	}{
		{"unknown site", `{"s":"nope","p":"/"}`, "https://shop.example", chromeUA, nil, 202},
		{"foreign host", `{"s":"s1","p":"/"}`, "https://evil.example", chromeUA, nil, 202},
		{"lookalike host", `{"s":"s1","p":"/"}`, "https://shop.example.evil.com", chromeUA, nil, 202},
		{"bot", `{"s":"s1","p":"/"}`, "https://shop.example", "Googlebot/2.1", nil, 202},
		{"no user agent", `{"s":"s1","p":"/"}`, "https://shop.example", "", nil, 202},
		{"bad event name", `{"s":"s1","n":"<script>","p":"/"}`, "https://shop.example", chromeUA, nil, 202},
		{"gpc", `{"s":"g","p":"/"}`, "https://gpc.example", chromeUA, []string{"Sec-GPC", "1"}, 202},
		{"referrer spam", `{"s":"s1","p":"/","r":"www.semalt.com"}`, "https://shop.example", chromeUA, nil, 202},
		{"bad scroll depth", `{"s":"s1","n":"$scroll","p":"/","pr":{"d":250}}`, "https://shop.example", chromeUA, nil, 202},
		{"malformed", `{"s":`, "https://shop.example", chromeUA, nil, 400},
		{"oversized", `{"s":"s1","p":"/` + strings.Repeat("a", maxBody) + `"}`, "https://shop.example", chromeUA, nil, 413},
	}
	for _, c := range cases {
		if code := send(h, c.body, c.origin, "198.51.100.2", c.ua, c.hdr...); code != c.code {
			t.Errorf("%s: code %d, want %d", c.name, code, c.code)
		}
	}
	if len(sink.events) != 0 {
		t.Fatalf("%d events stored, want 0: %+v", len(sink.events), sink.events)
	}
}

type fakeDataCenters map[string]bool

func (f fakeDataCenters) IsDataCenter(ip string) bool { return f[ip] }
func (fakeDataCenters) Close() error                  { return nil }

func TestDataCenterTrafficDropped(t *testing.T) {
	h, sink := newTestHandler(fakeSites{"s1": site("s1", "shop.example")}, time.Now())
	h.DataCenters = fakeDataCenters{"3.5.140.2": true}
	send(h, `{"s":"s1","p":"/"}`, "https://shop.example", "3.5.140.2", chromeUA)
	if len(sink.events) != 0 {
		t.Fatal("a request from a data center was counted")
	}
	send(h, `{"s":"s1","p":"/"}`, "https://shop.example", "203.0.113.9", chromeUA)
	send(h, `{"s":"s1","n":"$scroll","p":"/","pr":{"d":80}}`, "https://shop.example", "203.0.113.9", chromeUA)
	if len(sink.events) != 2 || sink.events[1].Name != "$scroll" || sink.events[1].Props["depth"] != "80" {
		t.Fatalf("events = %+v", sink.events)
	}
}

func TestFirstPartyMode(t *testing.T) {
	s := site("fp", "fp.example")
	s.IdentityMode = "first_party"
	h, sink := newTestHandler(fakeSites{"fp": s}, time.Now())
	body := `{"s":"fp","p":"/","v":"AbCdEfGhIjKlMnOpQrStUv"}`
	send(h, body, "https://fp.example", "198.51.100.3", chromeUA)
	send(h, body, "https://fp.example", "192.0.2.77", "Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0")
	if sink.events[0].VisitorID != sink.events[1].VisitorID {
		t.Fatal("first-party ID should identify the visitor regardless of network or browser string")
	}
}

func TestRawClientDataNotInEvent(t *testing.T) {
	h, sink := newTestHandler(fakeSites{"s1": site("s1", "shop.example")}, time.Now())
	send(h, `{"s":"s1","p":"/"}`, "https://shop.example", "203.0.113.9", chromeUA)
	var buf bytes.Buffer
	for _, v := range []any{sink.events[0]} {
		buf.WriteString(strings.ToLower(strings.ReplaceAll(fmtAny(v), " ", "")))
	}
	for _, leak := range []string{"203.0.113.9", "mozilla", "applewebkit"} {
		if strings.Contains(buf.String(), leak) {
			t.Fatalf("stored event contains raw client data %q", leak)
		}
	}
}

func fmtAny(v any) string { return fmt.Sprintf("%+v", v) }

func TestRefTokenLinksToSession(t *testing.T) {
	s := site("s1", "shop.example")
	h, sink := newTestHandler(fakeSites{"s1": s}, time.Now())
	send(h, `{"s":"s1","p":"/pricing"}`, "https://shop.example", "203.0.113.9", chromeUA)

	req := httptest.NewRequest("POST", "/r", strings.NewReader(`{"s":"s1","p":"/pricing"}`))
	req.Header.Set("Origin", "https://shop.example")
	req.Header.Set("User-Agent", chromeUA)
	req.RemoteAddr = "203.0.113.9:1234"
	rec := httptest.NewRecorder()
	mux := http.NewServeMux()
	h.Routes(mux)
	mux.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK || rec.Header().Get("Access-Control-Allow-Origin") != "https://shop.example" {
		t.Fatalf("status %d, ACAO %q", rec.Code, rec.Header().Get("Access-Control-Allow-Origin"))
	}
	var out struct{ Ref string }
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	ref, err := attribution.Verify(s.Key, s.ID, out.Ref, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if ref.SessionID != sink.events[0].SessionID || ref.VisitorID != sink.events[0].VisitorID {
		t.Fatal("ref must point at the visitor's current session")
	}
	if len(sink.events) != 1 {
		t.Fatal("requesting a ref must not record an event")
	}
}

func TestRefRefusedForForeignOrigin(t *testing.T) {
	h, _ := newTestHandler(fakeSites{"s1": site("s1", "shop.example")}, time.Now())
	req := httptest.NewRequest("POST", "/r", strings.NewReader(`{"s":"s1","p":"/"}`))
	req.Header.Set("Origin", "https://evil.example")
	req.Header.Set("User-Agent", chromeUA)
	rec := httptest.NewRecorder()
	mux := http.NewServeMux()
	h.Routes(mux)
	mux.ServeHTTP(rec, req)
	if rec.Body.Len() != 0 || rec.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("foreign origin got a response: %d %q", rec.Code, rec.Body.String())
	}
}

type memVitals struct{ rows []Vitals }

func (m *memVitals) Add(v Vitals) bool { m.rows = append(m.rows, v); return true }

func TestVitalsEndpoint(t *testing.T) {
	s := site("s1", "shop.example")
	s.VitalsEnabled = true
	off := site("s2", "off.example")
	h, _ := newTestHandler(fakeSites{"s1": s, "s2": off}, time.Now())
	mv := &memVitals{}
	h.Vitals = mv

	post := func(body, origin string) int {
		req := httptest.NewRequest("POST", "/v", strings.NewReader(body))
		req.Header.Set("Origin", origin)
		req.Header.Set("User-Agent", chromeUA)
		req.RemoteAddr = "203.0.113.9:1"
		rec := httptest.NewRecorder()
		mux := http.NewServeMux()
		h.Routes(mux)
		mux.ServeHTTP(rec, req)
		return rec.Code
	}
	post(`{"s":"s1","p":"/pricing?x=1","lcp":2412.6,"cls":0.123456,"inp":-5,"fcp":1e9,"ttfb":180}`, "https://shop.example")
	post(`{"s":"s2","p":"/","lcp":1000}`, "https://off.example")          // vitals disabled for the site
	post(`{"s":"s1","p":"/","lcp":"slow"}`, "https://shop.example")       // malformed
	post(`{"s":"s1","p":"/","inp":-1,"cls":500}`, "https://shop.example") // nothing valid
	post(`{"s":"s1","p":"/","lcp":1000}`, "https://evil.example")         // foreign origin

	if len(mv.rows) != 1 {
		t.Fatalf("stored %d rows, want 1: %+v", len(mv.rows), mv.rows)
	}
	v := mv.rows[0]
	if v.Pathname != "/pricing" || *v.LCP != 2413 || *v.CLS != 0.1235 || v.INP != nil || v.FCP != nil || *v.TTFB != 180 {
		t.Fatalf("unexpected row %+v", v)
	}
}

// A pageview's response tells the tracker which optional scripts to load.
func TestPageviewFeatureFlags(t *testing.T) {
	none := site("n", "n.example")
	v := site("v", "v.example")
	v.VitalsEnabled = true
	hm := site("h", "h.example")
	hm.Heatmaps = true
	both := site("b", "b.example")
	both.VitalsEnabled, both.Heatmaps = true, true
	h, _ := newTestHandler(fakeSites{"n": none, "v": v, "h": hm, "b": both}, time.Now())
	mux := http.NewServeMux()
	h.Routes(mux)
	post := func(body, origin string) (int, string) {
		req := httptest.NewRequest("POST", "/e", strings.NewReader(body))
		req.Header.Set("Origin", origin)
		req.Header.Set("User-Agent", chromeUA)
		req.RemoteAddr = "203.0.113.9:1"
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec.Code, rec.Body.String()
	}
	for _, c := range []struct{ id, want string }{{"n", ""}, {"v", `{"v":1}`}, {"h", `{"h":1}`}, {"b", `{"v":1,"h":1}`}} {
		if code, body := post(`{"s":"`+c.id+`","p":"/"}`, "https://"+c.id+".example"); code != http.StatusAccepted || body != c.want {
			t.Errorf("site %s pageview: %d %q, want %q", c.id, code, body, c.want)
		}
	}
	// Other events don't carry the flags.
	for _, body := range []string{`{"s":"b","n":"Signup","p":"/"}`, `{"s":"b","n":"$scroll","p":"/","pr":{"d":40}}`} {
		if code, got := post(body, "https://b.example"); code != http.StatusAccepted || got != "" {
			t.Errorf("%s: %d %q, want no body", body, code, got)
		}
	}
}
