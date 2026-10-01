//go:build integration

package api_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"keen/internal/geo"
)

func TestPublicDashboard(t *testing.T) {
	e := newEnv(t)
	u := e.signup("share@example.com")
	site := u.createSite("share.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)
	base := "/api/v1/sites/" + siteID

	locs := fixedGeo{}
	in := e.collector(locs)
	for i := range 8 {
		ip := fmt.Sprintf("203.0.113.%d", i+1)
		locs[ip] = geo.Location{Country: "FR"}
		in.send("https://share.example", ip, `{"s":"`+publicID+`","p":"/"}`)
	}
	locs["192.0.2.9"] = geo.Location{Country: "LU"} // a single visitor
	in.send("https://share.example", "192.0.2.9", `{"s":"`+publicID+`","p":"/"}`)
	in.flush()

	// The owner turns hiding off for themselves: Luxembourg (1 visitor) is visible to them.
	u.must(http.StatusOK, "PATCH", base, map[string]any{"k_threshold": 1})
	if r := u.must(http.StatusOK, "GET", base+"/stats/breakdown/country?period=today", nil); !strings.Contains(r.Raw, `"LU"`) {
		t.Fatalf("owner with k=1 should see LU: %s", r.Raw)
	}

	anon := e.client()
	s := u.must(http.StatusOK, "PUT", base+"/share", map[string]any{"enabled": true}).Body
	token, _ := s["share_token"].(string)
	if len(token) < 20 || s["share_revenue"] != false {
		t.Fatalf("share = %v", s)
	}
	pub := "/api/v1/share/" + token
	info := anon.must(http.StatusOK, "GET", pub, nil).Body
	if info["name"] != "share.example" || info["revenue"] != false || info["share_token"] != nil {
		t.Fatalf("info = %v", info)
	}
	if ov := anon.must(http.StatusOK, "GET", pub+"/stats/overview?period=today", nil).Body["current"].(map[string]any); ov["visitors"].(float64) != 9 {
		t.Fatalf("public overview = %v", ov)
	}
	// The public page follows the site's own minimum group size: with hiding
	// off, the single visitor from Luxembourg is listed there too.
	if r := anon.must(http.StatusOK, "GET", pub+"/stats/breakdown/country?period=today", nil); !strings.Contains(r.Raw, `"LU"`) || !strings.Contains(r.Raw, `"FR"`) {
		t.Fatalf("public breakdown should show LU and FR: %s", r.Raw)
	}
	if info["min_group"].(float64) != 1 {
		t.Fatalf("info should report the minimum group size: %v", info)
	}
	// Revenue isn't shared unless the owner opts in; private routes stay private.
	anon.must(http.StatusNotFound, "GET", pub+"/stats/revenue?period=today", nil)
	anon.must(http.StatusNotFound, "GET", pub+"/stats/revenue/breakdown/source?period=today", nil)
	anon.must(http.StatusUnauthorized, "GET", base+"/stats/overview?period=today", nil)
	u.must(http.StatusOK, "PUT", base+"/share", map[string]any{"enabled": true, "revenue": true})
	anon.must(http.StatusOK, "GET", pub+"/stats/revenue?period=today", nil)
	anon.must(http.StatusOK, "GET", pub+"/stats/revenue/breakdown/source?period=today", nil)

	// Regenerating kills the old link; disabling kills every link.
	s = u.must(http.StatusOK, "PUT", base+"/share", map[string]any{"enabled": true, "regenerate": true}).Body
	anon.must(http.StatusNotFound, "GET", pub, nil)
	pub = "/api/v1/share/" + s["share_token"].(string)
	anon.must(http.StatusOK, "GET", pub, nil)
	u.must(http.StatusOK, "PUT", base+"/share", map[string]any{"enabled": false})
	anon.must(http.StatusNotFound, "GET", pub, nil)
	anon.must(http.StatusNotFound, "GET", "/api/v1/share/not-a-real-token-but-long-enough", nil)

	// Viewers can't change sharing.
	e.client().must(http.StatusUnauthorized, "PUT", base+"/share", map[string]any{"enabled": true})
}

func TestLiveVisitsRequireHidingOff(t *testing.T) {
	e := newEnv(t)
	u := e.signup("live@example.com")
	site := u.createSite("live.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)
	base := "/api/v1/sites/" + siteID

	locs := fixedGeo{"203.0.113.7": geo.Location{Country: "JP"}}
	in := e.collector(locs)
	in.send("https://live.example", "203.0.113.7", `{"s":"`+publicID+`","p":"/"}`)
	in.send("https://live.example", "203.0.113.7", `{"s":"`+publicID+`","p":"/pricing"}`)
	in.flush()

	// Default minimum group size: no per-visit list.
	if r := u.must(http.StatusOK, "GET", base+"/stats/realtime/visits", nil); r.Body["enabled"] != false || strings.Contains(r.Raw, "/pricing") {
		t.Fatalf("live visits must be off by default: %s", r.Raw)
	}
	u.must(http.StatusOK, "PATCH", base, map[string]any{"k_threshold": 1})
	r := u.must(http.StatusOK, "GET", base+"/stats/realtime/visits", nil)
	visits, _ := r.Body["visits"].([]any)
	if r.Body["enabled"] != true || len(visits) != 1 {
		t.Fatalf("visits = %s", r.Raw)
	}
	v := visits[0].(map[string]any)
	if v["page"] != "/pricing" || v["country"] != "JP" || v["pageviews"].(float64) != 2 || len(v["key"].(string)) != 12 {
		t.Fatalf("visit = %v", v)
	}
}
