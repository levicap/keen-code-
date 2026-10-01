package milestones

import (
	"testing"
	"time"

	"keen/internal/analytics"
)

func byKey(r Result) map[string]Quest {
	m := map[string]Quest{}
	for _, q := range r.Quests {
		m[q.Key] = q
	}
	return m
}

func TestEvaluateNewSite(t *testing.T) {
	r := Evaluate(Facts{Currency: "EUR"}, nil, time.Now())
	if r.Done != 0 || r.Level != 1 || r.Total != len(quests) {
		t.Fatalf("new site: %+v", r)
	}
	if q := byKey(r)["revenue_1k"]; q.Target != 100000 || q.Unit != Money {
		t.Fatalf("revenue target in minor units: %+v", q)
	}
	if q := byKey(Evaluate(Facts{Currency: "JPY"}, nil, time.Now()))["revenue_1k"]; q.Target != 1000 {
		t.Fatalf("zero-decimal currency target: %+v", q)
	}
}

func TestEvaluateEarnsAndKeeps(t *testing.T) {
	now := time.Date(2026, 10, 1, 9, 0, 0, 0, time.UTC)
	f := Facts{Currency: "EUR", Goals: 1, MilestoneStats: analytics.MilestoneStats{
		HasEvents: true, Visitors30d: 1200, NewCustomers30d: 30, Countries30d: 3,
	}}
	r := Evaluate(f, nil, now)
	q := byKey(r)
	for _, k := range []string{"install", "first_goal", "visitors_100", "visitors_1k", "conversion_2pct"} {
		if q[k].EarnedAt == nil || !q[k].New {
			t.Errorf("%s should be newly earned: %+v", k, q[k])
		}
	}
	if q["visitors_10k"].EarnedAt != nil || q["visitors_10k"].Progress != 1200 {
		t.Errorf("visitors_10k in progress: %+v", q["visitors_10k"])
	}
	if r.Done != 5 || r.Level != 3 {
		t.Fatalf("done=%d level=%d", r.Done, r.Level)
	}

	// Traffic drops: stored badges stay, and aren't "new" again.
	earned := map[string]time.Time{"visitors_1k": now.Add(-time.Hour)}
	q = byKey(Evaluate(Facts{Currency: "EUR"}, earned, now))
	if q["visitors_1k"].EarnedAt == nil || q["visitors_1k"].New {
		t.Fatalf("kept badge: %+v", q["visitors_1k"])
	}
}

func TestQuestKeysUnique(t *testing.T) {
	seen := map[string]bool{}
	for _, q := range quests {
		if seen[q.Key] {
			t.Fatalf("duplicate quest key %q", q.Key)
		}
		seen[q.Key] = true
	}
}
