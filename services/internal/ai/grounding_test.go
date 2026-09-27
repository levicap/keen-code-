package ai

import (
	"strings"
	"testing"
)

func evidence(json string) *Grounding {
	g := &Grounding{}
	g.AddEvidence([]byte(json))
	return g
}

func TestUnsupportedNumbers(t *testing.T) {
	g := evidence(`{"revenue": 6180.0, "visitors": 3210, "customers": 94, "conversion_rate": 0.0293, "lcp_p75_ms": 2412}`)
	cases := map[string]int{
		"Reddit brought 3,210 visitors, 94 customers and €6,180 revenue.": 0,
		"Revenue was €6.2K.":                   0, // rounded compact
		"Conversion rate was 2.9%.":            0, // fraction as percent
		"LCP p75 is 2.4 s.":                    0, // ms as seconds; p75 is an identifier
		"Over the last 7 days in 2026, step 2": 0, // time words and years are not claims
		"Revenue was €9,999.":                  1,
		"Conversion rate was 4.2%.":            1,
		"We had 3,211 visitors.":               1, // off by one at integer precision
	}
	for text, want := range cases {
		if got := g.Unsupported(text); len(got) != want {
			t.Errorf("%q: unsupported %v, want %d", text, got, want)
		}
	}
}

func TestPositionWordsAreNotClaims(t *testing.T) {
	g := evidence(`{"revenue": 91234}`) // nothing near small integers
	for _, text := range []string{"Step 2 of the funnel", "the top 5 sources", "over 30 days", "in 2026"} {
		if bad := g.Unsupported(text); len(bad) != 0 {
			t.Errorf("%q flagged %v", text, bad)
		}
	}
	if bad := g.Unsupported("5 customers churned"); len(bad) != 1 {
		t.Errorf("a bare count must still be checked, got %v", bad)
	}
}

func TestCalculations(t *testing.T) {
	g := evidence(`{"revenue": 8200, "previous_revenue": 10000}`)
	if p := g.CheckCalculation("(8,200 - 10,000) / 10,000", "-18%"); len(p) != 0 {
		t.Fatalf("valid calculation rejected: %v", p)
	}
	// The result is now evidence for facts.
	if bad := g.Unsupported("Revenue fell 18%."); len(bad) != 0 {
		t.Fatalf("calculated result not usable: %v", bad)
	}
	if p := g.CheckCalculation("8200 / 10000", "0.9"); len(p) == 0 {
		t.Fatal("wrong result accepted")
	}
	if p := g.CheckCalculation("7000 / 10000", "0.7"); len(p) == 0 || !strings.Contains(p[0], "operand 7000") {
		t.Fatalf("ungrounded operand accepted: %v", p)
	}
	if p := g.CheckCalculation("8200 / (10000 - 10000)", "1"); len(p) == 0 {
		t.Fatal("division by zero accepted")
	}
}

func TestEvaluate(t *testing.T) {
	for expr, want := range map[string]float64{
		"1 + 2 * 3": 7, "(1 + 2) * 3": 9, "6180 / 3210": 6180.0 / 3210, "-5 + 10": 5, "50%": 0.5, "2 × 3": 6, "€1,200 / 4": 300,
	} {
		got, err := evaluate(expr)
		if err != nil || got != want {
			t.Errorf("evaluate(%q) = %v, %v; want %v", expr, got, err, want)
		}
	}
	for _, bad := range []string{"", "1 +", "abc", "(1", "1) "} {
		if _, err := evaluate(bad); err == nil {
			t.Errorf("evaluate(%q) should fail", bad)
		}
	}
}
