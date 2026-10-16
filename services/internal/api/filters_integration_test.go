//go:build integration

package api_test

import (
	"context"
	"encoding/binary"
	"net/http"
	"net/url"
	"testing"
	"time"

	"github.com/google/uuid"
)

// visit is one seeded visit: its pages in order, plus custom events.
type visit struct {
	at      time.Time
	pages   []string
	events  []string
	source  string
	country string
	device  string
}

// seedVisits writes each visit n times (distinct visitors and sessions).
func seedVisits(t *testing.T, e *env, siteID uuid.UUID, n int, v visit) {
	t.Helper()
	ctx := context.Background()
	b, err := e.ch.PrepareBatch(ctx, `INSERT INTO events (site_id, ts, event_id, name, visitor_id, session_id, pathname, props,
		source, medium, campaign, referrer_domain, landing_page, country, region, device_type, browser, os)`)
	if err != nil {
		t.Fatal(err)
	}
	device := v.device
	if device == "" {
		device = "desktop"
	}
	for range n {
		id := uuid.New()
		vid, sid := binary.BigEndian.Uint64(id[:8]), binary.BigEndian.Uint64(id[8:])
		ts := v.at
		add := func(name, path string) {
			if err := b.Append(siteID, ts, uuid.New(), name, vid, sid, path, map[string]string{},
				v.source, "", "", "", v.pages[0], v.country, "", device, "Chrome", "Windows"); err != nil {
				t.Fatal(err)
			}
			ts = ts.Add(time.Second)
		}
		for _, p := range v.pages {
			add("pageview", p)
		}
		for _, ev := range v.events {
			add(ev, v.pages[len(v.pages)-1])
		}
	}
	if err := b.Send(); err != nil {
		t.Fatal(err)
	}
}

func num(t *testing.T, m map[string]any, key string) float64 {
	t.Helper()
	f, ok := m[key].(float64)
	if !ok {
		t.Fatalf("%s is %v in %v", key, m[key], m)
	}
	return f
}

