//go:build integration

package api_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/anthropics/anthropic-sdk-go"
	"github.com/google/uuid"

	"keen/internal/ai"
	"keen/internal/analytics"
	"keen/internal/goals"
	"keen/internal/insights"
	"keen/internal/tenant"
)

// scriptedModel stands in for Claude: it asks for the given tools, then
// builds a final answer from their real results.
type scriptedModel struct {
	mu       sync.Mutex
	calls    []string // tool_use blocks for the first turn
	final    func(results map[string]string) string
	requests []string // JSON of each request's messages
	results  map[string]string
}

func (m *scriptedModel) New(_ context.Context, p anthropic.BetaMessageNewParams) (*anthropic.BetaMessage, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	all, _ := json.Marshal(p.Messages)
	m.requests = append(m.requests, string(all))

	last, _ := json.Marshal(p.Messages[len(p.Messages)-1])
	var msg struct {
		Content []struct {
			Type      string          `json:"type"`
			ToolUseID string          `json:"tool_use_id"`
			Content   json.RawMessage `json:"content"`
		} `json:"content"`
	}
	_ = json.Unmarshal(last, &msg)
	results := map[string]string{}
	for _, c := range msg.Content {
		if c.Type != "tool_result" {
			continue
		}
		var text string
		if json.Unmarshal(c.Content, &text) != nil {
			var blocks []struct{ Text string }
			_ = json.Unmarshal(c.Content, &blocks)
			for _, b := range blocks {
				text += b.Text
			}
		}
		results[c.ToolUseID] = text
	}

	var body string
	if len(results) == 0 {
		body = `{"id":"m1","type":"message","role":"assistant","model":"claude-opus-5","stop_reason":"tool_use","content":[` +
			strings.Join(m.calls, ",") + `],"usage":{"input_tokens":1000,"output_tokens":50}}`
	} else {
		m.results = results
		body = `{"id":"m2","type":"message","role":"assistant","model":"claude-opus-5","stop_reason":"tool_use","content":[` +
			`{"type":"tool_use","id":"fin","name":"final_answer","input":` + m.final(results) + `}],"usage":{"input_tokens":2000,"output_tokens":300}}`
	}
	var out anthropic.BetaMessage
	return &out, json.Unmarshal([]byte(body), &out)
}

func useTool(id, name, input string) string {
	return `{"type":"tool_use","id":"` + id + `","name":"` + name + `","input":` + input + `}`
}

