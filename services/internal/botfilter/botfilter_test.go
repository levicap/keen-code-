package botfilter

import (
	"os"
	"testing"
)

func TestIsSpamReferrer(t *testing.T) {
	for host, want := range map[string]bool{
		"semalt.com":               true,
		"www.semalt.com":           true,
		"Buttons-For-Website.com.": true,
		"a.b.darodar.com":          true,
		"google.com":               false,
		"notsemalt.com":            false,
		"semalt.com.evil.org":      false,
		"":                         false,
		"com":                      false,
	} {
		if got := IsSpamReferrer(host); got != want {
			t.Errorf("%q: got %v", host, got)
		}
	}
}

func TestHostingASNs(t *testing.T) {
	if !IsHostingASN(16509) || !IsHostingASN(14061) || !IsHostingASN(24940) {
		t.Error("AWS, DigitalOcean and Hetzner must be hosting networks")
	}
	// Real people browse through these: never filtered.
	for _, asn := range []uint{13335 /* Cloudflare WARP / Private Relay */, 3215 /* Orange */, 7922 /* Comcast */, 9009 /* M247, VPNs */} {
		if IsHostingASN(asn) {
			t.Errorf("AS%d must not be treated as a data center", asn)
		}
	}
}

func TestNoDatabaseNeverMatches(t *testing.T) {
	dc, err := OpenDataCenters("")
	if err != nil || dc.IsDataCenter("3.5.140.2") {
		t.Fatal("without a database nothing is filtered")
	}
}

// With KEEN_TEST_ASN=<path to an ASN .mmdb>, checks real addresses.
func TestRealASNDatabase(t *testing.T) {
	path := os.Getenv("KEEN_TEST_ASN")
	if path == "" {
		t.Skip("set KEEN_TEST_ASN to check a real ASN database")
	}
	dc, err := OpenDataCenters(path)
	if err != nil {
		t.Fatal(err)
	}
	defer dc.Close()
	for ip, want := range map[string]bool{
		"3.5.140.2":    true,  // AWS
		"104.131.0.69": true,  // DigitalOcean
		"5.9.0.1":      true,  // Hetzner
		"73.162.0.1":   false, // Comcast (home internet)
		"90.84.0.1":    false, // Orange (home internet)
		"1.1.1.1":      false, // Cloudflare
		"192.168.1.10": false, // private
	} {
		if got := dc.IsDataCenter(ip); got != want {
			t.Errorf("%s: got %v, want %v", ip, got, want)
		}
	}
}
