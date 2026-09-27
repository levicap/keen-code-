package sources

import "testing"

func notOwn(string) bool { return false }

func TestClassify(t *testing.T) {
	cases := []struct {
		name string
		in   Input
		want Result
	}{
		{"direct", Input{}, Result{Source: "Direct", Medium: "(none)"}},
		{"google tld", Input{ReferrerHost: "www.google.co.uk"}, Result{Source: "Google", Medium: "organic", Referrer: "google.co.uk"}},
		{"google de", Input{ReferrerHost: "google.de"}, Result{Source: "Google", Medium: "organic", Referrer: "google.de"}},
		{"subdomain", Input{ReferrerHost: "old.reddit.com"}, Result{Source: "Reddit", Medium: "social", Referrer: "old.reddit.com"}},
		{"ai", Input{ReferrerHost: "chatgpt.com"}, Result{Source: "ChatGPT", Medium: "ai", Referrer: "chatgpt.com"}},
		{"unknown referrer", Input{ReferrerHost: "blog.example.org"}, Result{Source: "blog.example.org", Medium: "referral", Referrer: "blog.example.org"}},
		{"utm wins", Input{ReferrerHost: "google.com", UTMSource: "newsletter", UTMMedium: "Email", UTMCampaign: "spring"},
			Result{Source: "Newsletter", Medium: "email", Campaign: "spring", Referrer: "google.com"}},
		{"utm alias", Input{UTMSource: "fb"}, Result{Source: "Facebook", Medium: "social"}},
		{"ref param", Input{Ref: "producthunt"}, Result{Source: "Product Hunt", Medium: "referral"}},
		{"paid click", Input{ReferrerHost: "google.com", PaidClick: true}, Result{Source: "Google", Medium: "cpc", Referrer: "google.com"}},
		{"unknown utm", Input{UTMSource: "partner-x"}, Result{Source: "partner-x", Medium: "referral"}},
		{"garbage host", Input{ReferrerHost: "evil.com/path?x=1"}, Result{Source: "Direct", Medium: "(none)"}},
		{"not a google", Input{ReferrerHost: "google.evil.com"}, Result{Source: "google.evil.com", Medium: "referral", Referrer: "google.evil.com"}},
	}
	for _, c := range cases {
		if got := Classify(c.in, notOwn); got != c.want {
			t.Errorf("%s: got %+v, want %+v", c.name, got, c.want)
		}
	}
}

func TestInternalReferrerIsDirect(t *testing.T) {
	own := func(h string) bool { return h == "shop.example.com" }
	got := Classify(Input{ReferrerHost: "www.shop.example.com"}, own)
	if got.Source != Direct || got.Referrer != "" {
		t.Fatalf("internal navigation must not be a referral: %+v", got)
	}
}

func TestCleanTruncatesAndStripsControls(t *testing.T) {
	if got := clean("  a\x00b\nc  ", 100); got != "abc" {
		t.Fatalf("got %q", got)
	}
	if got := clean("ééééé", 3); got != "ééé" {
		t.Fatalf("got %q", got)
	}
}
