package analytics

import "testing"

func TestGeoSnapshotThresholds(t *testing.T) {
	snap := GeoSnapshotFrom([]geoCount{
		{"DE", "DE-BY", 8}, {"DE", "DE-BE", 6}, {"DE", "DE-HH", 2}, // DE-HH folds into country; remainder 2<5 → DE-BE folds too
		{"US", "US-CA", 12}, {"US", "", 7}, // unknown US region: country bubble of 7
		{"LU", "LU-L", 3}, // whole country under k → other
		{"", "", 4},       // unknown location → other
	}, 5).Value()

	want := map[string]uint64{"US/US-CA": 12, "DE/DE-BY": 8, "DE/": 8, "US/": 7}
	if len(snap.Locations) != len(want) {
		t.Fatalf("locations = %+v", snap.Locations)
	}
	for _, l := range snap.Locations {
		if want[l.Country+"/"+l.Region] != l.Visitors {
			t.Errorf("unexpected %+v", l)
		}
		if l.Visitors < 5 {
			t.Errorf("bubble under threshold: %+v", l)
		}
	}
	if snap.OtherVisitors == nil || *snap.OtherVisitors != 7 {
		t.Fatalf("other = %v, want 7", snap.OtherVisitors)
	}
}

func TestGeoSnapshotSmallOtherIsHidden(t *testing.T) {
	snap := GeoSnapshotFrom([]geoCount{{"FR", "", 9}, {"MC", "", 1}}, 5).Value()
	if snap.OtherVisitors != nil {
		t.Fatalf("other under k must be reported as 'a few' (nil), got %d", *snap.OtherVisitors)
	}
	if len(snap.Locations) != 1 || snap.Locations[0].Country != "FR" {
		t.Fatalf("locations = %+v", snap.Locations)
	}
}

func TestGeoSnapshotEmpty(t *testing.T) {
	snap := GeoSnapshotFrom(nil, 5).Value()
	if snap.Locations == nil || len(snap.Locations) != 0 || snap.OtherVisitors == nil || *snap.OtherVisitors != 0 {
		t.Fatalf("empty snapshot = %+v", snap)
	}
}

// With hiding off (k = 1) every place is listed, even a single visitor.
func TestGeoSnapshotShowsSingleVisitorsWhenHidingIsOff(t *testing.T) {
	snap := GeoSnapshotFrom([]geoCount{
		{Country: "FR", Visitors: 1},
		{Country: "DE", Region: "DE-BY", Visitors: 1},
	}, 1).Value()
	if len(snap.Locations) != 2 || snap.OtherVisitors == nil || *snap.OtherVisitors != 0 {
		t.Fatalf("snapshot = %+v", snap)
	}
	got := map[string]bool{}
	for _, l := range snap.Locations {
		got[l.Country+"/"+l.Region] = l.Visitors == 1
	}
	if !got["FR/"] || !got["DE/DE-BY"] {
		t.Fatalf("locations = %+v", snap.Locations)
	}
}
