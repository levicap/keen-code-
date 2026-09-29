package analytics

import (
	"context"
	"fmt"
	"strings"

	"keen/internal/ch"
	"keen/internal/goals"
	"keen/internal/privacy"
	"keen/internal/tenant"
)

// matchSQL turns a goal/step matcher into a condition on events. The match
// value is bound as parameter `param`.
func matchSQL(m goals.Matcher, param string, p ch.Params) string {
	switch m.Kind {
	case "purchase":
		return "name = '$purchase'"
	case "scroll":
		// Depth is validated to 1-100 before a matcher is stored.
		cond := fmt.Sprintf("(name = '$scroll' AND toUInt8OrZero(props['depth']) >= %d", max(1, min(100, m.Depth)))
		if prefix, ok := strings.CutSuffix(m.Match, "*"); ok {
			p[param] = prefix
			return cond + fmt.Sprintf(" AND startsWith(pathname, {%s:String}))", param)
		}
		if m.Match != "" {
			p[param] = m.Match
			return cond + fmt.Sprintf(" AND pathname = {%s:String})", param)
		}
		return cond + ")"
	case "page":
		if prefix, ok := strings.CutSuffix(m.Match, "*"); ok {
			p[param] = prefix
			return fmt.Sprintf("(name = 'pageview' AND startsWith(pathname, {%s:String}))", param)
		}
		p[param] = m.Match
		return fmt.Sprintf("(name = 'pageview' AND pathname = {%s:String})", param)
	default:
		p[param] = m.Match
		return fmt.Sprintf("name = {%s:String}", param)
	}
}

type GoalStat struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Kind        string   `json:"kind"`
	Visitors    *uint64  `json:"visitors"`    // unique visitors who converted
	Completions *uint64  `json:"completions"` // total times the goal was reached
	Rate        *float64 `json:"rate"`        // visitors / all visitors
}

// Goals reports conversions per goal. Each goal is a segment, so goals
// reached by fewer than k visitors are redacted.
func (e *Engine) Goals(ctx context.Context, sc tenant.Scope, q Query, list []goals.Goal) (privacy.Safe[[]GoalStat], error) {
	if len(list) == 0 {
		return privacy.Unsegmented([]GoalStat{}), nil
	}
	where, p := q.where()
	cols := []string{"uniq(visitor_id)"}
	for i, g := range list {
		cond := matchSQL(g.Matcher, fmt.Sprintf("g%d", i), p)
		cols = append(cols, fmt.Sprintf("uniqIf(visitor_id, %s)", cond), fmt.Sprintf("countIf(%s)", cond))
	}
	vals := make([]uint64, len(cols))
	dest := make([]any, len(cols))
	for i := range vals {
		dest[i] = &vals[i]
	}
	if err := ch.For(e.conn, sc).QueryRow(ctx, "SELECT "+strings.Join(cols, ", ")+" FROM events WHERE "+where, p).
		Scan(dest...); err != nil {
		return privacy.Safe[[]GoalStat]{}, err
	}
	total := vals[0]
	out := make([]GoalStat, len(list))
	for i, g := range list {
		v, c := vals[1+2*i], vals[2+2*i]
		out[i] = GoalStat{ID: g.ID.String(), Name: g.Name, Kind: g.Kind, Visitors: &v, Completions: &c}
		if total > 0 {
			r := float64(v) / float64(total)
			out[i].Rate = &r
		}
	}
	return privacy.Series(out, q.K, func(s GoalStat) uint64 { return *s.Visitors },
		func(s *GoalStat) { s.Visitors, s.Completions, s.Rate = nil, nil, nil }), nil
}

type FunnelStep struct {
	Name     string   `json:"name"`
	Visitors *uint64  `json:"visitors"`  // visitors who reached this step, in order, within the window
	Rate     *float64 `json:"rate"`      // share of the visitors who entered (step 1)
	StepRate *float64 `json:"step_rate"` // share of the previous step's visitors
}

// Funnel counts visitors who complete the steps in order within window
// (seconds) of the first step. Session-level filters (source, device…)
// apply; a page filter would cut steps out of the sequence, so it's ignored.
// Steps reached by fewer than k visitors are redacted. Visitor IDs rotate
// daily in cookieless mode, so longer windows only join days in first-party
// storage mode.
func (e *Engine) Funnel(ctx context.Context, sc tenant.Scope, q Query, steps []goals.Step, window int) (privacy.Safe[[]FunnelStep], error) {
	q = q.withoutPageFilter()
	where, p := q.where()
	conds := make([]string, len(steps))
	for i, st := range steps {
		conds[i] = matchSQL(st.Matcher, fmt.Sprintf("s%d", i), p)
	}
	if window <= 0 {
		window = goals.DefaultWindow
	}
	var rows []funnelLevel
	// Microsecond timestamps keep same-second steps in order.
	if err := ch.For(e.conn, sc).Select(ctx, &rows, fmt.Sprintf(`
		SELECT level, count() AS visitors FROM (
			SELECT visitor_id, windowFunnel(%d)(toUInt64(toUnixTimestamp64Micro(ts)), %s) AS level
			FROM events WHERE %s
			GROUP BY visitor_id
		) WHERE level > 0 GROUP BY level`, int64(window)*1_000_000, strings.Join(conds, ", "), where), p); err != nil {
		return privacy.Safe[[]FunnelStep]{}, err
	}
	return privacy.Series(funnelSteps(steps, rows), q.K, func(s FunnelStep) uint64 { return *s.Visitors },
		func(s *FunnelStep) { s.Visitors, s.Rate, s.StepRate = nil, nil, nil }), nil
}

// funnelLevel is how many visitors got exactly Level steps deep.
type funnelLevel struct {
	Level    uint8  `ch:"level"`
	Visitors uint64 `ch:"visitors"`
}

// funnelSteps turns "deepest step reached" counts into per-step totals.
func funnelSteps(steps []goals.Step, rows []funnelLevel) []FunnelStep {
	reached := make([]uint64, len(steps))
	for _, r := range rows {
		for i := 0; i < int(r.Level) && i < len(steps); i++ {
			reached[i] += r.Visitors
		}
	}
	out := make([]FunnelStep, len(steps))
	for i, st := range steps {
		n := reached[i]
		out[i] = FunnelStep{Name: st.Name, Visitors: &n}
		if reached[0] > 0 {
			r := float64(n) / float64(reached[0])
			out[i].Rate = &r
		}
		if i > 0 && reached[i-1] > 0 {
			r := float64(n) / float64(reached[i-1])
			out[i].StepRate = &r
		}
	}
	return out
}
