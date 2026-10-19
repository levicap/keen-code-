//go:build integration

package api_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestBotAnalytics(t *testing.T) {
	e := newEnv(t)
	owner := e.signup("bots@example.com")
	site := owner.createSite("bots.example")
	id, pub := site["id"].(string), site["public_id"].(string)
	base := "/api/v1/sites/" + id
	created := owner.must(201, "POST", base+"/api-keys", map[string]string{"name": "Server crawler reports"}).Body
	key := created["secret"].(string)
	in := e.collector(fixedGeo{})
	forward := func(agent, path, hostname string, want int) {
		t.Helper()
		payload, _ := json.Marshal(map[string]string{"hostname": hostname, "path": path, "user_agent": agent, "client_ip": "192.0.2.5"})
		req, _ := http.NewRequest("POST", in.srv.URL+"/api/v1/bot-events", strings.NewReader(string(payload)))
		req.Header.Set("Authorization", "Bearer "+key)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		if res.StatusCode != want {
			t.Fatalf("forward: %d %s", res.StatusCode, raw)
		}
	}
	for range 10 {
		forward("GPTBot/1.0", "/?secret=discarded", "bots.example", 202)
	}
	for range 6 {
		forward("Googlebot/2.1", "/pricing#discarded", "bots.example", 202)
	}
	forward("GPTBot/1.0", "/wrong-host", "other.example", 403)
	forward(testUA, "/human-forward", "bots.example", 202)
	// Browser bot detection is also recorded, without entering human events.
	for range 2 {
		req, _ := http.NewRequest("POST", in.srv.URL+"/e", strings.NewReader(`{"s":"`+pub+`","p":"/rare"}`))
		req.Header.Set("Origin", "https://bots.example")
		req.Header.Set("User-Agent", "ClaudeBot/1.0")
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != 202 {
			t.Fatalf("browser bot: %d", res.StatusCode)
		}
	}
	for i := range 6 {
		in.send("https://bots.example", fmt.Sprintf("198.51.100.%d", i+1), `{"s":"`+pub+`","p":"/human"}`)
	}
	in.flush()
	// Seed an already-verified bucket to exercise the native Bool scan and rollup.
	batch, err := e.ch.PrepareBatch(context.Background(), `INSERT INTO bot_requests (site_id, ts, pathname, crawler, category, verified, requests)`)
	if err != nil {
		t.Fatal(err)
	}
	if err = batch.Append(uuid.MustParse(id), time.Now().UTC().Truncate(time.Minute), "/verified", "Bingbot", "search", uint8(1), uint64(6)); err != nil {
		t.Fatal(err)
	}
	if err = batch.Send(); err != nil {
		t.Fatal(err)
	}

	report := owner.must(200, "GET", base+"/stats/bots?period=today", nil).Body
	if report["requests"] != float64(24) || report["ai_requests"] != float64(12) || report["verified_requests"] != float64(6) {
		t.Fatalf("report totals: %v", report)
	}
	crawlers := report["crawlers"].(map[string]any)
	rows := crawlers["rows"].([]any)
	if len(rows) != 2 || crawlers["other"].(map[string]any)["requests"] != float64(8) || strings.Contains(fmt.Sprint(rows), "ClaudeBot") {
		t.Fatalf("small crawler groups exposed: %v", crawlers)
	}
	foundVerified := false
	for _, r := range rows {
		row := r.(map[string]any)
		if row["crawler"] == "Bingbot" {
			foundVerified = row["verified"] == true
		}
	}
	if !foundVerified {
		t.Fatalf("verification bucket lost: %v", rows)
	}
	if series := report["series"].([]any); len(series) != 1 || series[0].(map[string]any)["requests"] != float64(24) {
		t.Fatalf("daily series: %v", series)
	}
	encoded, _ := json.Marshal(report)
	for _, secret := range []string{"discarded", "192.0.2.5", "user_agent", "session_id", "visitor_id"} {
		if strings.Contains(string(encoded), secret) {
			t.Fatalf("report leaked %s", secret)
		}
	}
	for _, tc := range []struct {
		query    string
		requests float64
	}{
		{"category=ai_training", 12}, {"verification=verified", 6}, {"verification=ua_only", 18}, {"page=%2F", 10},
	} {
		r := owner.must(200, "GET", base+"/stats/bots?period=today&"+tc.query, nil).Body
		if r["requests"] != tc.requests {
			t.Errorf("%s: %v", tc.query, r)
		}
	}
	for _, bad := range []string{"category=bogus", "category=search%7Csocial", "verification=yes", "page=relative", "f.country=DE"} {
		owner.must(400, "GET", base+"/stats/bots?"+bad, nil)
	}
	rare := owner.must(200, "GET", base+"/stats/bots?period=today&page=%2Frare", nil).Body
	if rare["requests"] != nil || rare["suppressed"] != true {
		t.Fatalf("small filtered report leaked: %v", rare)
	}
	overview := owner.must(200, "GET", base+"/stats/overview?period=today", nil).Body["current"].(map[string]any)
	if overview["pageviews"] != float64(6) || overview["visitors"] != float64(6) {
		t.Fatalf("bots polluted human traffic: %v", overview)
	}
	mcp := call0(e, key, "get_bot_traffic", map[string]any{"period": "today", "verification": "verified"})
	if mcp["isError"] == true || mcp["structuredContent"].(map[string]any)["requests"] != float64(6) {
		t.Fatalf("MCP bot report: %v", mcp)
	}
	outsider := e.signup("other-bots@example.com")
	outsider.must(404, "GET", base+"/stats/bots", nil)
	other := outsider.createSite("other-bots.example")
	// API-key callers cannot select another site: scope is always the key's site,
	// even if a caller sends an extra site_id argument not present in its schema.
	if r := call0(e, key, "get_bot_traffic", map[string]any{"site_id": other["id"], "period": "today"}); r["isError"] == true || r["structuredContent"].(map[string]any)["requests"] != float64(24) {
		t.Fatalf("MCP did not remain bound to the key's site: %v", r)
	}
}
