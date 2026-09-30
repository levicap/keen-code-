//go:build integration

package api_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
)

func TestFunnelWindowAndJourneys(t *testing.T) {
	e := newEnv(t)
	u := e.signup("journeys@example.com")
	site := u.createSite("journeys.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)
	base := "/api/v1/sites/" + siteID

	in := e.collector(fixedGeo{})
	visit := func(n int, prefix string, steps ...string) {
		for i := range n {
			ip := fmt.Sprintf("%s.%d", prefix, i+1)
			for _, s := range steps {
				body := `{"s":"` + publicID + `","p":"` + s + `"}`
				if name, ok := strings.CutPrefix(s, "@"); ok {
					body = `{"s":"` + publicID + `","n":"` + name + `","p":"/signup"}`
				}
				in.send("https://journeys.example", ip, body)
			}
		}
	}
	visit(8, "203.0.113", "/", "/pricing", "/signup", "@Signup") // convert
	visit(6, "198.51.100", "/", "/pricing")                      // leave on pricing
	visit(2, "192.0.2", "/", "/secret-page")                     // under k
	in.flush()

	// Funnel with a 30-minute window, counted per visitor.
	f := u.must(http.StatusCreated, "POST", base+"/funnels", map[string]any{"name": "Signup", "window_seconds": 1800,
		"steps": []map[string]string{{"name": "Pricing", "kind": "page", "match": "/pricing"}, {"name": "Signup", "kind": "event", "match": "Signup"}}}).Body
	if f["window_seconds"].(float64) != 1800 {
		t.Fatalf("window = %v", f["window_seconds"])
	}
	u.must(http.StatusUnprocessableEntity, "POST", base+"/funnels", map[string]any{"name": "Bad", "window_seconds": 42,
		"steps": []map[string]string{{"name": "A", "kind": "page", "match": "/"}, {"name": "B", "kind": "page", "match": "/pricing"}}})
	fs := u.must(http.StatusOK, "GET", base+"/stats/funnels/"+f["id"].(string)+"?period=today", nil).Body["steps"].([]any)
	s0, s1 := fs[0].(map[string]any), fs[1].(map[string]any)
	if s0["visitors"].(float64) != 14 || s1["visitors"].(float64) != 8 || s1["step_rate"].(float64) < 0.57 {
		t.Fatalf("funnel steps = %v", fs)
	}

	goal := u.must(http.StatusCreated, "POST", base+"/goals", map[string]string{"name": "Signup", "kind": "event", "match": "Signup"}).Body

	// From the entry page, with the conversion goal.
	j := u.must(http.StatusOK, "GET", base+"/stats/journeys?period=today&depth=3&goal="+goal["id"].(string), nil)
	if j.Body["sessions"].(float64) != 16 || j.Body["converted"].(float64) != 8 {
		t.Fatalf("journeys totals = %s", j.Raw)
	}
	if strings.Contains(j.Raw, "secret-page") {
		t.Fatalf("a 2-visit page leaked: %s", j.Raw)
	}
	if !strings.Contains(j.Raw, `"label":"Signup","kind":"event"`) || !strings.Contains(j.Raw, `"kind":"exit"`) {
		t.Fatalf("expected the Signup event and an exit node: %s", j.Raw)
	}
	exits := j.Body["exits"].([]any)
	if len(exits) == 0 || exits[0].(map[string]any)["label"] != "/pricing" {
		t.Fatalf("exits = %v", exits)
	}

	// Before /signup; converting visits only.
	b := u.must(http.StatusOK, "GET", base+"/stats/journeys?period=today&anchor_kind=page&anchor=/signup&direction=before&depth=2&outcome=converted&goal="+goal["id"].(string), nil)
	if b.Body["sessions"].(float64) != 8 || !strings.Contains(b.Raw, `"label":"/pricing"`) {
		t.Fatalf("before /signup = %s", b.Raw)
	}
	u.must(http.StatusUnprocessableEntity, "GET", base+"/stats/journeys?anchor_kind=page&anchor=pricing", nil)
}

func TestScrollDepth(t *testing.T) {
	e := newEnv(t)
	u := e.signup("scroll@example.com")
	site := u.createSite("scroll.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)
	base := "/api/v1/sites/" + siteID

	in := e.collector(fixedGeo{})
	// 5 visitors read to 90% (enough for a group of k=5), 3 stop at 40%.
	for i := range 8 {
		ip := fmt.Sprintf("203.0.113.%d", i+1)
		depth := 40.0
		if i < 5 {
			depth = 90
		}
		in.send("https://scroll.example", ip, `{"s":"`+publicID+`","p":"/pricing"}`)
		in.send("https://scroll.example", ip, fmt.Sprintf(`{"s":"%s","n":"$scroll","p":"/pricing","pr":{"d":%v}}`, publicID, depth))
	}
	in.send("https://scroll.example", "198.51.100.1", `{"s":"`+publicID+`","n":"$scroll","p":"/","pr":{"d":250}}`) // invalid: dropped
	in.flush()

	pages := u.must(http.StatusOK, "GET", base+"/stats/pages?period=today", nil).Body["rows"].([]any)
	row := pages[0].(map[string]any)
	if row["value"] != "/pricing" || row["pageviews"].(float64) != 8 || row["scroll_depth"].(float64) != 71.25 {
		t.Fatalf("pages = %v", pages)
	}
	u.must(http.StatusCreated, "POST", base+"/goals", map[string]any{"name": "Read pricing", "kind": "scroll", "match": "/pricing", "depth": 75})
	u.must(http.StatusUnprocessableEntity, "POST", base+"/goals", map[string]any{"name": "Bad", "kind": "scroll", "depth": 0})
	goals := u.must(http.StatusOK, "GET", base+"/stats/goals?period=today", nil).Body["goals"].([]any)
	if g := goals[0].(map[string]any); g["kind"] != "scroll" || g["visitors"] == nil || g["visitors"].(float64) != 5 {
		t.Fatalf("scroll goal = %v", g)
	}
	// Scroll events never show up as journey steps.
	if j := u.must(http.StatusOK, "GET", base+"/stats/journeys?period=today&depth=2", nil); strings.Contains(j.Raw, "$scroll") {
		t.Fatalf("journeys show scroll events: %s", j.Raw)
	}
}
