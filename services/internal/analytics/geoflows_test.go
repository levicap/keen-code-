package analytics

import "testing"

func TestGeoFlowsThresholds(t *testing.T) {
	places := []pairCount{
		{A: "FR", B: "FR-IDF", Visitors: 40, Conversions: 6},
		{A: "FR", B: "FR-BRE", Visitors: 3, Conversions: 1}, // small region -> folds into France
		{A: "FR", B: "", Visitors: 4},                       // unknown region -> same remainder (7)
		{A: "LU", B: "", Visitors: 2},                       // small country -> hidden
		{A: "DE", B: "DE-BY", Visitors: 12, Conversions: 2}, // conversions under k -> hidden
	}
	srcs := []pairCount{{A: "Google", B: "FR", Visitors: 30, Conversions: 5}, {A: "Reddit", B: "LU", Visitors: 2}}
	pays := []payRow{{From: "FR", To: "FR", Customers: 6, Payments: 7, Revenue: 700}, {From: "FR", To: "DE", Customers: 1, Payments: 1, Revenue: 100}}

	r := buildGeoFlows(61, 9, places, srcs, pays, 5, 0, false)
	if r.Threshold != 5 || r.Suppressed || *r.Visitors != 61 {
		t.Fatalf("totals = %+v", r)
	}
	got := map[string]GeoPlace{}
	for _, p := range r.Places {
		got[p.Country+"/"+p.Region] = p
	}
	if len(got) != 3 || got["FR/FR-IDF"].Visitors != 40 || got["FR/"].Visitors != 7 || got["DE/DE-BY"].Visitors != 12 {
		t.Fatalf("places = %+v", r.Places)
	}
	if _, ok := got["LU/"]; ok || r.Hidden.Places != 1 {
		t.Fatalf("Luxembourg (2 visitors) must be hidden: %+v", r.Places)
	}
	if c := got["DE/DE-BY"]; c.Conversions != nil || c.Rate != nil {
		t.Fatalf("2 conversions must not be shown: %+v", c)
	}
	if c := got["FR/FR-IDF"]; c.Conversions == nil || *c.Conversions != 6 {
		t.Fatalf("conversions = %+v", c)
	}
	if len(r.Sources) != 1 || r.Hidden.Sources != 1 {
		t.Fatalf("sources = %+v", r.Sources)
	}
	if len(r.Payments) != 1 || r.Payments[0].To != "FR" || r.Hidden.Payments != 1 {
		t.Fatalf("the single-customer FR->DE route must be hidden: %+v", r.Payments)
	}

	// A user minimum above k raises every row's bar.
	r = buildGeoFlows(61, 9, places, srcs, pays, 5, 20, false)
	if r.Threshold != 20 || len(r.Places) != 1 || len(r.Sources) != 1 || len(r.Payments) != 0 {
		t.Fatalf("min 20: %+v", r)
	}
	// A filter that narrows to fewer than k visitors suppresses everything.
	if r := buildGeoFlows(3, 0, places, srcs, pays, 5, 0, true); !r.Suppressed || r.Visitors != nil || len(r.Places) != 0 {
		t.Fatalf("filtered small slice: %+v", r)
	}
}
