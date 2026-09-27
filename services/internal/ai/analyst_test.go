package ai

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/anthropics/anthropic-sdk-go"
	"github.com/google/uuid"

	"keen/internal/tenant"
)

// scriptedLLM replays canned responses and records every request.
type scriptedLLM struct {
	responses []string
	requests  []anthropic.BetaMessageNewParams
}

func (s *scriptedLLM) New(_ context.Context, p anthropic.BetaMessageNewParams) (*anthropic.BetaMessage, error) {
	s.requests = append(s.requests, p)
	if len(s.responses) == 0 {
		return nil, errors.New("script exhausted")
	}
	var m anthropic.BetaMessage
	if err := json.Unmarshal([]byte(s.responses[0]), &m); err != nil {
		return nil, err
	}
	s.responses = s.responses[1:]
	return &m, nil
}

func (s *scriptedLLM) lastRequestJSON(t *testing.T) string {
	b, err := json.Marshal(s.requests[len(s.requests)-1].Messages)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func reply(stop string, blocks ...string) string {
	return `{"id":"msg","type":"message","role":"assistant","model":"claude-opus-5","stop_reason":"` + stop +
		`","content":[` + strings.Join(blocks, ",") + `],"usage":{"input_tokens":100,"output_tokens":20}}`
}

func toolUseBlock(id, name, input string) string {
	return `{"type":"tool_use","id":"` + id + `","name":"` + name + `","input":` + input + `}`
}

type fakeTools struct {
	scopes []tenant.Scope
	fail   bool
}

func (f *fakeTools) Definitions() []ToolDef {
	return []ToolDef{{Name: "get_revenue", Description: "revenue", Properties: map[string]any{"period": periodSchema}, Required: []string{"period"}}}
}

func (f *fakeTools) Run(_ context.Context, site SiteContext, name string, _ json.RawMessage) (any, error) {
	f.scopes = append(f.scopes, site.Scope)
	if f.fail {
		return nil, errors.New("clickhouse unavailable")
	}
	return map[string]any{"current": map[string]any{"revenue": 8200.0, "visitors": 3210}, "previous": map[string]any{"revenue": 10000.0}}, nil
}

var testSite = SiteContext{
	Scope: tenant.Scope{OrgID: uuid.New(), SiteID: uuid.New()}, Name: "shop.example",
	Timezone: time.UTC, Currency: "EUR", K: 5,
}

const goodFinal = `{"headline":"Revenue fell 18% to €8,200.","facts":[{"text":"Revenue was €8,200 vs €10,000.","evidence":["t1"]}],
	"calculations":[{"description":"change","formula":"(8200 - 10000) / 10000","result":"-18%"}],
	"assumptions":[],"recommendations":["Look at the 3,210 visitors' sources."]}`

func newAnalyst(llm LLM, tools Toolbox) *Analyst {
	return &Analyst{LLM: llm, Tools: tools, Now: func() time.Time { return time.Date(2026, 9, 26, 12, 0, 0, 0, time.UTC) }}
}

func TestAskGroundedAnswer(t *testing.T) {
	llm := &scriptedLLM{responses: []string{
		reply("tool_use", toolUseBlock("t1", "get_revenue", `{"period":"7d"}`)),
		reply("tool_use", toolUseBlock("t2", "final_answer", goodFinal)),
	}}
	tools := &fakeTools{}
	res, err := newAnalyst(llm, tools).Ask(context.Background(), testSite, nil, "How is revenue?")
	if err != nil {
		t.Fatal(err)
	}
	if !res.Answer.Verified || !res.Answer.Facts[0].Verified || !res.Answer.Calculations[0].Verified {
		t.Fatalf("expected verified answer: %+v", res.Answer)
	}
	if len(res.ToolCalls) != 1 || res.ToolCalls[0].Name != "get_revenue" || len(res.ToolCalls[0].Result) == 0 {
		t.Fatalf("tool calls: %+v", res.ToolCalls)
	}
	// The site scope comes from the server, never from the model.
	if len(tools.scopes) != 1 || tools.scopes[0] != testSite.Scope {
		t.Fatalf("scope: %+v", tools.scopes)
	}
	if res.InputTokens != 200 || res.OutputTokens != 40 {
		t.Fatalf("usage %d/%d", res.InputTokens, res.OutputTokens)
	}
	first := llm.requests[0]
	if first.Model != DefaultModel || len(first.Tools) != 2 || first.System[0].CacheControl.Type != "ephemeral" {
		t.Fatalf("request params: model=%s tools=%d", first.Model, len(first.Tools))
	}
	if b, _ := json.Marshal(first.Tools[1]); !strings.Contains(string(b), `"strict":true`) || !strings.Contains(string(b), `"additionalProperties":false`) {
		t.Fatalf("final_answer schema not strict: %s", b)
	}
	if b, _ := json.Marshal(first.Messages); !strings.Contains(string(b), "Today: 2026-09-26") || !strings.Contains(string(b), "Currency: EUR") {
		t.Fatalf("site context missing: %s", b)
	}
}

func TestAskRevisesUngroundedAnswer(t *testing.T) {
	bad := strings.Replace(goodFinal, "€8,200 vs", "€8,900 vs", 1)
	llm := &scriptedLLM{responses: []string{
		reply("tool_use", toolUseBlock("t1", "get_revenue", `{"period":"7d"}`)),
		reply("tool_use", toolUseBlock("t2", "final_answer", bad)),
		reply("tool_use", toolUseBlock("t3", "final_answer", goodFinal)),
	}}
	res, err := newAnalyst(llm, &fakeTools{}).Ask(context.Background(), testSite, nil, "How is revenue?")
	if err != nil {
		t.Fatal(err)
	}
	if !res.Answer.Verified {
		t.Fatalf("revised answer should verify: %+v", res.Answer)
	}
	if req := llm.lastRequestJSON(t); !strings.Contains(req, `"is_error":true`) || !strings.Contains(req, "€8,900") {
		t.Fatalf("revision request should explain the problem: %s", req)
	}
}

func TestAskFlagsWhatStillFailsAfterRevision(t *testing.T) {
	bad := strings.Replace(goodFinal, "€8,200 vs", "€8,900 vs", 1)
	bad = strings.Replace(bad, `"result":"-18%"`, `"result":"-25%"`, 1)
	llm := &scriptedLLM{responses: []string{
		reply("tool_use", toolUseBlock("t1", "get_revenue", `{"period":"7d"}`)),
		reply("tool_use", toolUseBlock("t2", "final_answer", bad)),
		reply("tool_use", toolUseBlock("t3", "final_answer", bad)),
	}}
	res, err := newAnalyst(llm, &fakeTools{}).Ask(context.Background(), testSite, nil, "How is revenue?")
	if err != nil {
		t.Fatal(err)
	}
	a := res.Answer
	if a.Verified || a.Facts[0].Verified || a.Calculations[0].Verified {
		t.Fatalf("problems must stay flagged: %+v", a)
	}
	if len(llm.requests) != 3 {
		t.Fatalf("expected exactly one revision, got %d requests", len(llm.requests))
	}
}

func TestFactsMustCiteTheirEvidence(t *testing.T) {
	uncited := strings.Replace(goodFinal, `"evidence":["t1"]`, `"evidence":["t9"]`, 1)
	g := &Grounding{}
	out, _ := json.Marshal(map[string]any{"revenue": 8200, "previous": 10000, "visitors": 3210})
	g.AddEvidence(out)
	byCall := map[string]*Grounding{"t1": g}
	ans, problems := validate(json.RawMessage(uncited), g, byCall)
	if ans.Facts[0].Verified || len(problems) == 0 || !strings.Contains(strings.Join(problems, " "), `"t9"`) {
		t.Fatalf("uncited fact accepted: %v", problems)
	}
	if ans, problems := validate(json.RawMessage(goodFinal), g, byCall); !ans.Verified {
		t.Fatalf("cited fact rejected: %v", problems)
	}
}

func TestAskRefusal(t *testing.T) {
	llm := &scriptedLLM{responses: []string{reply("refusal", `{"type":"text","text":""}`)}}
	res, err := newAnalyst(llm, &fakeTools{}).Ask(context.Background(), testSite, nil, "something off-topic")
	if err != nil {
		t.Fatal(err)
	}
	if !res.Answer.Refused || res.Answer.Message == "" {
		t.Fatalf("refusal not surfaced: %+v", res.Answer)
	}
}

func TestAskNudgesOnceForFinalAnswer(t *testing.T) {
	llm := &scriptedLLM{responses: []string{
		reply("tool_use", toolUseBlock("t1", "get_revenue", `{"period":"7d"}`)),
		reply("end_turn", `{"type":"text","text":"Revenue fell."}`),
		reply("tool_use", toolUseBlock("t2", "final_answer", goodFinal)),
	}}
	res, err := newAnalyst(llm, &fakeTools{}).Ask(context.Background(), testSite, nil, "How is revenue?")
	if err != nil || !res.Answer.Verified {
		t.Fatalf("nudge: %v %+v", err, res)
	}

	llm = &scriptedLLM{responses: []string{
		reply("end_turn", `{"type":"text","text":"Revenue fell."}`),
		reply("end_turn", `{"type":"text","text":"Revenue fell."}`),
	}}
	if _, err := newAnalyst(llm, &fakeTools{}).Ask(context.Background(), testSite, nil, "How is revenue?"); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("expected ErrUnavailable, got %v", err)
	}
}

