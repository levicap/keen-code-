package botfilter

import "strings"

// Crawler is a fixed classification, never the original user-agent string.
type Crawler struct {
	Name     string
	Category string
}

var crawlers = []struct{ token, name, category string }{
	{"oai-searchbot", "OAI-SearchBot", "ai_search"},
	{"chatgpt-user", "ChatGPT-User", "ai_assistant"},
	{"gptbot", "GPTBot", "ai_training"},
	{"claude-searchbot", "Claude-SearchBot", "ai_search"},
	{"claude-user", "Claude-User", "ai_assistant"},
	{"claudebot", "ClaudeBot", "ai_training"},
	{"perplexity-user", "Perplexity-User", "ai_assistant"},
	{"perplexitybot", "PerplexityBot", "ai_search"},
	{"googlebot", "Googlebot", "search"},
	{"bingbot", "Bingbot", "search"},
	{"applebot", "Applebot", "search"},
	{"yandexbot", "YandexBot", "search"},
	{"duckduckbot", "DuckDuckBot", "search"},
	{"facebookexternalhit", "Facebook preview", "social"},
	{"twitterbot", "X preview", "social"},
	{"slackbot", "Slack preview", "social"},
	{"discordbot", "Discord preview", "social"},
	{"ahrefsbot", "AhrefsBot", "seo"},
	{"semrushbot", "SemrushBot", "seo"},
	{"uptimerobot", "UptimeRobot", "monitoring"},
	{"pingdom", "Pingdom", "monitoring"},
	{"lighthouse", "Lighthouse", "automation"},
}

var automationMarkers = []string{
	"bot", "crawl", "spider", "slurp", "headless", "uptime", "monitor", "preview", "embedly",
	"python-requests", "curl/", "wget/", "go-http-client", "httpclient", "axios/", "node-fetch",
	"phantomjs", "selenium", "scrapy", "feedfetcher", "java/",
}

// Classify identifies claimed crawler identities. A match is not verification.
// Google-Extended is deliberately absent: it is a robots.txt control, not a UA.
func Classify(agent string) (Crawler, bool) {
	lower := strings.ToLower(agent)
	for _, c := range crawlers {
		if strings.Contains(lower, c.token) {
			return Crawler{c.name, c.category}, true
		}
	}
	for _, marker := range automationMarkers {
		if strings.Contains(lower, marker) {
			return Crawler{"Other automation", "automation"}, true
		}
	}
	return Crawler{"Unknown automation", "automation"}, lower == ""
}
