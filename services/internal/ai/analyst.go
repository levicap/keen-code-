package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/anthropics/anthropic-sdk-go"
	"github.com/anthropics/anthropic-sdk-go/option"
	"github.com/anthropics/anthropic-sdk-go/packages/param"
	"github.com/anthropics/anthropic-sdk-go/shared/constant"
)

// DefaultModel is used when KEEN_AI_MODEL is not set.
const DefaultModel = "claude-opus-5"

// LLM sends one Messages API request. The Claude implementation calls the
// Anthropic API; tests script responses.
type LLM interface {
	New(ctx context.Context, params anthropic.BetaMessageNewParams) (*anthropic.BetaMessage, error)
}

type claudeLLM struct{ client anthropic.Client }

// NewClaude returns an LLM backed by the Anthropic API.
func NewClaude(apiKey string) LLM {
	return &claudeLLM{client: anthropic.NewClient(option.WithAPIKey(apiKey), option.WithMaxRetries(2))}
}

func (c *claudeLLM) New(ctx context.Context, params anthropic.BetaMessageNewParams) (*anthropic.BetaMessage, error) {
	// Server-side fallbacks keep the analyst available if the primary model is overloaded.
	params.Fallbacks = anthropic.BetaFallbacksParamUnion{OfDefault: constant.ValueOf[constant.Default]()}
	params.Betas = append(params.Betas, anthropic.AnthropicBetaServerSideFallback2026_07_01)
	return c.client.Beta.Messages.New(ctx, params)
}

// Answer is the analyst's structured, validated reply.
type Answer struct {
	Headline        Statement     `json:"headline"`
	Facts           []Fact        `json:"facts"`
	Calculations    []Calculation `json:"calculations"`
	Assumptions     []string      `json:"assumptions"`
	Recommendations []Statement   `json:"recommendations"`
	// Verified is true when every number in the answer was traced to a tool result.
	Verified bool `json:"verified"`
	// Refused is set when the model declined; Message explains it to the user.
	Refused bool   `json:"refused,omitempty"`
	Message string `json:"message,omitempty"`
}

type Statement struct {
	Text     string   `json:"text"`
	Verified bool     `json:"verified"`
	Problems []string `json:"problems,omitempty"`
}

type Fact struct {
	Statement
	Evidence []string `json:"evidence"`
}

type Calculation struct {
	Description string   `json:"description"`
	Formula     string   `json:"formula"`
	Result      string   `json:"result"`
	Verified    bool     `json:"verified"`
	Problems    []string `json:"problems,omitempty"`
}

// ToolCall records one tool the analyst ran, for display and audit.
type ToolCall struct {
	ID     string          `json:"id"`
	Name   string          `json:"name"`
	Input  json.RawMessage `json:"input"`
	Result json.RawMessage `json:"result,omitempty"`
	Error  string          `json:"error,omitempty"`
}

// Result is an answer plus how it was produced.
type Result struct {
	Answer       Answer
	ToolCalls    []ToolCall
	Model        string
	InputTokens  int64
	OutputTokens int64
}

// Turn is an earlier question and answer in the same conversation.
type Turn struct {
	Question string
	Answer   Answer
}

// Analyst answers questions about one site with tools and grounding checks.
type Analyst struct {
	LLM           LLM
	Tools         Toolbox
	Model         string
	MaxIterations int
	Log           *slog.Logger
	Now           func() time.Time
}

const (
	finalAnswerTool = "final_answer"
	maxResultBytes  = 24 << 10
)

