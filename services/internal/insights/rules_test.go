package insights

import (
	"math"
	"strings"
	"testing"
	"time"
)

func week() Week {
	return Week{
		CurFrom: time.Date(2026, 9, 19, 0, 0, 0, 0, time.UTC), CurTo: time.Date(2026, 9, 26, 0, 0, 0, 0, time.UTC),
		Currency: "EUR", HasRevenue: true, Segments: map[string][2][]Segment{},
	}
}

func TestTwoProportionZ(t *testing.T) {
	if _, p := twoProportionZ(42, 1000, 31, 1000); p < 0.1 {
		t.Fatalf("4.2%% vs 3.1%% on 1000 each should not be significant, p=%v", p)
	}
	if _, p := twoProportionZ(420, 10000, 310, 10000); p > 0.001 {
		t.Fatalf("same rates on 10000 each should be significant, p=%v", p)
	}
	if _, p := twoProportionZ(0, 0, 1, 10); p != 1 {
		t.Fatal("empty group must not be significant")
	}
}

func TestRevenueChangeWithDriverAndShift(t *testing.T) {
	w := week()
	w.Cur = Totals{Visitors: 20000, Revenue: 820_000, NewCustomers: 500}
	w.Prev = Totals{Visitors: 20000, Revenue: 1_000_000, NewCustomers: 600}
	w.Segments["device"] = [2][]Segment{
		{{Value: "mobile", Visitors: 10000, Customers: 310, Revenue: 300_000}, {Value: "desktop", Visitors: 10000, Customers: 190, Revenue: 520_000}},
		{{Value: "mobile", Visitors: 10000, Customers: 420, Revenue: 450_000}, {Value: "desktop", Visitors: 10000, Customers: 180, Revenue: 550_000}},
	}
	w.Segments["landing_page"] = [2][]Segment{
		{{Value: "/pricing", Visitors: 6000, Customers: 150, Revenue: 250_000}, {Value: "/", Visitors: 14000, Customers: 350, Revenue: 570_000}},
		{{Value: "/pricing", Visitors: 6000, Customers: 260, Revenue: 400_000}, {Value: "/", Visitors: 14000, Customers: 340, Revenue: 600_000}},
	}
	in := RevenueChange(w)
	if in == nil {
		t.Fatal("expected a revenue insight")
	}
	for _, want := range []string{"Revenue decreased 18% this week", "€8,200", "€10,000", "landing page /pricing", "Mobile: 4.2% → 3.1%"} {
		if !strings.Contains(in.Title+" "+in.Body, want) {
			t.Errorf("insight missing %q:\n%s\n%s", want, in.Title, in.Body)
		}
	}
	if in.Severity != Warning {
		t.Errorf("severity = %s", in.Severity)
	}
}

func TestRevenueChangeIgnoresSmallMoves(t *testing.T) {
	w := week()
	w.Cur, w.Prev = Totals{Revenue: 95_000}, Totals{Revenue: 100_000}
	if RevenueChange(w) != nil {
		t.Fatal("5% change is below the reporting threshold")
	}
}

func TestHighValueSource(t *testing.T) {
	w := week()
	w.Cur = Totals{Visitors: 30000, Revenue: 3_000_000, NewCustomers: 600}
	w.Segments["source"] = [2][]Segment{{
		{Value: "Reddit", Visitors: 3210, Customers: 94, Revenue: 618_000},
		{Value: "Google", Visitors: 20000, Customers: 380, Revenue: 1_900_000},
	}, nil}
	out := HighValueSources(w)
	if len(out) != 1 || out[0].Key != "Reddit" {
		t.Fatalf("got %+v", out)
	}
	for _, want := range []string{"3,210 visitors", "94 customers", "€6,180 revenue", "1.9×"} {
		if !strings.Contains(out[0].Body, want) {
			t.Errorf("missing %q in %s", want, out[0].Body)
		}
	}
}

func TestSmallSegmentsProduceNoClaims(t *testing.T) {
	w := week()
	w.Cur = Totals{Visitors: 1000, Revenue: 100_000, NewCustomers: 20}
	w.Segments["device"] = [2][]Segment{
		{{Value: "tablet", Visitors: 50, Customers: 0}},
		{{Value: "tablet", Visitors: 50, Customers: 5}},
	}
	w.Segments["source"] = [2][]Segment{{{Value: "Tiny", Visitors: 40, Customers: 10, Revenue: 90_000}}, nil}
	if len(ConversionShifts(w)) != 0 || len(HighValueSources(w)) != 0 {
		t.Fatal("segments under the sample minimum must not produce insights")
	}
}

func TestAnomaly(t *testing.T) {
	start := time.Date(2026, 8, 28, 0, 0, 0, 0, time.UTC)
	var days []DayPoint
	for i := range 29 {
		days = append(days, DayPoint{Day: start.AddDate(0, 0, i), Value: 400 + float64(i%3)*10})
	}
	if Anomaly(days, "visitors", "EUR") != nil {
		t.Fatal("normal day flagged")
	}
	days[len(days)-1].Value = 90
	in := Anomaly(days, "visitors", "EUR")
	if in == nil || in.Severity != Warning || !strings.Contains(in.Title, "drop") {
		t.Fatalf("drop not detected: %+v", in)
	}
}

func TestLeakyPagesAndSlowPages(t *testing.T) {
	w := week()
	pages := []PageConversion{{"/", 5000, 250}, {"/blog/big-post", 3000, 15}, {"/pricing", 2000, 120}}
	out := LeakyPages(w, pages)
	if len(out) != 1 || out[0].Key != "/blog/big-post" {
		t.Fatalf("leaky pages = %+v", out)
	}
	in := SlowPagesConvertLess(w, []RatingConversion{{"good", 6000, 330}, {"needs_improvement", 2500, 90}, {"poor", 1400, 30}})
	if in == nil || !strings.Contains(in.Body, "correlation") {
		t.Fatalf("slow pages = %+v", in)
	}
}

func TestFormatting(t *testing.T) {
	if fmtMoney(618_000, "EUR") != "€6,180" || fmtMoney(-5000, "CHF") != "-50 CHF" || fmtMoney(12345, "JPY") != "¥12,345" {
		t.Fatal("money formatting")
	}
	if fmtPct(0.042) != "4.2%" || fmtPct(0.18) != "18%" {
		t.Fatal("pct formatting")
	}
	if z, _ := robustZ(100, []float64{100, 100, 100, 100}); math.Abs(z) > 0.01 {
		t.Fatal("robust z on flat baseline")
	}
}
