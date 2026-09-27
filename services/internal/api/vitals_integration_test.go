//go:build integration

package api_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
)

// postVitals sends a /v beacon like v.js does.
func (in *ingest) postVitals(origin, ip, body string) {
	in.t.Helper()
	req, _ := http.NewRequest("POST", in.srv.URL+"/v", strings.NewReader(body))
	req.Header.Set("Origin", origin)
	req.Header.Set("User-Agent", testUA)
	req.Header.Set("X-Forwarded-For", ip)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		in.t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusAccepted {
		in.t.Fatalf("vitals status %d", res.StatusCode)
	}
}

func TestCoreWebVitals(t *testing.T) {
	e := newEnv(t)
	u := e.signup("perf@example.com")
	site := u.createSite("perf.example")
	siteID, pub := site["id"].(string), site["public_id"].(string)
	base := "/api/v1/sites/" + siteID
	origin := "https://perf.example"
	goal := u.must(http.StatusCreated, "POST", base+"/goals", map[string]string{"name": "Signup", "kind": "event", "match": "Signup"}).Body

	in := e.collector(fixedGeo{})
	// 8 fast sessions on "/" (6 convert), 6 slow sessions on "/blog" from
	// Reddit (1 converts), 2 sessions on a rare page.
	for i := range 8 {
		ip := fmt.Sprintf("203.0.113.%d", i+1)
		in.send(origin, ip, `{"s":"`+pub+`","p":"/"}`)
		in.postVitals(origin, ip, fmt.Sprintf(`{"s":"%s","p":"/","lcp":%d,"cls":0.02,"inp":80,"fcp":900,"ttfb":150}`, pub, 1000+i*100))
		if i < 6 {
			in.send(origin, ip, `{"s":"`+pub+`","n":"Signup","p":"/"}`)
		}
	}
	for i := range 6 {
		ip := fmt.Sprintf("198.51.100.%d", i+1)
		in.send(origin, ip, `{"s":"`+pub+`","p":"/blog","r":"reddit.com"}`)
		in.postVitals(origin, ip, fmt.Sprintf(`{"s":"%s","p":"/blog","lcp":%d,"cls":0.4,"inp":650,"fcp":3500,"ttfb":2100}`, pub, 5000+i*100))
		if i == 0 {
			in.send(origin, ip, `{"s":"`+pub+`","n":"Signup","p":"/blog"}`)
		}
	}
	for i := range 2 {
		ip := fmt.Sprintf("192.0.2.%d", i+1)
		in.send(origin, ip, `{"s":"`+pub+`","p":"/rare"}`)
		in.postVitals(origin, ip, `{"s":"`+pub+`","p":"/rare","lcp":3000}`)
	}
	in.flush()

	sum := u.must(http.StatusOK, "GET", base+"/stats/vitals?period=today", nil).Body["summary"].(map[string]any)
	if sum["page_loads"].(float64) != 16 || sum["sessions"].(float64) != 16 {
		t.Fatalf("summary = %v", sum)
	}
	lcp := sum["metrics"].(map[string]any)["lcp"].(map[string]any)
	if lcp["samples"].(float64) != 16 || lcp["good"].(float64) != 0.5 || lcp["poor"].(float64) != 6.0/16 {
		t.Fatalf("lcp = %v", lcp)
	}
	if inp := sum["metrics"].(map[string]any)["inp"].(map[string]any); inp["samples"].(float64) != 14 {
		t.Fatalf("inp samples = %v (rare page reported no INP)", inp)
	}

	// Filtering by source selects matching sessions.
	reddit := u.must(http.StatusOK, "GET", base+"/stats/vitals?period=today&f.source=Reddit", nil).Body["summary"].(map[string]any)
	rl := reddit["metrics"].(map[string]any)["lcp"].(map[string]any)
	if reddit["sessions"].(float64) != 6 || rl["poor"].(float64) != 1 {
		t.Fatalf("reddit vitals = %v", reddit)
	}

	pages := u.must(http.StatusOK, "GET", base+"/stats/vitals/breakdown/page?period=today", nil).Body
	// /rare (2 sessions) is below k; folding it alone would let it be derived,
	// so /blog is folded too (complementary suppression).
	rows := pages["rows"].([]any)
	other := pages["other"].(map[string]any)
	if len(rows) != 1 || strings.Contains(fmt.Sprint(rows), "/rare") || other["sessions"].(float64) != 8 || other["lcp"] != nil {
		t.Fatalf("pages = %v", pages)
	}
	if home := rows[0].(map[string]any); home["value"] != "/" || home["lcp"].(float64) < 1500 || home["cls"].(float64) != 0.02 {
		t.Fatalf("home vitals = %v", home)
	}

	conv := u.must(http.StatusOK, "GET", base+"/stats/vitals/conversion?period=today&metric=lcp&goal="+goal["id"].(string), nil).Body
	byRating := map[string]map[string]any{}
	for _, r := range conv["ratings"].([]any) {
		byRating[r.(map[string]any)["rating"].(string)] = r.(map[string]any)
	}
	if byRating["good"]["sessions"].(float64) != 8 || byRating["good"]["conversions"].(float64) != 6 ||
		byRating["poor"]["sessions"].(float64) != 6 || byRating["poor"]["conversions"].(float64) != 1 {
		t.Fatalf("conversion by rating = %v", conv)
	}
	// 2 "needs improvement" sessions are below k and redacted.
	if byRating["needs_improvement"]["sessions"] != nil {
		t.Fatalf("small rating group exposed: %v", byRating["needs_improvement"])
	}

	u.must(http.StatusBadRequest, "GET", base+"/stats/vitals/conversion?metric=fid", nil)
	u.must(http.StatusNotFound, "GET", base+"/stats/vitals/breakdown/source", nil)

	// Vitals collection can be switched off per site.
	u.must(http.StatusOK, "PATCH", base, map[string]any{"vitals_enabled": false})
}
