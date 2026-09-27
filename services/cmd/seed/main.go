// Command seed generates synthetic traffic for development and demos.
//
//	go run ./cmd/seed history -site <public id> -days 60     # past traffic, written to ClickHouse
//	go run ./cmd/seed live    -site <public id> -rate 3       # live events sent through the collector
//
// Live mode needs the collector started with KEEN_TRUST_PROXY=true so the
// simulated client addresses (real public IPs sampled from the GeoIP
// database, for realistic countries) are used for geolocation. Never point
// this at production.
package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"flag"
	"fmt"
	"log/slog"
	"math"
	"math/rand/v2"
	"net/http"
	"net/netip"
	"os"
	"os/signal"
	"strings"
	"sync/atomic"
	"time"

	"github.com/google/uuid"

	"keen/internal/ch"
	"keen/internal/collector"
	"keen/internal/config"
	"keen/internal/db"
	"keen/internal/geo"
	"keen/internal/sources"
	"keen/internal/ua"
)

func main() {
	if len(os.Args) < 2 || (os.Args[1] != "history" && os.Args[1] != "live") {
		fmt.Fprintln(os.Stderr, "usage: seed history|live -site <public id> [flags]")
		os.Exit(2)
	}
	mode := os.Args[1]
	fs := flag.NewFlagSet(mode, flag.ExitOnError)
	publicID := fs.String("site", "", "public site ID (data-site)")
	days := fs.Int("days", 60, "history: days of traffic to generate")
	perDay := fs.Int("visitors", 400, "history: average visitors per day")
	rate := fs.Float64("rate", 3, "live: new visitors per second")
	collectorURL := fs.String("collector", "http://localhost:8081", "live: collector base URL")
	_ = fs.Parse(os.Args[2:])
	if *publicID == "" {
		fmt.Fprintln(os.Stderr, "-site is required")
		os.Exit(2)
	}

	cfg, err := config.Load()
	if err != nil {
		fail(err)
	}
	if cfg.IsProd() {
		fail(fmt.Errorf("refusing to seed a production environment"))
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()

	pool, err := db.OpenPostgres(ctx, cfg.PostgresURL)
	if err != nil {
		fail(err)
	}
	var siteID uuid.UUID
	var host, currency string
	if err := pool.QueryRow(ctx, `
		SELECT s.id, (SELECT hostname FROM site_domains d WHERE d.site_id = s.id ORDER BY created_at LIMIT 1), s.currency
		FROM sites s WHERE s.public_id = $1 AND s.deleted_at IS NULL`, *publicID).Scan(&siteID, &host, &currency); err != nil {
		fail(fmt.Errorf("site %q not found: %w", *publicID, err))
	}
	pool.Close()

	locator, err := geo.Open(cfg.GeoIPPath)
	if err != nil {
		fail(err)
	}
	ips := sampleIPs(locator)
	if len(ips) == 0 {
		fmt.Fprintln(os.Stderr, "warning: no GeoIP database (KEEN_GEOIP_PATH); visitors will have no country and the globe will stay empty")
	}

	switch mode {
	case "history":
		history(ctx, cfg, siteID, host, currency, *days, *perDay, ips, locator)
	case "live":
		live(ctx, *collectorURL, *publicID, host, *rate, ips)
	}
}

func fail(err error) {
	fmt.Fprintln(os.Stderr, "seed:", err)
	os.Exit(1)
}

// weighted picks keys by weight.
type weighted[T any] struct {
	items []T
	cum   []float64
}

func newWeighted[T any](pairs ...any) weighted[T] {
	var w weighted[T]
	total := 0.0
	for i := 0; i < len(pairs); i += 2 {
		total += float64(pairs[i+1].(int))
		w.items = append(w.items, pairs[i].(T))
		w.cum = append(w.cum, total)
	}
	return w
}

func (w weighted[T]) pick() T {
	r := rand.Float64() * w.cum[len(w.cum)-1]
	for i, c := range w.cum {
		if r < c {
			return w.items[i]
		}
	}
	return w.items[len(w.items)-1]
}

type arrival struct {
	referrer string
	utm      map[string]string
	landing  []string
}

var (
	arrivals = newWeighted[arrival](
		arrival{"www.google.com", nil, []string{"/", "/blog/privacy-first-analytics", "/pricing", "/blog/ga4-alternatives"}}, 34,
		arrival{"", nil, []string{"/", "/pricing", "/login"}}, 18,
		arrival{"www.reddit.com", nil, []string{"/blog/why-we-dropped-cookies", "/"}}, 8,
		arrival{"news.ycombinator.com", nil, []string{"/blog/why-we-dropped-cookies", "/"}}, 5,
		arrival{"t.co", nil, []string{"/", "/changelog"}}, 5,
		arrival{"www.linkedin.com", nil, []string{"/", "/customers"}}, 4,
		arrival{"chatgpt.com", nil, []string{"/", "/docs/getting-started", "/pricing"}}, 5,
		arrival{"", map[string]string{"utm_source": "newsletter", "utm_medium": "email", "utm_campaign": "september-update"}, []string{"/changelog", "/pricing"}}, 6,
		arrival{"www.producthunt.com", nil, []string{"/"}}, 3,
		arrival{"github.com", nil, []string{"/docs/getting-started", "/docs/api"}}, 3,
		arrival{"www.bing.com", nil, []string{"/", "/pricing"}}, 3,
		arrival{"duckduckgo.com", nil, []string{"/", "/blog/privacy-first-analytics"}}, 3,
		arrival{"", map[string]string{"utm_source": "google", "utm_medium": "cpc", "utm_campaign": "brand"}, []string{"/", "/pricing"}}, 3,
	)
	nextPages = []string{"/pricing", "/features", "/docs/getting-started", "/customers", "/signup", "/blog/privacy-first-analytics", "/about"}
	countries = newWeighted[string]("US", 30, "DE", 10, "GB", 8, "FR", 7, "CA", 5, "IN", 5, "NL", 4, "BR", 4, "ES", 3,
		"AU", 3, "JP", 3, "SE", 2, "IT", 2, "PL", 2, "CH", 2, "MX", 2, "SG", 1, "ZA", 1, "KR", 1, "AR", 1, "NG", 1, "PT", 1, "IE", 1)
	userAgents = newWeighted[[2]any](
		[2]any{"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", 1440}, 30,
		[2]any{"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15", 1512}, 18,
		[2]any{"Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1", 390}, 22,
		[2]any{"Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36", 412}, 14,
		[2]any{"Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0", 1920}, 6,
		[2]any{"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0", 1366}, 7,
		[2]any{"Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1", 820}, 3,
	)
)

// sampleIPs draws random public IPv4 addresses and groups them by country.
func sampleIPs(l geo.Locator) map[string][]string {
	out := map[string][]string{}
	for range 300_000 {
		var b [4]byte
		binary.BigEndian.PutUint32(b[:], rand.Uint32())
		addr := netip.AddrFrom4(b)
		if !addr.IsGlobalUnicast() || addr.IsPrivate() {
			continue
		}
		if c := l.Locate(addr.String()).Country; c != "" && len(out[c]) < 400 {
			out[c] = append(out[c], addr.String())
		}
	}
	return out
}

func pickIP(ips map[string][]string) string {
	for range 10 {
		if pool := ips[countries.pick()]; len(pool) > 0 {
			return pool[rand.IntN(len(pool))]
		}
	}
	// No GeoIP database: still vary the address so visitors are distinct
	// (their location will be unknown).
	for {
		var b [4]byte
		binary.BigEndian.PutUint32(b[:], rand.Uint32())
		if addr := netip.AddrFrom4(b); addr.IsGlobalUnicast() && !addr.IsPrivate() {
			return addr.String()
		}
	}
}

// visit is one simulated session: a landing page and a few more pages.
type visit struct {
	arr   arrival
	pages []string
	ua    string
	width int
	ip    string
	event string // custom event fired during the visit, if any
}

func newVisit(ips map[string][]string) visit {
	a := arrivals.pick()
	u := userAgents.pick()
	v := visit{arr: a, ua: u[0].(string), width: u[1].(int), ip: pickIP(ips)}
	v.pages = []string{a.landing[rand.IntN(len(a.landing))]}
	for rand.Float64() < 0.55 && len(v.pages) < 6 {
		v.pages = append(v.pages, nextPages[rand.IntN(len(nextPages))])
	}
	if strings.Contains(strings.Join(v.pages, " "), "/signup") && rand.Float64() < 0.5 {
		v.event = "Signup"
	}
	return v
}

func history(ctx context.Context, cfg config.Config, siteID uuid.UUID, host, currency string, days, perDay int, ips map[string][]string, l geo.Locator) {
	conn, err := ch.Open(ctx, cfg.ClickHouseURL)
	if err != nil {
		fail(err)
	}
	log := slog.New(slog.NewTextHandler(os.Stderr, nil))
	wctx, cancel := context.WithCancel(context.Background())
	w := collector.NewBatchWriter(conn, log, 50_000, 20_000, time.Second)
	go w.Run(wctx)

	own := func(h string) bool { return h == host }
	rev := &revenueSeed{siteID: siteID, currency: currency}
	start := time.Now().UTC().Truncate(24*time.Hour).AddDate(0, 0, -days+1)
	total := 0
	for d := range days {
		day := start.AddDate(0, 0, d)
		// Gentle growth, weekday seasonality and noise.
		n := float64(perDay) * (0.7 + 0.6*float64(d)/float64(max(days, 1)))
		if wd := day.Weekday(); wd == time.Saturday || wd == time.Sunday {
			n *= 0.65
		}
		n *= 0.85 + 0.3*rand.Float64()
		for range int(n) {
			v := newVisit(ips)
			// Daytime-weighted arrival hour.
			hour := int(math.Mod(14+rand.NormFloat64()*4.5+24, 24))
			ts := day.Add(time.Duration(hour)*time.Hour + time.Duration(rand.IntN(3600))*time.Second)
			if ts.After(time.Now()) {
				continue
			}
			rev.maybeConvert(w, writeVisit(w, siteID, v, ts, own, l))
			total++
		}
		if ctx.Err() != nil {
			break
		}
	}
	cancel()
	w.Wait()
	if err := rev.flush(ctx, conn); err != nil {
		fail(err)
	}
	fmt.Printf("wrote %d visits and %d paying customers over %d days for %s\n", total, rev.count, days, host)
}

func writeVisit(w *collector.BatchWriter, siteID uuid.UUID, v visit, ts time.Time, own func(string) bool, l geo.Locator) seededSession {
	d := ua.Parse(v.ua, v.width)
	loc := l.Locate(v.ip)
	src := sourcesClassify(v.arr, own)
	entry := collector.Entry{
		Source: src[0], Medium: src[1], Campaign: v.arr.utm["utm_campaign"], Referrer: src[2],
		LandingPage: v.pages[0], Country: loc.Country, Region: loc.Region,
		Device: d.Device, Browser: d.Browser, OS: d.OS,
	}
	visitor, session := rand.Uint64()|1, rand.Uint64()|1
	out := seededSession{visitor: visitor, session: session, entry: entry, pages: v.pages, start: ts}
	for i, p := range v.pages {
		row := syntheticVitals(siteID, ts.Add(time.Duration(i)*time.Minute), session, p, d.Device, loc.Country)
		if i == 0 {
			out.landingLCP = *(row[6].(*float32))
		}
		out.vitals = append(out.vitals, row)
	}
	for i, p := range v.pages {
		w.Add(collector.Event{SiteID: siteID, TS: ts, ID: uuid.Must(uuid.NewV7()), Name: "pageview",
			VisitorID: visitor, SessionID: session, Pathname: p, Entry: entry})
		if i == len(v.pages)-1 && v.event != "" {
			w.Add(collector.Event{SiteID: siteID, TS: ts.Add(5 * time.Second), ID: uuid.Must(uuid.NewV7()), Name: v.event,
				VisitorID: visitor, SessionID: session, Pathname: p, Props: map[string]string{"plan": "starter"}, Entry: entry})
		}
		out.lastAt = ts
		ts = ts.Add(time.Duration(15+rand.IntN(150)) * time.Second)
	}
	return out
}

func live(ctx context.Context, base, publicID, host string, rate float64, ips map[string][]string) {
	fmt.Printf("sending live traffic for %s to %s (~%.1f visitors/s); Ctrl+C to stop\n", host, base, rate)
	client := &http.Client{Timeout: 5 * time.Second}
	var failures atomic.Int64
	send := func(v visit, page string, first bool, event string) {
		body := map[string]any{"s": publicID, "p": page, "w": v.width, "u": v.arr.utm}
		if first {
			body["r"] = v.arr.referrer
		}
		if event != "" {
			body["n"] = event
		}
		b, _ := json.Marshal(body)
		req, _ := http.NewRequest("POST", base+"/e", bytes.NewReader(b))
		req.Header.Set("Content-Type", "text/plain;charset=UTF-8")
		req.Header.Set("Origin", "https://"+host)
		req.Header.Set("User-Agent", v.ua)
		req.Header.Set("X-Forwarded-For", v.ip)
		res, err := client.Do(req)
		if err != nil {
			// Report the first failure and then every 50th, so a wrong -collector
			// URL is obvious instead of silently sending nothing.
			if n := failures.Add(1); n == 1 || n%50 == 0 {
				fmt.Fprintf(os.Stderr, "send failed (%d so far): %v\n  check -collector (inside Docker use http://collector:8081)\n", n, err)
			}
			return
		}
		res.Body.Close()
	}
	tick := time.NewTicker(time.Duration(float64(time.Second) / rate))
	defer tick.Stop()
	sent := 0
	for {
		select {
		case <-ctx.Done():
			fmt.Printf("\nsent %d visits\n", sent)
			return
		case <-tick.C:
		}
		v := newVisit(ips)
		sent++
		go func() {
			for i, p := range v.pages {
				send(v, p, i == 0, "")
				if i == len(v.pages)-1 && v.event != "" {
					send(v, p, false, v.event)
				}
				time.Sleep(time.Duration(5+rand.IntN(25)) * time.Second)
			}
		}()
	}
}

// sourcesClassify returns source, medium and referrer exactly as the
// collector would classify the arrival.
func sourcesClassify(a arrival, own func(string) bool) [3]string {
	r := sources.Classify(sources.Input{
		ReferrerHost: a.referrer, UTMSource: a.utm["utm_source"], UTMMedium: a.utm["utm_medium"],
		UTMCampaign: a.utm["utm_campaign"],
	}, own)
	return [3]string{r.Source, r.Medium, r.Referrer}
}