func TestToolErrorsGoBackToTheModel(t *testing.T) {
	llm := &scriptedLLM{responses: []string{
		reply("tool_use", toolUseBlock("t1", "get_revenue", `{"period":"7d"}`)),
		reply("tool_use", toolUseBlock("t2", "final_answer", `{"headline":"Data is unavailable right now.","facts":[],"calculations":[],"assumptions":[],"recommendations":[]}`)),
	}}
	res, err := newAnalyst(llm, &fakeTools{fail: true}).Ask(context.Background(), testSite, nil, "How is revenue?")
	if err != nil {
		t.Fatal(err)
	}
	if res.ToolCalls[0].Error == "" || !strings.Contains(llm.lastRequestJSON(t), `"is_error":true`) {
		t.Fatal("tool error not reported to the model")
	}
	if !res.Answer.Verified {
		t.Fatalf("an answer without numbers is verified: %+v", res.Answer)
	}
}

func TestHistoryIsContextNotEvidence(t *testing.T) {
	llm := &scriptedLLM{responses: []string{
		reply("tool_use", toolUseBlock("t1", "final_answer", `{"headline":"Revenue was €8,200.","facts":[],"calculations":[],"assumptions":[],"recommendations":[]}`)),
		reply("tool_use", toolUseBlock("t2", "final_answer", `{"headline":"Revenue was €8,200.","facts":[],"calculations":[],"assumptions":[],"recommendations":[]}`)),
	}}
	history := []Turn{{Question: "Revenue?", Answer: Answer{Headline: Statement{Text: "Revenue was €8,200."}}}}
	res, err := newAnalyst(llm, &fakeTools{}).Ask(context.Background(), testSite, history, "And again?")
	if err != nil {
		t.Fatal(err)
	}
	if res.Answer.Verified {
		t.Fatal("numbers from earlier turns must not count as evidence")
	}
	if b, _ := json.Marshal(llm.requests[0].Messages); !strings.Contains(string(b), "Q: Revenue?") {
		t.Fatal("history missing from prompt")
	}
}