const systemPrompt = `You are the analyst inside Keen Analytics, a privacy-first web analytics product. You answer a site owner's questions about their traffic, conversions, revenue and performance.

How to work:
- Get every number from the tools. Never estimate, recall or invent figures. Call as many tools as you need; call them in parallel when they are independent.
- Finish by calling final_answer exactly once. Do not answer in plain text.
- Each fact cites the ids of the tool calls (the tool_use ids) whose results contain its numbers.
- Any number that is not copied from a tool result (a ratio, difference, percentage change, share, multiple) must appear as a calculation with a formula made only of numbers from tool results, e.g. "(8200 - 10000) / 10000" = "-18%". Facts may then quote the result.
- Write numbers the way they appear in the results or rounded from them (3,210; €6,180 or €6.2K; 2.9%). The system verifies every number; unverifiable ones are shown to the user as unverified.
- Rates in tool results are fractions (0.029 means 2.9%). Money is in the site currency's major units. Timings are milliseconds.
- If the data cannot answer the question, say so in the headline and explain what is missing. Say when groups were hidden for privacy or were too small to draw conclusions; do not infer from small samples.

What the data is:
- Aggregates only. There are no individual visitors, users, IP addresses or personal data, and you must not attempt to single out or describe individuals.
- Groups smaller than the site's minimum group size are hidden or merged.
- Revenue comes from Stripe and is attributed to the first visit that led to the customer (first-touch); revenue that could not be linked is "Unattributed".
- Comparisons in tools are against the preceding period of equal length.

Recommendations are concrete next steps tied to the facts. Keep the answer short and plain. Reply in the language of the question.`

func finalAnswerDef() ToolDef {
	str := map[string]any{"type": "string"}
	obj := func(props map[string]any, required ...string) map[string]any {
		return map[string]any{"type": "object", "properties": props, "required": required, "additionalProperties": false}
	}
	arr := func(items any) map[string]any { return map[string]any{"type": "array", "items": items} }
	return ToolDef{
		Name:        finalAnswerTool,
		Description: "Submit the answer. Every number must come from cited tool results or from a calculation.",
		Properties: map[string]any{
			"headline": map[string]any{"type": "string", "description": "One or two sentences that directly answer the question."},
			"facts": arr(obj(map[string]any{
				"text":     str,
				"evidence": map[string]any{"type": "array", "items": str, "description": "tool_use ids whose results support the numbers in text"},
			}, "text", "evidence")),
			"calculations": arr(obj(map[string]any{
				"description": str,
				"formula":     map[string]any{"type": "string", "description": "Arithmetic using only numbers from tool results: + - * / and parentheses"},
				"result":      map[string]any{"type": "string", "description": "The result as a single number, e.g. -18% or 1.9"},
			}, "description", "formula", "result")),
			"assumptions":     arr(str),
			"recommendations": arr(str),
		},
		Required: []string{"headline", "facts", "calculations", "assumptions", "recommendations"},
	}
}

func toolParams(defs []ToolDef) []anthropic.BetaToolUnionParam {
	out := make([]anthropic.BetaToolUnionParam, 0, len(defs))
	for _, d := range defs {
		props := d.Properties
		if props == nil {
			props = map[string]any{}
		}
		required := d.Required
		if required == nil {
			required = []string{}
		}
		t := anthropic.BetaToolParam{
			Name:        d.Name,
			Description: param.NewOpt(d.Description),
			InputSchema: anthropic.BetaToolInputSchemaParam{
				Properties:  props,
				Required:    required,
				ExtraFields: map[string]any{"additionalProperties": false},
			},
			Strict: param.NewOpt(true),
		}
		out = append(out, anthropic.BetaToolUnionParam{OfTool: &t})
	}
	return out
}

// ErrUnavailable is returned when the model could not produce an answer.
var ErrUnavailable = errors.New("the analyst could not produce an answer")

