//go:build integration

package api_test

import (
	"fmt"
	"net/http"
	"testing"
)

func TestPeopleBoard(t *testing.T) {
	e := newEnv(t)
	u := e.signup("board@example.com")
	site := u.createSite("board.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)
	base := "/api/v1/sites/" + siteID
	goal := u.must(http.StatusCreated, "POST", base+"/goals", map[string]string{"name": "Signup", "kind": "event", "match": "Signup"}).Body

	// 6 visitors view the home page; 3 of them sign up, with a property.
	in := e.collector(fixedGeo{})
	for i := range 6 {
		ip := fmt.Sprintf("203.0.113.%d", 50+i)
		in.send("https://board.example", ip, `{"s":"`+publicID+`","p":"/","r":"news.ycombinator.com"}`)
		if i < 3 {
			in.send("https://board.example", ip, `{"s":"`+publicID+`","n":"Signup","p":"/signup","pr":{"plan":"pro"}}`)
		}
	}
	in.flush()

	// Goal series is aggregate: available at the default minimum group size.
	eventually(t, "goal series", func() (bool, string) {
		r := u.do("GET", base+"/stats/goals/series?period=today", nil)
		gs, _ := r.Body["goals"].([]any)
		if len(gs) != 1 {
			return false, r.Raw
		}
		g := gs[0].(map[string]any)
		pts, _ := g["points"].([]any)
		// 3 converters is below k=5: the goal and its days are redacted.
		return g["visitors"] == nil && len(pts) == 1 && pts[0].(map[string]any)["visitors"] == nil, r.Raw
	})

	// Per-visitor reports are off while small groups are hidden.
	for _, path := range []string{"/stats/people", "/stats/goals/" + goal["id"].(string) + "/people", "/stats/people/00000000000000ff"} {
		if r := u.must(http.StatusOK, "GET", base+path+"?period=today", nil).Body; r["enabled"] != false || r["people"] != nil || r["timeline"] != nil {
			t.Fatalf("%s with hiding on = %v", path, r)
		}
	}

	u.must(http.StatusOK, "PATCH", base, map[string]any{"k_threshold": 1})
	people := u.must(http.StatusOK, "GET", base+"/stats/people?period=today", nil).Body
	list, _ := people["people"].([]any)
	if people["enabled"] != true || len(list) != 6 {
		t.Fatalf("people = %v", people)
	}
	first := list[0].(map[string]any)
	if first["source"] == "" || len(first["active"].([]any)) != 7 || first["active"].([]any)[6] != true || len(first["key"].(string)) != 16 {
		t.Fatalf("person = %v", first)
	}

	conv := u.must(http.StatusOK, "GET", base+"/stats/goals/"+goal["id"].(string)+"/people?period=today", nil).Body
	cl, _ := conv["people"].([]any)
	if len(cl) != 3 || cl[0].(map[string]any)["completed_at"] == nil {
		t.Fatalf("converters = %v", conv)
	}

	key := cl[0].(map[string]any)["key"].(string)
	tl := u.must(http.StatusOK, "GET", base+"/stats/people/"+key+"?period=today", nil).Body["timeline"].(map[string]any)
	events := tl["events"].([]any)
	if len(events) != 2 {
		t.Fatalf("timeline = %v", tl)
	}
	landing, signup := events[0].(map[string]any), events[1].(map[string]any)
	if landing["landing"] != true || landing["referrer"] != "news.ycombinator.com" || signup["name"] != "Signup" ||
		signup["props"].(map[string]any)["plan"] != "pro" {
		t.Fatalf("timeline events = %v", events)
	}
	u.must(http.StatusNotFound, "GET", base+"/stats/people/not-a-key?period=today", nil)
	u.must(http.StatusNotFound, "GET", base+"/stats/people/00000000000000ff?period=today", nil)

	// Another workspace can't read them.
	other := e.signup("other@example.com")
	other.must(http.StatusNotFound, "GET", base+"/stats/people?period=today", nil)
}
