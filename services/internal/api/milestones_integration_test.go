//go:build integration

package api_test

import (
	"fmt"
	"net/http"
	"testing"
)

func questsByKey(t *testing.T, body map[string]any) map[string]map[string]any {
	t.Helper()
	out := map[string]map[string]any{}
	for _, q := range body["quests"].([]any) {
		m := q.(map[string]any)
		out[m["key"].(string)] = m
	}
	return out
}

func TestMilestones(t *testing.T) {
	e := newEnv(t)
	u := e.signup("quest@example.com")
	site := u.createSite("quest.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)
	base := "/api/v1/sites/" + siteID

	r := u.must(http.StatusOK, "GET", base+"/milestones", nil).Body
	if r["done"].(float64) != 0 || r["level"].(float64) != 1 || r["total"].(float64) != 18 {
		t.Fatalf("new site = %v", r)
	}

	// Install, a custom event, a goal and a funnel.
	in := e.collector(fixedGeo{})
	for i := range 3 {
		in.send("https://quest.example", fmt.Sprintf("203.0.113.%d", 80+i), `{"s":"`+publicID+`","p":"/","r":"www.google.com"}`)
	}
	in.send("https://quest.example", "203.0.113.80", `{"s":"`+publicID+`","n":"Signup","p":"/signup"}`)
	in.flush()
	u.must(http.StatusCreated, "POST", base+"/goals", map[string]string{"name": "Signup", "kind": "event", "match": "Signup"})
	u.must(http.StatusCreated, "POST", base+"/funnels", map[string]any{"name": "F", "steps": []map[string]string{
		{"name": "Home", "kind": "page", "match": "/"}, {"name": "Signup", "kind": "event", "match": "Signup"},
	}})

	r = u.must(http.StatusOK, "GET", base+"/milestones", nil).Body
	q := questsByKey(t, r)
	for _, k := range []string{"install", "custom_event", "first_goal", "first_funnel"} {
		if q[k]["earned_at"] == nil || q[k]["new"] != true {
			t.Errorf("%s should be newly earned: %v", k, q[k])
		}
	}
	if q["visitors_100"]["progress"].(float64) != 3 || q["visitors_100"]["earned_at"] != nil {
		t.Errorf("visitors_100 = %v", q["visitors_100"])
	}
	if r["done"].(float64) != 4 || r["level"].(float64) != 3 {
		t.Fatalf("after setup = done %v level %v", r["done"], r["level"])
	}

	// Earned badges are stored: no longer "new", and kept after the goal is gone.
	goals := u.must(http.StatusOK, "GET", base+"/goals", nil).Body["goals"].([]any)
	u.must(http.StatusNoContent, "DELETE", base+"/goals/"+goals[0].(map[string]any)["id"].(string), nil)
	q = questsByKey(t, u.must(http.StatusOK, "GET", base+"/milestones", nil).Body)
	if q["first_goal"]["earned_at"] == nil || q["first_goal"]["new"] == true {
		t.Fatalf("kept badge = %v", q["first_goal"])
	}

	// Another workspace can't read them.
	e.signup("rival@example.com").must(http.StatusNotFound, "GET", base+"/milestones", nil)
}
