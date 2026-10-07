package geo

import (
	"os"
	"testing"
)

func TestRegionByName(t *testing.T) {
	cases := map[[2]string]string{
		{"DE", "Saxony"}:           "DE-SN",
		{"DE", "Bavaria"}:          "DE-BY",
		{"ES", "Andalucía"}:        "", // province-level in Natural Earth; falls back to country
		{"CH", "Zürich"}:           "CH-ZH",
		{"US", "Texas"}:            "US-TX",
		{"US", "California"}:       "US-CA",
		{"US", "Nowhere Province"}: "",
		{"FR", "Bavaria"}:          "",
	}
	for in, want := range cases {
		if got := RegionByName(in[0], in[1]); got != want {
			t.Errorf("RegionByName(%q, %q) = %q, want %q", in[0], in[1], got, want)
		}
	}
}

func TestLocateWithDatabase(t *testing.T) {
	path := "../../../deploy/data/dbip-city-lite.mmdb"
	if _, err := os.Stat(path); err != nil {
		t.Skip("GeoIP database not present")
	}
	l, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	if got := l.Locate("5.9.0.1"); got.Country != "DE" || got.Region == "" {
		t.Errorf("5.9.0.1 = %+v, want a German region", got)
	}
	for _, ip := range []string{"192.168.1.1", "127.0.0.1", "not-an-ip", "::1"} {
		if got := l.Locate(ip); got != (Location{}) {
			t.Errorf("Locate(%q) = %+v, want empty", ip, got)
		}
	}
}

func TestCanonical(t *testing.T) {
	if got := Canonical(Location{Country: "IL", Region: "IL-TA"}); got != (Location{Country: "PS"}) {
		t.Fatalf("IL = %+v", got)
	}
	if got := Canonical(Location{Country: "FR", Region: "FR-IDF"}); got != (Location{Country: "FR", Region: "FR-IDF"}) {
		t.Fatalf("FR = %+v", got)
	}
}
