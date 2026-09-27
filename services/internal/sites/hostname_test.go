package sites

import "testing"

func TestNormalizeHostname(t *testing.T) {
	ok := map[string]string{
		"example.com":                       "example.com",
		"  Example.COM ":                    "example.com",
		"https://www.example.com/pricing?x": "example.com",
		"http://shop.example.co.uk:8080":    "shop.example.co.uk",
		"www.example.com.":                  "example.com",
		"bücher.de":                         "xn--bcher-kva.de",
		"example.com/path#frag":             "example.com",
	}
	for in, want := range ok {
		got, err := NormalizeHostname(in)
		if err != nil || got != want {
			t.Errorf("NormalizeHostname(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	for _, bad := range []string{"", "localhost", "192.168.0.1", "http://[::1]/", "exa mple.com", "-bad.com", "a..com", "ftp://", "under_score.com"} {
		if got, err := NormalizeHostname(bad); err == nil {
			t.Errorf("NormalizeHostname(%q) = %q, want error", bad, got)
		}
	}
}
