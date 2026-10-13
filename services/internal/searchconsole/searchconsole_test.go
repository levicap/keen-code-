package searchconsole

import "testing"

func TestMatchProperty(t *testing.T) {
	props := []string{"https://blog.example.com/", "https://www.shop.test/", "sc-domain:example.com", "sc-domain:other.org"}
	for domain, want := range map[string]string{
		"example.com":      "sc-domain:example.com",
		"www.example.com":  "sc-domain:example.com",
		"blog.example.com": "sc-domain:example.com", // the Domain property covers subdomains
		"shop.test":        "https://www.shop.test/",
		"www.shop.test":    "https://www.shop.test/",
		"unknown.net":      "",
	} {
		if got := MatchProperty(props, domain); got != want {
			t.Errorf("%s: got %q, want %q", domain, got, want)
		}
	}
}
