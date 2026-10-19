//go:build integration

package api_test

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"keen/internal/apikeys"
	"keen/internal/collector"
	"keen/internal/geo"
	"keen/internal/identity"
	"keen/internal/ratelimit"
	"keen/internal/secretbox"
)

type fixedGeo map[string]geo.Location

func (f fixedGeo) Locate(ip string) geo.Location { return f[ip] }
func (fixedGeo) Close() error                    { return nil }

// ingest runs the real collector pipeline against the env's databases.
type ingest struct {
	t      *testing.T
	srv    *httptest.Server
	writer *collector.BatchWriter
	vitals *collector.Batcher[collector.Vitals]
	clicks *collector.Batcher[collector.Click]
	bots   *collector.Batcher[collector.BotRequest]
	cancel context.CancelFunc
}

func (e *env) collector(locs fixedGeo) *ingest {
	e.t.Helper()
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	box, _ := secretbox.New(e.cfg.MasterKey)
	sites := collector.NewSiteCache(e.pool, box, log)
	if err := sites.Load(context.Background()); err != nil {
		e.t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	w := collector.NewBatchWriter(e.ch, log, 10_000, 10_000, time.Hour)
	go w.Run(ctx)
	vw := collector.NewVitalsWriter(e.ch, log, 10_000, 10_000, time.Hour)
	go vw.Run(ctx)
	cw := collector.NewClickWriter(e.ch, log, 10_000, 10_000, time.Hour)
	go cw.Run(ctx)
	bw := collector.NewBotWriter(e.ch, log, 10_000, 10_000, time.Hour)
	go bw.Run(ctx)
	h := &collector.Handler{
		Log: log, Sites: sites, Salts: identity.NewSalts(e.pool), Sessions: collector.NewMemorySessions(10_000),
		Sink: w, Vitals: vw, Clicks: cw, Bots: bw, Geo: locs, TrustProxy: true,
		VisitorRate: ratelimit.NewMemory(10_000, 10_000), SiteRate: ratelimit.NewMemory(100_000, 100_000),
		Hasher: ratelimit.NewKeyHasher(), Now: time.Now,
		KeyPepper: apikeys.Pepper(e.cfg.MasterKey), KeyRate: ratelimit.NewMemory(10_000, 10_000),
		Entries:            collector.CHSessionEntries{Conn: e.ch},
		CrawlerConnections: &collector.CrawlerConnections{Pool: e.pool},
	}
	mux := http.NewServeMux()
	h.Routes(mux)
	in := &ingest{t: e.t, srv: httptest.NewServer(mux), writer: w, vitals: vw, clicks: cw, bots: bw, cancel: cancel}
	e.t.Cleanup(in.srv.Close)
	return in
}

const testUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"

func (in *ingest) send(origin, ip, body string) {
	in.t.Helper()
	req, _ := http.NewRequest("POST", in.srv.URL+"/e", strings.NewReader(body))
	req.Header.Set("Content-Type", "text/plain;charset=UTF-8")
	req.Header.Set("Origin", origin)
	req.Header.Set("User-Agent", testUA)
	req.Header.Set("X-Forwarded-For", ip)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		in.t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusAccepted {
		in.t.Fatalf("collector status %d", res.StatusCode)
	}
}

// flush stops the writer, which drains the buffer into ClickHouse.
func (in *ingest) flush() {
	in.cancel()
	in.writer.Wait()
	in.vitals.Wait()
	in.clicks.Wait()
	in.bots.Wait()
}

func TestIngestAndStats(t *testing.T) {
	e := newEnv(t)
	u := e.signup("stats@example.com")
	site := u.createSite("stats.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)

	// 12 visitors from Germany/Bavaria via Google; 6 from France via Reddit
	// (two pages each); 2 from Luxembourg direct (under k=5).
	locs := fixedGeo{}
	in := e.collector(locs)
	send := func(n int, prefix string, loc geo.Location, body string) {
		for i := range n {
			ip := fmt.Sprintf("%s.%d", prefix, i+1)
			locs[ip] = loc
			in.send("https://stats.example", ip, body)
		}
	}
	send(12, "203.0.113", geo.Location{Country: "DE", Region: "DE-BY"}, `{"s":"`+publicID+`","p":"/","r":"www.google.com"}`)
	send(6, "198.51.100", geo.Location{Country: "FR"}, `{"s":"`+publicID+`","p":"/blog","r":"reddit.com"}`)
	send(6, "198.51.100", geo.Location{Country: "FR"}, `{"s":"`+publicID+`","p":"/pricing"}`)
	send(2, "192.0.2", geo.Location{Country: "LU"}, `{"s":"`+publicID+`","p":"/"}`)
	// Foreign origin: must be ignored.
	in.send("https://evil.example", "192.0.2.200", `{"s":"`+publicID+`","p":"/"}`)
	in.flush()

	base := "/api/v1/sites/" + siteID

	ov := u.must(http.StatusOK, "GET", base+"/stats/overview?period=today", nil).Body["current"].(map[string]any)
	if ov["visitors"].(float64) != 20 || ov["sessions"].(float64) != 20 || ov["pageviews"].(float64) != 26 {
		t.Fatalf("overview = %v", ov)
	}
	// 6 of 20 sessions viewed two pages.
	if br := ov["bounce_rate"].(float64); br < 0.69 || br > 0.71 {
		t.Fatalf("bounce rate = %v, want 0.7", br)
	}

	src := u.must(http.StatusOK, "GET", base+"/stats/breakdown/source?period=today", nil).Body
	// Direct has only 2 visitors (< k). Folding it alone would leave an Other
	// of 2 that could be derived from the total, so Reddit (6) is folded too.
	rows := src["rows"].([]any)
	other := src["other"].(map[string]any)
	if len(rows) != 1 || rows[0].(map[string]any)["value"] != "Google" ||
		other["visitors"].(float64) != 8 || src["other_groups"].(float64) != 2 {
		t.Fatalf("sources = %v", src)
	}

	countries := u.must(http.StatusOK, "GET", base+"/stats/breakdown/country?period=today", nil).Body
	for _, r := range countries["rows"].([]any) {
		if r.(map[string]any)["value"] == "LU" {
			t.Fatalf("country under threshold exposed: %v", countries)
		}
	}
	if other := countries["other"].(map[string]any); other["visitors"].(float64) < 5 {
		t.Fatalf("other bucket below threshold: %v", other)
	}

	// Filtering to a segment under k redacts the totals.
	lu := u.must(http.StatusOK, "GET", base+"/stats/overview?period=today&f.country=LU", nil).Body["current"].(map[string]any)
	if lu["suppressed"] != true || lu["visitors"] != nil {
		t.Fatalf("filtered small segment not suppressed: %v", lu)
	}
	de := u.must(http.StatusOK, "GET", base+"/stats/overview?period=today&f.country=DE", nil).Body["current"].(map[string]any)
	if de["visitors"].(float64) != 12 {
		t.Fatalf("DE segment = %v", de)
	}

	pages := u.must(http.StatusOK, "GET", base+"/stats/pages?period=today", nil).Body["rows"].([]any)
	byPage := map[string]map[string]any{}
	for _, p := range pages {
		m := p.(map[string]any)
		byPage[m["value"].(string)] = m
	}
	if byPage["/"]["entries"].(float64) != 14 || byPage["/pricing"]["exits"].(float64) != 6 || byPage["/blog"]["exits"].(float64) != 0 {
		t.Fatalf("pages = %v", pages)
	}

	rt := u.must(http.StatusOK, "GET", base+"/stats/realtime", nil).Body
	if rt["visitors"].(float64) != 20 {
		t.Fatalf("realtime visitors = %v", rt["visitors"])
	}
	locations := rt["geo"].(map[string]any)["locations"].([]any)
	got := map[string]float64{}
	for _, l := range locations {
		m := l.(map[string]any)
		key := m["country"].(string)
		if r, ok := m["region"].(string); ok {
			key += "/" + r
		}
		got[key] = m["visitors"].(float64)
	}
	if got["DE/DE-BY"] != 12 || got["FR"] != 6 || len(got) != 2 {
		t.Fatalf("geo = %v", locations)
	}
	if rt["geo"].(map[string]any)["other_visitors"] != nil {
		t.Fatalf("2 LU visitors should be reported as 'a few', got %v", rt["geo"])
	}

	ts := u.must(http.StatusOK, "GET", base+"/stats/timeseries?period=today", nil).Body
	if ts["interval"] != "hour" || len(ts["points"].([]any)) != 24 {
		t.Fatalf("timeseries = %v", ts)
	}

	st := u.must(http.StatusOK, "GET", base+"/install-status", nil).Body
	if st["has_events"] != true {
		t.Fatalf("install status = %v", st)
	}

	u.must(http.StatusBadRequest, "GET", base+"/stats/overview?period=forever", nil)
	u.must(http.StatusNotFound, "GET", base+"/stats/breakdown/email", nil)
}
