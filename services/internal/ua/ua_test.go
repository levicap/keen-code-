package ua

import "testing"

func TestParse(t *testing.T) {
	cases := []struct {
		ua    string
		width int
		want  Info
	}{
		{"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", 1440,
			Info{Device: "desktop", Browser: "Chrome", OS: "Windows"}},
		{"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0", 1440,
			Info{Device: "desktop", Browser: "Edge", OS: "Windows"}},
		{"Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1", 390,
			Info{Device: "mobile", Browser: "Safari", OS: "iOS"}},
		{"Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36", 412,
			Info{Device: "mobile", Browser: "Chrome", OS: "Android"}},
		{"Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", 1200,
			Info{Device: "tablet", Browser: "Chrome", OS: "Android"}},
		{"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15", 820,
			Info{Device: "tablet", Browser: "Safari", OS: "macOS"}},
		{"Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0", 1920,
			Info{Device: "desktop", Browser: "Firefox", OS: "Linux"}},
		{"Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", 0,
			Info{Device: "desktop", Browser: "Other", OS: "Other", Bot: true}},
		{"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/140.0.0.0 Safari/537.36", 800,
			Info{Device: "desktop", Browser: "Chrome", OS: "Linux", Bot: true}},
		{"curl/8.5.0", 0, Info{Device: "desktop", Browser: "Other", OS: "Other", Bot: true}},
	}
	for _, c := range cases {
		if got := Parse(c.ua, c.width); got != c.want {
			t.Errorf("Parse(%q) = %+v, want %+v", c.ua, got, c.want)
		}
	}
	if !Parse("", 0).Bot {
		t.Error("empty user agent must be treated as a bot")
	}
}
