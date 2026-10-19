package botfilter

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestCrawlerClassification(t *testing.T) {
	for _, tc := range []struct{ agent, name, category string }{
		{"Mozilla/5.0 GPTBot/1.2", "GPTBot", "ai_training"},
		{"OAI-SearchBot/1.0", "OAI-SearchBot", "ai_search"},
		{"ChatGPT-User/1.0", "ChatGPT-User", "ai_assistant"},
		{"ClaudeBot/1.0", "ClaudeBot", "ai_training"},
		{"Claude-SearchBot/1.0", "Claude-SearchBot", "ai_search"},
		{"Claude-User/1.0", "Claude-User", "ai_assistant"},
		{"PerplexityBot/1.0", "PerplexityBot", "ai_search"},
		{"Perplexity-User/1.0", "Perplexity-User", "ai_assistant"},
		{"Googlebot/2.1", "Googlebot", "search"},
		{"bingbot/2.0", "Bingbot", "search"},
		{"AhrefsBot", "AhrefsBot", "seo"},
		{"curl/8.1 private user data", "Other automation", "automation"},
		{"", "Unknown automation", "automation"},
	} {
		got, detected := Classify(tc.agent)
		if !detected || got.Name != tc.name || got.Category != tc.category {
			t.Errorf("%q: %+v, detected=%v", tc.agent, got, detected)
		}
	}
	if _, detected := Classify("Mozilla/5.0 Chrome/140.0 Safari/537.36"); detected {
		t.Fatal("human browser classified as crawler")
	}
}

func TestCrawlerVerification(t *testing.T) {
	body := `{"prefixes":[{"ipv4Prefix":"192.0.2.0/24"},{"ipv6Prefix":"2001:db8::/32"}]}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(body)) }))
	defer srv.Close()
	v := NewVerifier()
	if err := v.refresh(context.Background(), "GPTBot", srv.URL); err != nil {
		t.Fatal(err)
	}
	for _, ip := range []string{"192.0.2.5", "::ffff:192.0.2.5", "2001:db8::5"} {
		if !v.Verified("GPTBot", ip) {
			t.Errorf("official prefix not verified: %s", ip)
		}
	}
	for _, ip := range []string{"198.51.100.1", "2001:db9::5", "", "invalid", "192.0.2.5:80"} {
		if v.Verified("GPTBot", ip) {
			t.Errorf("invalid/unrelated IP verified: %s", ip)
		}
	}
	if v.Verified("ClaudeBot", "192.0.2.5") {
		t.Fatal("one provider's ranges verified another crawler")
	}
	for _, invalid := range []string{`broken`, `{"prefixes":[]}`, `{"prefixes":[{"ipv4Prefix":"0.0.0.0/0"}]}`, `{"prefixes":[{"ipv4Prefix":"not-a-prefix"}]}`} {
		body = invalid
		if err := v.refresh(context.Background(), "GPTBot", srv.URL); err == nil {
			t.Errorf("accepted invalid feed: %s", body)
		}
		if !v.Verified("GPTBot", "192.0.2.5") {
			t.Fatal("failed refresh erased previously valid ranges")
		}
	}
	list := v.lists["GPTBot"]
	list.Fetched = time.Now().Add(-25 * time.Hour)
	v.lists["GPTBot"] = list
	if v.Verified("GPTBot", "192.0.2.5") {
		t.Fatal("stale prefix feed granted verification")
	}
}