// Ask answers question for the site, using earlier turns as context.
func (a *Analyst) Ask(ctx context.Context, site SiteContext, history []Turn, question string) (*Result, error) {
	model := a.Model
	if model == "" {
		model = DefaultModel
	}
	maxIter := a.MaxIterations
	if maxIter == 0 {
		maxIter = 12
	}
	now := time.Now
	if a.Now != nil {
		now = a.Now
	}
	res := &Result{Model: model}
	defs := append(a.Tools.Definitions(), finalAnswerDef())
	params := anthropic.BetaMessageNewParams{
		Model:     anthropic.Model(model),
		MaxTokens: 16000,
		System: []anthropic.BetaTextBlockParam{{
			Text: systemPrompt,
		}},
		Tools:    toolParams(defs),
		Thinking: anthropic.BetaThinkingConfigParamUnion{OfAdaptive: &anthropic.BetaThinkingConfigAdaptiveParam{}},
	}
	params.System[0].CacheControl = anthropic.NewBetaCacheControlEphemeralParam()

	var prompt strings.Builder
	local := now().In(site.Timezone)
	fmt.Fprintf(&prompt, "Site: %s\nToday: %s (%s), timezone %s\nCurrency: %s\nMinimum group size: %d\n",
		site.Name, local.Format(time.DateOnly), local.Weekday(), site.Timezone, site.Currency, site.K)
	if len(history) > 0 {
		prompt.WriteString("\nEarlier in this conversation (numbers there are not evidence; call tools again if you need them):\n")
		for _, t := range history {
			fmt.Fprintf(&prompt, "Q: %s\nA: %s\n", t.Question, t.Answer.summary())
		}
	}
	fmt.Fprintf(&prompt, "\nQuestion: %s", question)
	messages := []anthropic.BetaMessageParam{anthropic.NewBetaUserMessage(anthropic.NewBetaTextBlock(prompt.String()))}

	ground := &Grounding{}
	results := map[string]*Grounding{} // tool_use id → its evidence
	revised, nudged := false, false
	var last *Answer

	for iter := 0; iter < maxIter; iter++ {
		params.Messages = messages
		msg, err := a.LLM.New(ctx, params)
		if err != nil {
			return nil, err
		}
		res.InputTokens += msg.Usage.InputTokens + msg.Usage.CacheReadInputTokens + msg.Usage.CacheCreationInputTokens
		res.OutputTokens += msg.Usage.OutputTokens

		switch msg.StopReason {
		case anthropic.BetaStopReasonRefusal:
			res.Answer = Answer{Refused: true, Message: "The analyst can't help with that request. Ask about your site's traffic, conversions, revenue or performance."}
			return res, nil
		case anthropic.BetaStopReasonMaxTokens:
			if last != nil {
				res.Answer = *last
				return res, nil
			}
			return nil, fmt.Errorf("%w: response too long", ErrUnavailable)
		}
		messages = append(messages, msg.ToParam())

		var toolUses []toolUse
		for _, block := range msg.Content {
			if block.Type == "tool_use" {
				toolUses = append(toolUses, toolUse{ID: block.ID, Name: block.Name, Input: block.Input})
			}
		}
		if len(toolUses) == 0 {
			if nudged {
				break
			}
			nudged = true
			messages = append(messages, anthropic.NewBetaUserMessage(anthropic.NewBetaTextBlock("Submit your answer by calling final_answer.")))
			continue
		}

		// Run data tools first so a final_answer in the same turn can cite them.
		var replies []anthropic.BetaContentBlockParamUnion
		var final *toolUse
		for i := range toolUses {
			tu := toolUses[i]
			if tu.Name == finalAnswerTool {
				final = &toolUses[i]
				continue
			}
			call := ToolCall{ID: tu.ID, Name: tu.Name, Input: tu.Input}
			out, err := a.runTool(ctx, site, tu.Name, tu.Input)
			if err != nil {
				call.Error = err.Error()
				replies = append(replies, anthropic.NewBetaToolResultBlock(tu.ID, "Error: "+err.Error(), true))
			} else {
				call.Result = out
				g := &Grounding{}
				g.AddEvidence(out)
				results[tu.ID] = g
				ground.AddEvidence(out)
				replies = append(replies, anthropic.NewBetaToolResultBlock(tu.ID, string(out), false))
			}
			res.ToolCalls = append(res.ToolCalls, call)
		}
		if final != nil {
			answer, problems := validate(final.Input, ground, results)
			if len(problems) == 0 || revised {
				res.Answer = answer
				return res, nil
			}
			revised = true
			last = &answer
			replies = append(replies, anthropic.NewBetaToolResultBlock(final.ID,
				"The answer was not accepted because some numbers could not be verified:\n- "+strings.Join(problems, "\n- ")+
					"\nCorrect these (cite the right tool_use ids, fix the arithmetic, or move derived numbers into calculations) and call final_answer again.", true))
		}
		messages = append(messages, anthropic.BetaMessageParam{Role: anthropic.BetaMessageParamRoleUser, Content: replies})
	}
	if last != nil {
		res.Answer = *last
		return res, nil
	}
	return nil, fmt.Errorf("%w: no final answer", ErrUnavailable)
}