func TestAIAnalyst(t *testing.T) {
	e := newEnv(t)
	owner := e.signup("analyst@example.com")
	site := owner.createSite("analyst.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)
	base := "/api/v1/sites/" + siteID

	// Six visitors each from Google and Reddit, and one from Hacker News (below k=5).
	in := e.collector(fixedGeo{})
	for i := range 6 {
		in.send("https://analyst.example", fmt.Sprintf("198.51.100.%d", i+1), `{"s":"`+publicID+`","p":"/","r":"www.google.com"}`)
		in.send("https://analyst.example", fmt.Sprintf("198.51.100.%d", i+20), `{"s":"`+publicID+`","p":"/","r":"reddit.com"}`)
	}
	in.send("https://analyst.example", "198.51.100.99", `{"s":"`+publicID+`","p":"/","r":"news.ycombinator.com"}`)
	in.flush()

	// Without an API key the analyst is unavailable.
	if st := owner.must(http.StatusOK, "GET", base+"/ai/status", nil).Body; st["configured"] != false || st["enabled"] != true {
		t.Fatalf("status without key: %v", st)
	}
	owner.must(http.StatusServiceUnavailable, "POST", base+"/ai/ask", map[string]string{"question": "How many visitors?"})

	model := &scriptedModel{
		calls: []string{useTool("t1", "get_overview", `{"period":"today"}`), useTool("t2", "get_sources", `{"period":"today","dimension":"source"}`)},
		final: func(r map[string]string) string {
			var ov struct{ Current map[string]any }
			_ = json.Unmarshal([]byte(r["t1"]), &ov)
			n := ov.Current["visitors"]
			return fmt.Sprintf(`{"headline":"You had %v visitors today.","facts":[{"text":"%v visitors today.","evidence":["t1"]}],"calculations":[],"assumptions":[],"recommendations":[]}`, n, n)
		},
	}
	e.api.UseLLM(model)
	owner.must(http.StatusUnprocessableEntity, "POST", base+"/ai/ask", map[string]string{"question": "   "})

	res := owner.must(http.StatusOK, "POST", base+"/ai/ask", map[string]string{"question": "How many visitors today?"}).Body
	convID := res["conversation_id"].(string)
	ex := res["exchange"].(map[string]any)
	answer := ex["answer"].(map[string]any)
	if answer["verified"] != true || answer["headline"].(map[string]any)["text"] != "You had 13 visitors today." {
		t.Fatalf("unexpected answer: %v", answer)
	}
	if calls := ex["tool_calls"].([]any); len(calls) != 2 {
		t.Fatalf("tool calls: %v", calls)
	}
	// Tool results pass through the same k-threshold suppression as the dashboard.
	sources := model.results["t2"]
	// Hiding Hacker News alone would let it be derived from the total, so one
	// more group is folded in too; the other stays visible.
	if !strings.Contains(sources, `"visitors":6`) || strings.Contains(sources, "Hacker News") || strings.Contains(sources, `"visitors":1,`) {
		t.Fatalf("get_sources leaked a group below k: %s", sources)
	}
	// The model is never given raw identifiers or the site's internal id.
	if strings.Contains(model.requests[0], siteID) {
		t.Fatal("site id sent to the model")
	}

	// Follow-up questions carry the conversation as context.
	owner.must(http.StatusOK, "POST", base+"/ai/ask", map[string]any{"question": "And by source?", "conversation_id": convID})
	if !strings.Contains(model.requests[len(model.requests)-2], "Q: How many visitors today?") {
		t.Fatal("follow-up lacks conversation history")
	}
	conv := owner.must(http.StatusOK, "GET", base+"/ai/conversations/"+convID, nil).Body
	if n := len(conv["exchanges"].([]any)); n != 2 {
		t.Fatalf("conversation has %d exchanges", n)
	}
	if list := owner.must(http.StatusOK, "GET", base+"/ai/conversations", nil).Body["conversations"].([]any); len(list) != 1 {
		t.Fatalf("conversations: %v", list)
	}

	// Conversations are private to the member who asked.
	owner.must(http.StatusCreated, "POST", "/api/v1/orgs/"+owner.OrgID+"/invitations", map[string]string{"email": "mate@example.com", "role": "viewer"})
	mate := e.client()
	mate.must(http.StatusOK, "POST", "/api/v1/invitations/accept", map[string]string{"token": e.lastToken("mate@example.com"), "password": "teammate password"})
	mate.must(http.StatusNotFound, "GET", base+"/ai/conversations/"+convID, nil)
	mate.must(http.StatusNotFound, "DELETE", base+"/ai/conversations/"+convID, nil)
	mate.must(http.StatusNotFound, "POST", base+"/ai/ask", map[string]any{"question": "Hi", "conversation_id": convID})
	if list := mate.must(http.StatusOK, "GET", base+"/ai/conversations", nil).Body["conversations"].([]any); len(list) != 0 {
		t.Fatalf("teammate sees conversations: %v", list)
	}

	// The per-site switch turns the analyst off.
	owner.must(http.StatusOK, "PATCH", base, map[string]any{"ai_enabled": false})
	owner.must(http.StatusForbidden, "POST", base+"/ai/ask", map[string]string{"question": "How many visitors?"})

	owner.must(http.StatusNoContent, "DELETE", base+"/ai/conversations/"+convID, nil)
	owner.must(http.StatusNotFound, "GET", base+"/ai/conversations/"+convID, nil)
}

// seedDailyVisitors writes one-pageview visits for each of the last 29 full
// days (UTC), with counts from perDay(daysAgo).
func seedDailyVisitors(t *testing.T, e *env, siteID uuid.UUID, perDay func(daysAgo int) int) {
	t.Helper()
	ctx := context.Background()
	b, err := e.ch.PrepareBatch(ctx, `INSERT INTO events (site_id, ts, event_id, name, visitor_id, session_id, pathname, props,
		source, medium, campaign, referrer_domain, landing_page, country, region, device_type, browser, os)`)
	if err != nil {
		t.Fatal(err)
	}
	today := time.Now().UTC().Truncate(24 * time.Hour)
	id := uint64(1)
	for ago := 1; ago <= 29; ago++ {
		day := today.AddDate(0, 0, -ago)
		for i := range perDay(ago) {
			ts := day.Add(time.Duration(i+1) * time.Minute)
			if err := b.Append(siteID, ts, uuid.New(), "pageview", id, id, "/", map[string]string{},
				"Google", "organic", "", "google.com", "/", "DE", "", "desktop", "Chrome", "Windows"); err != nil {
				t.Fatal(err)
			}
			id++
		}
	}
	if err := b.Send(); err != nil {
		t.Fatal(err)
	}
}

func TestInsights(t *testing.T) {
	e := newEnv(t)
	owner := e.signup("insights@example.com")
	site := owner.createSite("insights.example")
	siteID := uuid.MustParse(site["id"].(string))
	base := "/api/v1/sites/" + siteID.String()
	owner.must(http.StatusOK, "PATCH", base, map[string]any{"timezone": "UTC"}) // seedDailyVisitors uses UTC days

	// A steady ~20 visitors a day, then a spike yesterday.
	seedDailyVisitors(t, e, siteID, func(ago int) int {
		if ago == 1 {
			return 150
		}
		return 18 + ago%5
	})

	if list := owner.must(http.StatusOK, "GET", base+"/insights", nil).Body["insights"].([]any); len(list) != 0 {
		t.Fatalf("insights before generation: %v", list)
	}
	created := owner.must(http.StatusOK, "POST", base+"/insights/refresh", nil).Body["created"]
	if created.(float64) < 1 {
		t.Fatalf("no insights created")
	}
	list := owner.must(http.StatusOK, "GET", base+"/insights", nil).Body["insights"].([]any)
	var spike map[string]any
	for _, x := range list {
		if m := x.(map[string]any); m["kind"] == "visitors_anomaly" {
			spike = m
		}
	}
	if spike == nil || !strings.HasPrefix(spike["title"].(string), "Unusual spike in visitors") || !strings.Contains(spike["body"].(string), "150") {
		t.Fatalf("visitor spike not reported: %v", list)
	}
	// Re-running for the same period adds nothing.
	if again := owner.must(http.StatusOK, "POST", base+"/insights/refresh", nil).Body["created"]; again != 0.0 {
		t.Fatalf("duplicate insights created: %v", again)
	}

	// Only admins can trigger generation.
	owner.must(http.StatusCreated, "POST", "/api/v1/orgs/"+owner.OrgID+"/invitations", map[string]string{"email": "v@example.com", "role": "viewer"})
	viewer := e.client()
	viewer.must(http.StatusOK, "POST", "/api/v1/invitations/accept", map[string]string{"token": e.lastToken("v@example.com"), "password": "viewer password"})
	viewer.must(http.StatusOK, "GET", base+"/insights", nil)
	viewer.must(http.StatusForbidden, "POST", base+"/insights/refresh", nil)
}

// TestAnalystToolsAgainstClickHouse runs every tool with every allowed input
// against real data, so a broken query fails here rather than in a chat.
func TestAnalystToolsAgainstClickHouse(t *testing.T) {
	e := newEnv(t)
	owner := e.signup("tools@example.com")
	site := owner.createSite("tools.example")
	siteID := uuid.MustParse(site["id"].(string))
	base := "/api/v1/sites/" + siteID.String()
	owner.must(http.StatusCreated, "POST", base+"/goals", map[string]string{"name": "Home", "kind": "page", "match": "/"})
	owner.must(http.StatusCreated, "POST", base+"/funnels", map[string]any{
		"name": "Buy", "steps": []map[string]string{{"name": "Home", "kind": "page", "match": "/"}, {"name": "Paid", "kind": "purchase"}},
	})
	seedDailyVisitors(t, e, siteID, func(ago int) int { return 12 })

	engine := analytics.NewEngine(e.ch)
	gen := &insights.Generator{Pool: e.pool, Engine: engine, Log: nil, Now: time.Now}
	tools := &ai.EngineToolbox{Engine: engine, Goals: goals.NewService(e.pool), Insights: gen, Now: time.Now}
	sc := tenant.Scope{OrgID: uuid.MustParse(owner.OrgID), SiteID: siteID}
	sctx := ai.SiteContext{Scope: sc, Name: "tools.example", Timezone: time.UTC, Currency: "EUR", K: 5}

	ran := 0
	for _, def := range tools.Definitions() {
		inputs := []map[string]any{{}}
		for _, name := range def.Required {
			var values []string
			if spec, ok := def.Properties[name].(map[string]any); ok {
				values, _ = spec["enum"].([]string)
			}
			if name == "funnel" {
				values = []string{"", "buy"}
			}
			var next []map[string]any
			for _, base := range inputs {
				for _, v := range values {
					m := map[string]any{}
					for k, x := range base {
						m[k] = x
					}
					m[name] = v
					next = append(next, m)
				}
			}
			inputs = next
		}
		for _, input := range inputs {
			raw, _ := json.Marshal(input)
			out, err := tools.Run(context.Background(), sctx, def.Name, raw)
			if err != nil {
				t.Errorf("%s %s: %v", def.Name, raw, err)
				continue
			}
			if _, err := json.Marshal(out); err != nil {
				t.Errorf("%s %s: result not JSON: %v", def.Name, raw, err)
			}
			ran++
		}
	}
	if ran < 100 {
		t.Fatalf("only %d tool invocations ran", ran)
	}

	// Funnel lookup resolves by name.
	out, err := tools.Run(context.Background(), sctx, "get_funnel", json.RawMessage(`{"period":"30d","funnel":"Buy"}`))
	if err != nil {
		t.Fatal(err)
	}
	if b, _ := json.Marshal(out); !strings.Contains(string(b), `"steps"`) {
		t.Fatalf("funnel not resolved: %s", b)
	}
	if _, err := tools.Run(context.Background(), sctx, "get_overview", json.RawMessage(`{"period":"forever"}`)); err == nil {
		t.Fatal("unknown period accepted")
	}
}
