//go:build integration

package api_test

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

func TestCrawlerSDKConnectionAndScopes(t *testing.T) {
	e := newEnv(t)
	owner := e.signup("sdk@example.com")
	site := owner.createSite("sdk.example")
	base := "/api/v1/sites/" + site["id"].(string)
	keyResult := owner.must(201, "POST", base+"/api-keys", map[string]string{"name": "SDK", "scope": "crawler_ingest"}).Body
	key := keyResult["secret"].(string)
	owner.must(422, "POST", base+"/api-keys", map[string]string{"name": "bad", "scope": "admin"})
	if code, _ := e.mcpCall(key, map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}); code != 401 {
		t.Fatal("ingestion key can read MCP")
	}
	if st := owner.must(200, "GET", base+"/crawler-status", nil).Body; st["status"] != "not_connected" {
		t.Fatal(st)
	}
	in := e.collector(fixedGeo{})
	post := func(endpoint string, body map[string]any, token, origin string, want int) {
		t.Helper()
		b, _ := json.Marshal(body)
		req, _ := http.NewRequest("POST", in.srv.URL+endpoint, strings.NewReader(string(b)))
		req.Header.Set("Authorization", "Bearer "+token)
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode != want {
			t.Fatalf("%s: got %d want %d", endpoint, res.StatusCode, want)
		}
	}
	body := map[string]any{"hostname": "sdk.example", "site": site["public_id"], "sdk_version": "0.2.0"}
	post("/api/v1/bot-connection", body, key, "", 200)
	if st := owner.must(200, "GET", base+"/crawler-status", nil).Body; st["status"] != "configured" || st["last_runtime_at"] != nil {
		t.Fatal(st)
	}
	post("/api/v1/bot-connection", body, key, "https://sdk.example", 403)
	post("/api/v1/bot-connection", body, "", "", 401)
	body["hostname"] = "other.example"
	post("/api/v1/bot-connection", body, key, "", 403)
	body["hostname"] = "sdk.example"
	body["runtime"] = true
	post("/api/v1/bot-connection", body, key, "", 200)
	if st := owner.must(200, "GET", base+"/crawler-status", nil).Body; st["status"] != "connected" || st["last_runtime_at"] == nil {
		t.Fatal(st)
	}
	// Ingestion-only credential cannot send conversions.
	post("/api/v1/events", map[string]any{"name": "purchase"}, key, "", 401)
	for range 6 {
		post("/api/v1/bot-events", map[string]any{"hostname": "sdk.example", "path": "/sdk?secret=discard", "user_agent": "GPTBot/1.0"}, key, "", 202)
	}
	in.flush()
	report := owner.must(200, "GET", base+"/stats/bots?period=today", nil).Body
	if report["requests"] != float64(6) || report["verified_requests"] != float64(0) {
		t.Fatal(report)
	}
	if st := owner.must(200, "GET", base+"/install-status", nil).Body; st["has_events"] != false {
		t.Fatal("heartbeat polluted human events", st)
	}
	outsider := e.signup("sdk-outsider@example.com")
	outsider.must(404, "GET", base+"/crawler-status", nil)
	_, err := e.pool.Exec(context.Background(), `UPDATE crawler_connections SET last_runtime_at=now()-interval '1 hour'`)
	if err != nil {
		t.Fatal(err)
	}
	if st := owner.must(200, "GET", base+"/crawler-status", nil).Body; st["status"] != "idle" {
		t.Fatal(st)
	}
	owner.must(204, "DELETE", base+"/api-keys/"+keyResult["key"].(map[string]any)["id"].(string), nil)
	if st := owner.must(200, "GET", base+"/crawler-status", nil).Body; st["status"] != "not_connected" {
		t.Fatal(st)
	}
	fresh := e.collector(fixedGeo{})
	defer fresh.flush()
	in = fresh
	post("/api/v1/bot-connection", body, key, "", 401)
	post("/api/v1/bot-events", map[string]any{"hostname": "sdk.example", "path": "/sdk", "user_agent": "GPTBot"}, key, "", 401)
}
