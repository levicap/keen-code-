//go:build integration

package api_test

import (
	"fmt"
	"net/http"
	"testing"
)

// The people lists name their columns like the dimensions they can be
// filtered by (source, country…); a filter must apply to the visit's column,
// not to the list's aggregate of the same name.
func TestPeopleFilteredBySource(t *testing.T) {
	e := newEnv(t)
	u := e.signup("pf@example.com")
	site := u.createSite("pf.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)
	base := "/api/v1/sites/" + siteID
	u.must(http.StatusOK, "PATCH", base, map[string]any{"k_threshold": 1})
	goal := u.must(http.StatusCreated, "POST", base+"/goals", map[string]string{"name": "Signup", "kind": "event", "match": "Signup"}).Body

	// 4 visitors from Google, 2 direct; all of them sign up.
	in := e.collector(fixedGeo{})
	for i := range 6 {
		ip := fmt.Sprintf("203.0.113.%d", 80+i)
		ref := ""
		if i < 4 {
			ref = `,"r":"www.google.com"`
		}
		in.send("https://pf.example", ip, `{"s":"`+publicID+`","p":"/"`+ref+`}`)
		in.send("https://pf.example", ip, `{"s":"`+publicID+`","n":"Signup","p":"/signup"}`)
	}
	in.flush()

	for _, path := range []string{"/stats/people", "/stats/goals/" + goal["id"].(string) + "/people"} {
		for source, want := range map[string]int{"Google": 4, "Direct": 2} {
			list, _ := u.must(http.StatusOK, "GET", base+path+"?period=today&f.source="+source, nil).Body["people"].([]any)
			if len(list) != want {
				t.Fatalf("%s filtered by %s: %d people, want %d", path, source, len(list), want)
			}
			for _, p := range list {
				if got := p.(map[string]any)["source"]; got != source {
					t.Fatalf("%s filtered by %s lists a visitor from %v", path, source, got)
				}
			}
		}
	}
}
