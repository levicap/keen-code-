package privacy

import (
	"encoding/json"
	"testing"
)

type row struct {
	Value    string
	Visitors uint64
}

func breakdown(rows []row, k int) BreakdownResult[row] {
	return Breakdown(rows, k,
		func(r row) uint64 { return r.Visitors },
		func(dst *row, src row) { dst.Visitors += src.Visitors },
		func() row { return row{Value: "(other)"} },
	).Value()
}

func values(rs []row) []string {
	out := []string{}
	for _, r := range rs {
		out = append(out, r.Value)
	}
	return out
}

func TestBreakdownFoldsSmallGroups(t *testing.T) {
	res := breakdown([]row{{"FR", 50}, {"DE", 40}, {"LU", 3}, {"MC", 2}, {"AD", 1}}, 5)
	if got := values(res.Rows); len(got) != 2 || got[0] != "FR" || got[1] != "DE" {
		t.Fatalf("visible rows = %v", got)
	}
	if res.Other == nil || res.Other.Visitors != 6 || res.OtherGroups != 3 {
		t.Fatalf("other = %+v (%d groups)", res.Other, res.OtherGroups)
	}
}

func TestBreakdownComplementarySuppression(t *testing.T) {
	// LU alone (3) is under k. Showing FR, DE and the site total would reveal
	// LU by subtraction, so the smallest visible row (DE) must be folded too.
	res := breakdown([]row{{"FR", 50}, {"DE", 8}, {"LU", 3}}, 5)
	if got := values(res.Rows); len(got) != 1 || got[0] != "FR" {
		t.Fatalf("visible rows = %v, want [FR]", got)
	}
	if res.Other == nil || res.Other.Visitors != 11 || res.OtherGroups != 2 {
		t.Fatalf("other = %+v", res.Other)
	}
}

func TestBreakdownAllSmallIsSuppressed(t *testing.T) {
	res := breakdown([]row{{"LU", 2}, {"MC", 1}}, 5)
	if !res.Suppressed || res.Other != nil || len(res.Rows) != 0 {
		t.Fatalf("expected full suppression, got %+v", res)
	}
}

func TestBreakdownNothingSmall(t *testing.T) {
	res := breakdown([]row{{"FR", 5}, {"DE", 9}}, 5)
	if res.Other != nil || res.Suppressed || len(res.Rows) != 2 || res.Rows[0].Value != "FR" {
		t.Fatalf("unexpected %+v", res)
	}
}

func TestBreakdownOtherNeverBelowK(t *testing.T) {
	// Property: whenever Other is present, it meets the threshold.
	for k := 2; k <= 10; k++ {
		for a := uint64(0); a < 12; a++ {
			for b := uint64(0); b < 12; b++ {
				res := breakdown([]row{{"a", a}, {"b", b}, {"c", 1}}, k)
				if res.Other != nil && res.Other.Visitors < uint64(k) {
					t.Fatalf("k=%d a=%d b=%d: other=%d below k", k, a, b, res.Other.Visitors)
				}
				for _, r := range res.Rows {
					if r.Visitors < uint64(k) {
						t.Fatalf("k=%d: visible row %v below k", k, r)
					}
				}
			}
		}
	}
}

func TestSeriesAndTotal(t *testing.T) {
	type pt struct{ V *uint64 }
	n := func(v uint64) *uint64 { return &v }
	s := Series([]pt{{n(10)}, {n(2)}}, 5, func(p pt) uint64 { return *p.V }, func(p *pt) { p.V = nil }).Value()
	if s[0].V == nil || s[1].V != nil {
		t.Fatalf("series redaction wrong: %+v", s)
	}
	tot := Total(pt{n(3)}, 3, 5, func(p *pt) { p.V = nil }).Value()
	if tot.V != nil {
		t.Fatal("total under k must be redacted")
	}
}

func TestSafeMarshalsInnerValue(t *testing.T) {
	b, _ := json.Marshal(Unsegmented(map[string]int{"visitors": 3}))
	if string(b) != `{"visitors":3}` {
		t.Fatalf("got %s", b)
	}
}
