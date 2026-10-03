//go:build integration

package api_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
)

// postClicks sends a /c beacon like h.js does and returns the status.
func (in *ingest) postClicks(origin, ip, body string) int {
	in.t.Helper()
	req, _ := http.NewRequest("POST", in.srv.URL+"/c", strings.NewReader(body))
	req.Header.Set("Origin", origin)
	req.Header.Set("User-Agent", testUA)
	req.Header.Set("X-Forwarded-For", ip)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		in.t.Fatal(err)
	}
	res.Body.Close()
	return res.StatusCode
}

func TestHeatmaps(t *testing.T) {
	e := newEnv(t)
	u := e.signup("heat@example.com")
	site := u.createSite("heat.example")
	siteID, pub := site["id"].(string), site["public_id"].(string)
	base := "/api/v1/sites/" + siteID
	origin := "https://heat.example"
	u.must(http.StatusOK, "PATCH", base, map[string]any{"k_threshold": 3})

	// Off by default: clicks are dropped.
	in := e.collector(fixedGeo{})
	in.send(origin, "203.0.113.1", `{"s":"`+pub+`","p":"/"}`)
	in.postClicks(origin, "203.0.113.1", `{"s":"`+pub+`","p":"/","w":1280,"ph":3000,"k":[[640,100]]}`)
	in.flush()
	if r := u.must(http.StatusOK, "GET", base+"/stats/heatmap/pages?period=today", nil).Body; r["enabled"] != false || len(r["pages"].([]any)) != 0 {
		t.Fatalf("heatmaps off = %v", r)
	}

	u.must(http.StatusOK, "PATCH", base, map[string]any{"heatmaps_enabled": true})
	in = e.collector(fixedGeo{})
	// 4 visitors click the same button (640,100) and scroll the page; one of
	// them also clicks a lone spot, which stays hidden (1 visit < k = 3).
	// Invalid clicks (outside the page, fractions) are ignored.
	for i := range 4 {
		ip := fmt.Sprintf("203.0.113.%d", 10+i)
		in.send(origin, ip, `{"s":"`+pub+`","p":"/pricing"}`)
		in.send(origin, ip, fmt.Sprintf(`{"s":"%s","n":"$scroll","p":"/pricing","pr":{"d":%d}}`, pub, 30+i*20))
		body := `{"s":"` + pub + `","p":"/pricing","w":1280,"ph":3000,"k":[[640,100],[642,110],[5000,1],[1.5,2]`
		if i == 0 {
			body += `,[10,2900]`
		}
		if st := in.postClicks(origin, ip, body+`]}`); st != http.StatusAccepted {
			t.Fatalf("clicks status %d", st)
		}
	}
	in.flush()

	pages := u.must(http.StatusOK, "GET", base+"/stats/heatmap/pages?period=today", nil).Body
	list := pages["pages"].([]any)
	if pages["enabled"] != true || len(list) != 1 || list[0].(map[string]any)["page"] != "/pricing" || list[0].(map[string]any)["clicks"].(float64) != 9 {
		t.Fatalf("pages = %v", pages)
	}

	h := u.must(http.StatusOK, "GET", base+"/stats/heatmap?period=today&page=/pricing", nil).Body
	cells := h["cells"].([]any)
	if h["clicks"].(float64) != 9 || h["width"].(float64) != 1280 || h["height"].(float64) != 3000 || len(cells) != 1 || h["hidden"].(float64) != 1 {
		t.Fatalf("heatmap = %v", h)
	}
	c := cells[0].(map[string]any)
	if c["col"].(float64) != 32 || c["row"].(float64) != 4 || c["clicks"].(float64) != 8 {
		t.Fatalf("cell = %v", c)
	}
	// Scroll reach: 4 visits reached 30%, 3 reached 50%, 2 70%, 1 90%.
	sc := h["scroll"].([]any)
	if len(sc) != 11 || sc[0].(float64) != 1 || sc[3].(float64) != 1 || sc[5].(float64) != 0.75 || sc[9].(float64) != 0.25 || sc[10].(float64) != 0 {
		t.Fatalf("scroll = %v", sc)
	}

	u.must(http.StatusUnprocessableEntity, "GET", base+"/stats/heatmap?period=today&page=pricing", nil)
	u.must(http.StatusUnprocessableEntity, "GET", base+"/stats/heatmap?period=today&page=/&device=watch", nil)
	e.signup("other@example.com").must(http.StatusNotFound, "GET", base+"/stats/heatmap?period=today&page=/pricing", nil)
}