func (a *Analyst) runTool(ctx context.Context, site SiteContext, name string, input json.RawMessage) (json.RawMessage, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	out, err := a.Tools.Run(ctx, site, name, input)
	if err != nil {
		if a.Log != nil && ctx.Err() == nil {
			a.Log.Warn("ai tool failed", "tool", name, "err", err)
		}
		return nil, err
	}
	b, err := json.Marshal(out)
	if err != nil {
		return nil, err
	}
	if len(b) > maxResultBytes {
		return nil, fmt.Errorf("result too large; ask for a narrower breakdown")
	}
	return b, nil
}

type toolUse struct {
	ID, Name string
	Input    json.RawMessage
}

type finalInput struct {
	Headline string `json:"headline"`
	Facts    []struct {
		Text     string   `json:"text"`
		Evidence []string `json:"evidence"`
	} `json:"facts"`
	Calculations []struct {
		Description string `json:"description"`
		Formula     string `json:"formula"`
		Result      string `json:"result"`
	} `json:"calculations"`
	Assumptions     []string `json:"assumptions"`
	Recommendations []string `json:"recommendations"`
}

// validate checks every number in a final answer. Calculation operands must
// come from tool results; fact numbers must come from the tool results the
// fact cites or from verified calculations; the headline and recommendations
// may use any tool result or calculation.
func validate(raw json.RawMessage, all *Grounding, byCall map[string]*Grounding) (Answer, []string) {
	var in finalInput
	if err := json.Unmarshal(raw, &in); err != nil {
		return Answer{}, []string{"final_answer input is not valid: " + err.Error()}
	}
	var problems []string
	ans := Answer{Assumptions: in.Assumptions, Facts: []Fact{}, Calculations: []Calculation{}, Recommendations: []Statement{}}
	if ans.Assumptions == nil {
		ans.Assumptions = []string{}
	}

	calcs := &Grounding{}
	for _, c := range in.Calculations {
		check := &Grounding{evidence: append([]float64(nil), all.evidence...)}
		p := check.CheckCalculation(c.Formula, c.Result)
		if len(p) == 0 {
			v, _ := evaluate(c.Formula)
			calcs.add(v)
			for _, n := range numbersIn(c.Result) {
				calcs.evidence = append(calcs.evidence, n.Value)
			}
		}
		for _, msg := range p {
			problems = append(problems, fmt.Sprintf("calculation %q: %s", c.Description, msg))
		}
		ans.Calculations = append(ans.Calculations, Calculation{Description: c.Description, Formula: c.Formula, Result: c.Result, Verified: len(p) == 0, Problems: p})
	}

	for _, f := range in.Facts {
		g := &Grounding{evidence: append([]float64(nil), calcs.evidence...)}
		var p []string
		for _, id := range f.Evidence {
			if r, ok := byCall[id]; ok {
				g.evidence = append(g.evidence, r.evidence...)
			} else {
				p = append(p, fmt.Sprintf("cites %q, which is not a successful tool call", id))
			}
		}
		for _, n := range g.Unsupported(f.Text) {
			p = append(p, fmt.Sprintf("%s is not in the cited results or calculations", n))
		}
		for _, msg := range p {
			problems = append(problems, fmt.Sprintf("fact %q: %s", f.Text, msg))
		}
		ans.Facts = append(ans.Facts, Fact{Statement: Statement{Text: f.Text, Verified: len(p) == 0, Problems: p}, Evidence: f.Evidence})
	}

	loose := &Grounding{evidence: append(append([]float64(nil), all.evidence...), calcs.evidence...)}
	statement := func(label, text string) Statement {
		var p []string
		for _, n := range loose.Unsupported(text) {
			p = append(p, fmt.Sprintf("%s is not in any tool result or calculation", n))
		}
		for _, msg := range p {
			problems = append(problems, fmt.Sprintf("%s %q: %s", label, text, msg))
		}
		return Statement{Text: text, Verified: len(p) == 0, Problems: p}
	}
	ans.Headline = statement("headline", in.Headline)
	for _, r := range in.Recommendations {
		ans.Recommendations = append(ans.Recommendations, statement("recommendation", r))
	}
	ans.Verified = len(problems) == 0
	return ans, problems
}

// summary is a short text form of an answer for conversation context.
func (a Answer) summary() string {
	if a.Refused {
		return "(declined)"
	}
	parts := []string{a.Headline.Text}
	for _, f := range a.Facts {
		parts = append(parts, f.Text)
	}
	return strings.Join(parts, " ")
}