func TestAdvancedFilters(t *testing.T) {
	e := newEnv(t)
	u := e.signup("filters@example.com")
	site := u.createSite("filters.example")
	siteID := uuid.MustParse(site["id"].(string))
	base := "/api/v1/sites/" + siteID.String()
	u.must(http.StatusOK, "PATCH", base, map[string]any{"timezone": "UTC"})

	day := time.Now().UTC().Truncate(24*time.Hour).AddDate(0, 0, -1)
	at := day.Add(10 * time.Hour) // every visit starts at 10:00 UTC
	seedVisits(t, e, siteID, 10, visit{at: at, pages: []string{"/", "/pricing"}, source: "Google", country: "DE"})
	seedVisits(t, e, siteID, 8, visit{at: at, pages: []string{"/blog"}, source: "Reddit", country: "FR", device: "mobile"})
	seedVisits(t, e, siteID, 6, visit{at: at, pages: []string{"/blog/post"}, events: []string{"Signup"}, country: "US"})
	// A week earlier: half of Google, all of Reddit.
	week := at.AddDate(0, 0, -7)
	seedVisits(t, e, siteID, 5, visit{at: week, pages: []string{"/"}, source: "Google", country: "DE"})
	seedVisits(t, e, siteID, 8, visit{at: week, pages: []string{"/blog"}, source: "Reddit", country: "FR"})

	d := day.Format(time.DateOnly)
	period := "period=custom&from=" + d + "&to=" + d
	visitors := func(filters string) float64 {
		t.Helper()
		ov := u.must(http.StatusOK, "GET", base+"/stats/overview?"+period+filters, nil).Body["current"].(map[string]any)
		return num(t, ov, "visitors")
	}

	for _, c := range []struct {
		filters string
		want    float64
	}{
		{"", 24},
		{"&f.country=DE&f.country=FR", 18},
		{"&f.country.is_not=DE", 14},
		{"&f.page.contains=BLOG", 14}, // case-insensitive
		{"&f.page.starts_with=/blog", 14},
		{"&f.page.not_contains=blog", 10},
		{"&f.exit_page=/pricing", 10},
		{"&f.entry_page.is_not=/", 14},
		{"&f.event=Signup", 6},
		{"&f.event.is_not=Signup", 18},
		{"&f.hour_of_day=10", 24},
		{"&f.device=mobile&f.source=Reddit", 8},
	} {
		if got := visitors(c.filters); got != c.want {
			t.Errorf("%q: visitors = %v, want %v", c.filters, got, c.want)
		}
	}

	// Goal filters resolve the site's goals.
	g := u.must(http.StatusCreated, "POST", base+"/goals", map[string]any{"name": "Pricing", "kind": "page", "match": "/pricing"}).Body
	if got := visitors("&f.goal=" + g["id"].(string)); got != 10 {
		t.Errorf("goal filter: visitors = %v, want 10", got)
	}
	if got := visitors("&f.goal.is_not=" + g["id"].(string)); got != 14 {
		t.Errorf("negated goal filter: visitors = %v, want 14", got)
	}
	u.must(http.StatusBadRequest, "GET", base+"/stats/overview?"+period+"&f.goal="+uuid.NewString(), nil)
	u.must(http.StatusBadRequest, "GET", base+"/stats/overview?"+period+"&f.page.like=x", nil)
	u.must(http.StatusBadRequest, "GET", base+"/stats/timeseries?"+period+"&interval=year", nil)

	// Small segments stay hidden whatever the operator.
	us := u.must(http.StatusOK, "GET", base+"/stats/overview?"+period+"&f.country=US&f.event.is_not=Signup", nil).Body["current"].(map[string]any)
	if us["suppressed"] != true {
		t.Errorf("empty segment not suppressed: %v", us)
	}

	// Breakdowns by visit and time dimensions.
	entries := u.must(http.StatusOK, "GET", base+"/stats/breakdown/entry_page?"+period, nil).Body["rows"].([]any)
	got := map[string]float64{}
	for _, r := range entries {
		m := r.(map[string]any)
		got[m["value"].(string)] = num(t, m, "visitors")
	}
	if got["/"] != 10 || got["/blog"] != 8 || got["/blog/post"] != 6 {
		t.Errorf("entry pages = %v", got)
	}
	hours := u.must(http.StatusOK, "GET", base+"/stats/breakdown/hour_of_day?"+period, nil).Body["rows"].([]any)
	if len(hours) != 1 || hours[0].(map[string]any)["value"] != "10" {
		t.Errorf("hour of day = %v", hours)
	}

	// Hour × weekday heatmap.
	cells := u.must(http.StatusOK, "GET", base+"/stats/hourly?"+period, nil).Body["cells"].([]any)
	if len(cells) != 168 {
		t.Fatalf("hourly cells = %d", len(cells))
	}
	wd := int(day.Weekday()+6)%7 + 1
	for _, c := range cells {
		m := c.(map[string]any)
		want := 0.0
		if int(m["weekday"].(float64)) == wd && m["hour"].(float64) == 10 {
			want = 24
		}
		if num(t, m, "visitors") != want {
			t.Errorf("cell %v: visitors = %v, want %v", m, m["visitors"], want)
		}
	}

	// Comparison with a custom period a week earlier.
	w := week.Format(time.DateOnly)
	cmp := "&compare=custom&compare_from=" + w + "&compare_to=" + w
	ov := u.must(http.StatusOK, "GET", base+"/stats/overview?"+period+cmp, nil).Body
	if num(t, ov["previous"].(map[string]any), "visitors") != 13 || ov["compare"].(map[string]any)["available"] != true {
		t.Errorf("overview comparison = %v", ov)
	}
	src := u.must(http.StatusOK, "GET", base+"/stats/breakdown/source?"+period+cmp, nil).Body
	prev := map[string]any{}
	for _, r := range src["rows"].([]any) {
		m := r.(map[string]any)
		prev[m["value"].(string)] = m["previous"]
	}
	if p, ok := prev["Google"].(map[string]any); !ok || num(t, p, "visitors") != 5 {
		t.Errorf("Google previous = %v", prev["Google"])
	}
	if p, ok := prev["Reddit"].(map[string]any); !ok || num(t, p, "visitors") != 8 {
		t.Errorf("Reddit previous = %v", prev["Reddit"])
	}
	if prev[""] != nil {
		t.Errorf("direct had no visits a week earlier, previous = %v", prev[""])
	}

	ts := u.must(http.StatusOK, "GET", base+"/stats/timeseries?"+period+"&interval=hour"+cmp, nil).Body
	if len(ts["points"].([]any)) != 24 || len(ts["compare_points"].([]any)) != 24 {
		t.Fatalf("hourly comparison = %v", ts)
	}
	if v := num(t, ts["compare_points"].([]any)[10].(map[string]any), "visitors"); v != 13 {
		t.Errorf("compare point at 10:00 = %v, want 13", v)
	}
	u.must(http.StatusBadRequest, "GET", base+"/stats/overview?"+period+"&compare=custom", nil)
}

