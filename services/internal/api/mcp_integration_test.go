//go:build integration

package api_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
)

func (e *env) mcpCall(key string, msg map[string]any) (int, map[string]any) {
	e.t.Helper()
	b, _ := json.Marshal(msg)
	req, _ := http.NewRequest("POST", e.srv.URL+"/api/v1/mcp", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	if key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		e.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	var out map[string]any
	_ = json.Unmarshal(raw, &out)
	return res.StatusCode, out
}

func call0(e *env, key, name string, args map[string]any) map[string]any {
	e.t.Helper()
	_, r := e.mcpCall(key, map[string]any{"jsonrpc": "2.0", "id": 9, "method": "tools/call", "params": map[string]any{"name": name, "arguments": args}})
	res, _ := r["result"].(map[string]any)
	return res
}

func TestMCPServer(t *testing.T) {
	e := newEnv(t)
	u := e.signup("mcp@example.com")
	site := u.createSite("mcp.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)
	created := u.must(http.StatusCreated, "POST", "/api/v1/sites/"+siteID+"/api-keys", map[string]string{"name": "Claude"}).Body
	key := created["secret"].(string)

	in := e.collector(fixedGeo{})
	for i := range 6 {
		in.send("https://mcp.example", fmt.Sprintf("203.0.113.%d", 200+i), `{"s":"`+publicID+`","p":"/pricing","r":"www.google.com"}`)
	}
	in.flush()

	// No key, bad key: 401 with a hint.
	if code, _ := e.mcpCall("", map[string]any{"jsonrpc": "2.0", "id": 1, "method": "initialize"}); code != http.StatusUnauthorized {
		t.Fatalf("no key: %d", code)
	}
	if code, _ := e.mcpCall("keen_sk_nope", map[string]any{"jsonrpc": "2.0", "id": 1, "method": "initialize"}); code != http.StatusUnauthorized {
		t.Fatalf("bad key: %d", code)
	}

	// Handshake.
	code, r := e.mcpCall(key, map[string]any{"jsonrpc": "2.0", "id": 1, "method": "initialize",
		"params": map[string]any{"protocolVersion": "2025-06-18", "capabilities": map[string]any{}, "clientInfo": map[string]any{"name": "test", "version": "1"}}})
	res, _ := r["result"].(map[string]any)
	if code != 200 || res["protocolVersion"] != "2025-06-18" || res["serverInfo"].(map[string]any)["name"] != "keen-analytics" {
		t.Fatalf("initialize: %d %v", code, r)
	}
	if code, _ := e.mcpCall(key, map[string]any{"jsonrpc": "2.0", "method": "notifications/initialized"}); code != http.StatusAccepted {
		t.Fatalf("notification: %d", code)
	}

	// Tools.
	_, r = e.mcpCall(key, map[string]any{"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
	tools := r["result"].(map[string]any)["tools"].([]any)
	names := []string{}
	for _, tl := range tools {
		names = append(names, tl.(map[string]any)["name"].(string))
	}
	// A site API key is read-only: every read tool, no write tool.
	joined := "," + strings.Join(names, ",") + ","
	if !strings.Contains(joined, ",get_overview,") || !strings.Contains(joined, ",get_hourly_heatmap,") || len(tools) < 25 ||
		strings.Contains(joined, ",create_goal,") || strings.Contains(joined, ",delete_segment,") {
		t.Fatalf("tools = %v", names)
	}
	if res := call0(e, key, "create_goal", map[string]any{"name": "X", "kind": "purchase"}); res["isError"] != true {
		t.Fatalf("API key wrote: %v", res)
	}

	call := func(name string, args map[string]any) map[string]any {
		t.Helper()
		_, r := e.mcpCall(key, map[string]any{"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": map[string]any{"name": name, "arguments": args}})
		res, ok := r["result"].(map[string]any)
		if !ok {
			t.Fatalf("%s: %v", name, r)
		}
		return res
	}
	ov := call("get_overview", map[string]any{"period": "today"})
	if ov["isError"] == true || ov["structuredContent"].(map[string]any)["current"].(map[string]any)["visitors"].(float64) != 6 {
		t.Fatalf("overview = %v", ov)
	}
	bd := call("get_breakdown", map[string]any{"period": "today", "dimension": "source"})
	rows := bd["structuredContent"].(map[string]any)["rows"].([]any)
	if len(rows) != 1 || rows[0].(map[string]any)["value"] != "Google" {
		t.Fatalf("breakdown = %v", bd)
	}
	if s := call("get_site", nil)["structuredContent"].(map[string]any); s["name"] != "mcp.example" || s["revenue_connected"] != false {
		t.Fatalf("site = %v", s)
	}
	// Tool errors come back as results the model can read.
	if rev := call("get_revenue", nil); rev["isError"] != true {
		t.Fatalf("revenue without a connection = %v", rev)
	}
	if bad := call("get_breakdown", map[string]any{"dimension": "email"}); bad["isError"] != true {
		t.Fatalf("bad dimension = %v", bad)
	}
	_, r = e.mcpCall(key, map[string]any{"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": map[string]any{"name": "drop_tables"}})
	if r["error"] == nil {
		t.Fatalf("unknown tool = %v", r)
	}

	// A revoked key stops working.
	u.must(http.StatusNoContent, "DELETE", "/api/v1/sites/"+siteID+"/api-keys/"+created["key"].(map[string]any)["id"].(string), nil)
	if code, _ := e.mcpCall(key, map[string]any{"jsonrpc": "2.0", "id": 5, "method": "tools/list"}); code != http.StatusUnauthorized {
		t.Fatalf("revoked key: %d", code)
	}
}