func TestAggregateFallbackAndYearOverYear(t *testing.T) {
	e := newEnv(t)
	u := e.signup("yoy@example.com")
	site := u.createSite("yoy.example")
	siteID := uuid.MustParse(site["id"].(string))
	base := "/api/v1/sites/" + siteID.String()
	u.must(http.StatusOK, "PATCH", base, map[string]any{"timezone": "UTC", "raw_retention_days": 30})

	recent := time.Now().UTC().Truncate(24*time.Hour).AddDate(0, 0, -2)
	old := recent.AddDate(-1, 0, 0)
	seedVisits(t, e, siteID, 9, visit{at: recent.Add(9 * time.Hour), pages: []string{"/"}, source: "Google", country: "DE"})
	seedVisits(t, e, siteID, 12, visit{at: old.Add(9 * time.Hour), pages: []string{"/", "/a"}, source: "Google", country: "DE"})
	seedVisits(t, e, siteID, 7, visit{at: old.Add(15 * time.Hour), pages: []string{"/"}, source: "Bing", country: "FR"})

	// A period older than the raw retention reads the hourly aggregates.
	o := old.Format(time.DateOnly)
	oldPeriod := "period=custom&from=" + o + "&to=" + o
	cur := u.must(http.StatusOK, "GET", base+"/stats/overview?"+oldPeriod, nil).Body["current"].(map[string]any)
	if num(t, cur, "visitors") != 19 || num(t, cur, "pageviews") != 31 || cur["aggregated"] != true || cur["bounce_rate"] != nil {
		t.Fatalf("aggregated overview = %v", cur)
	}
	de := u.must(http.StatusOK, "GET", base+"/stats/overview?"+oldPeriod+"&f.country=DE", nil).Body["current"].(map[string]any)
	if num(t, de, "visitors") != 12 || de["aggregated"] != true {
		t.Fatalf("aggregated DE overview = %v", de)
	}
	src := u.must(http.StatusOK, "GET", base+"/stats/breakdown/source?"+oldPeriod, nil).Body["rows"].([]any)
	if len(src) != 2 || src[0].(map[string]any)["value"] != "Google" || num(t, src[0].(map[string]any), "visitors") != 12 {
		t.Fatalf("aggregated sources = %v", src)
	}
	months := u.must(http.StatusOK, "GET", base+"/stats/timeseries?"+oldPeriod+"&interval=month", nil).Body["points"].([]any)
	if len(months) != 1 || num(t, months[0].(map[string]any), "visitors") != 19 {
		t.Fatalf("aggregated months = %v", months)
	}

	// Year over year: the recent day against the same day a year earlier.
	r := recent.Format(time.DateOnly)
	period := "period=custom&from=" + r + "&to=" + r
	ov := u.must(http.StatusOK, "GET", base+"/stats/overview?"+period+"&compare=year", nil).Body
	info := ov["compare"].(map[string]any)
	if info["mode"] != "year" || info["from"] != o || info["available"] != true || num(t, ov["previous"].(map[string]any), "visitors") != 19 {
		t.Fatalf("year over year = %v", ov)
	}
	hourly := u.must(http.StatusOK, "GET", base+"/stats/timeseries?"+period+"&interval=hour&compare=year", nil).Body
	cp := hourly["compare_points"].([]any)
	if num(t, cp[9].(map[string]any), "visitors") != 12 || num(t, cp[15].(map[string]any), "visitors") != 7 {
		t.Fatalf("hourly year over year = %v", cp)
	}

	// Filters the aggregates can't answer mark the comparison unavailable.
	q := url.Values{"compare": {"year"}, "f.country.is_not": {"FR"}}
	ov = u.must(http.StatusOK, "GET", base+"/stats/overview?"+period+"&"+q.Encode(), nil).Body
	if info := ov["compare"].(map[string]any); info["available"] != false || info["note"] == nil {
		t.Fatalf("unavailable comparison = %v", ov["compare"])
	}
	br := u.must(http.StatusOK, "GET", base+"/stats/breakdown/source?"+period+"&"+q.Encode(), nil).Body
	if br["compare"].(map[string]any)["available"] != false {
		t.Fatalf("breakdown comparison = %v", br)
	}
	for _, row := range br["rows"].([]any) {
		if row.(map[string]any)["previous"] != nil {
			t.Fatalf("unavailable comparison has numbers: %v", row)
		}
	}
}
