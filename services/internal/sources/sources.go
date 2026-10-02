// Package sources classifies how a session arrived: source, medium and campaign.
//
// Precedence: utm_source / ref parameters, then the referring domain, then Direct.
// Only the referrer's hostname is ever seen by the collector (the tracker
// strips paths and queries) and only the classified values are stored.
package sources

import (
	"strings"
	"unicode"
)

type Result struct {
	Source   string
	Medium   string
	Campaign string
	Referrer string // referring hostname without "www.", or ""
}

const (
	Direct     = "Direct"
	MediumNone = "(none)"
)

type known struct {
	name   string
	medium string
}

// Referrer hostname → source. Keys match the hostname or any parent domain;
// entries ending in "." match any TLD (google.de, google.co.uk, ...).
var knownReferrers = map[string]known{
	"google.":               {"Google", "organic"},
	"bing.com":              {"Bing", "organic"},
	"duckduckgo.com":        {"DuckDuckGo", "organic"},
	"search.yahoo.com":      {"Yahoo", "organic"},
	"yahoo.":                {"Yahoo", "organic"},
	"ecosia.org":            {"Ecosia", "organic"},
	"search.brave.com":      {"Brave Search", "organic"},
	"yandex.":               {"Yandex", "organic"},
	"baidu.com":             {"Baidu", "organic"},
	"qwant.com":             {"Qwant", "organic"},
	"startpage.com":         {"Startpage", "organic"},
	"kagi.com":              {"Kagi", "organic"},
	"chatgpt.com":           {"ChatGPT", "ai"},
	"chat.openai.com":       {"ChatGPT", "ai"},
	"perplexity.ai":         {"Perplexity", "ai"},
	"claude.ai":             {"Claude", "ai"},
	"gemini.google.com":     {"Gemini", "ai"},
	"copilot.microsoft.com": {"Copilot", "ai"},
	"t.co":                  {"X (Twitter)", "social"},
	"twitter.com":           {"X (Twitter)", "social"},
	"x.com":                 {"X (Twitter)", "social"},
	"facebook.com":          {"Facebook", "social"},
	"fb.com":                {"Facebook", "social"},
	"l.facebook.com":        {"Facebook", "social"},
	"instagram.com":         {"Instagram", "social"},
	"threads.net":           {"Threads", "social"},
	"threads.com":           {"Threads", "social"},
	"linkedin.com":          {"LinkedIn", "social"},
	"lnkd.in":               {"LinkedIn", "social"},
	"reddit.com":            {"Reddit", "social"},
	"news.ycombinator.com":  {"Hacker News", "social"},
	"producthunt.com":       {"Product Hunt", "referral"},
	"youtube.com":           {"YouTube", "social"},
	"youtu.be":              {"YouTube", "social"},
	"tiktok.com":            {"TikTok", "social"},
	"pinterest.com":         {"Pinterest", "social"},
	"bsky.app":              {"Bluesky", "social"},
	"mastodon.social":       {"Mastodon", "social"},
	"github.com":            {"GitHub", "referral"},
	"indiehackers.com":      {"Indie Hackers", "referral"},
	"dev.to":                {"DEV", "referral"},
	"medium.com":            {"Medium", "referral"},
	"substack.com":          {"Substack", "referral"},
	"mail.google.com":       {"Gmail", "email"},
	"outlook.live.com":      {"Outlook", "email"},
}

// Canonical names for common utm_source/ref spellings.
var sourceAliases = map[string]string{
	"google": "Google", "bing": "Bing", "duckduckgo": "DuckDuckGo",
	"facebook": "Facebook", "fb": "Facebook", "instagram": "Instagram", "ig": "Instagram",
	"twitter": "X (Twitter)", "x": "X (Twitter)", "linkedin": "LinkedIn", "reddit": "Reddit",
	"hackernews": "Hacker News", "hn": "Hacker News", "producthunt": "Product Hunt", "product_hunt": "Product Hunt",
	"youtube": "YouTube", "tiktok": "TikTok", "newsletter": "Newsletter", "chatgpt": "ChatGPT", "chatgpt.com": "ChatGPT",
	"perplexity": "Perplexity", "github": "GitHub", "bluesky": "Bluesky", "threads": "Threads",
}

// Input is what the tracker reported for the first event of a session.
type Input struct {
	ReferrerHost string // hostname only
	UTMSource    string
	UTMMedium    string
	UTMCampaign  string
	Ref          string // ?ref= parameter
	PaidClick    bool   // gclid/fbclid/msclkid was present (value never sent)
}

// Classify determines the session's source. ownHosts are the site's domains;
// a referrer from one of them is internal and does not count as a source.
func Classify(in Input, isOwnHost func(string) bool) Result {
	var r Result
	host := normalizeHost(in.ReferrerHost)
	if host != "" && !isOwnHost(host) {
		r.Referrer = host
	}
	r.Campaign = clean(in.UTMCampaign, 100)

	switch {
	case clean(in.UTMSource, 100) != "":
		r.Source = canonicalSource(in.UTMSource)
	case clean(in.Ref, 100) != "":
		r.Source = canonicalSource(in.Ref)
	case r.Referrer != "":
		if k, ok := lookup(r.Referrer); ok {
			r.Source, r.Medium = k.name, k.medium
		} else {
			r.Source, r.Medium = r.Referrer, "referral"
		}
	default:
		r.Source = Direct
	}

	if m := strings.ToLower(clean(in.UTMMedium, 50)); m != "" {
		r.Medium = m
	} else if in.PaidClick {
		r.Medium = "cpc"
	} else if r.Medium == "" {
		if r.Source == Direct {
			r.Medium = MediumNone
		} else if m, ok := mediumByName[r.Source]; ok {
			r.Medium = m
		} else {
			r.Medium = "referral"
		}
	}
	return r
}

func lookup(host string) (known, bool) {
	for h := host; h != ""; {
		if k, ok := knownReferrers[h]; ok {
			return k, true
		}
		// "google." style keys match the name followed by a public suffix
		// (google.de, google.co.uk), not arbitrary domains (google.evil.com).
		if i := strings.IndexByte(h, '.'); i > 0 && looksLikeSuffix(h[i+1:]) {
			if k, ok := knownReferrers[h[:i+1]]; ok {
				return k, true
			}
		}
		i := strings.IndexByte(h, '.')
		if i < 0 {
			break
		}
		h = h[i+1:]
	}
	return known{}, false
}

// looksLikeSuffix approximates a country/generic public suffix: one or two
// labels of at most three letters ("de", "com", "co.uk", "com.br").
func looksLikeSuffix(s string) bool {
	labels := strings.Split(s, ".")
	if len(labels) > 2 {
		return false
	}
	for _, l := range labels {
		if len(l) < 2 || len(l) > 3 {
			return false
		}
	}
	return true
}

// mediumByName maps a canonical source name to its usual medium.
var mediumByName = func() map[string]string {
	m := map[string]string{}
	for _, k := range knownReferrers {
		m[k.name] = k.medium
	}
	m["Newsletter"] = "email"
	return m
}()

func canonicalSource(s string) string {
	s = clean(s, 100)
	if a, ok := sourceAliases[strings.ToLower(s)]; ok {
		return a
	}
	if k, ok := lookup(normalizeHost(s)); ok && strings.Contains(s, ".") {
		return k.name
	}
	return s
}

func normalizeHost(h string) string {
	h = strings.ToLower(strings.TrimSpace(h))
	h = strings.TrimSuffix(h, ".")
	h = strings.TrimPrefix(h, "www.")
	if len(h) > 253 || strings.ContainsAny(h, "/?#@: ") {
		return ""
	}
	return h
}

// clean trims, removes control characters and truncates to max runes.
func clean(s string, max int) string {
	s = strings.TrimSpace(s)
	out := make([]rune, 0, len(s))
	for _, r := range s {
		if unicode.IsControl(r) {
			continue
		}
		out = append(out, r)
		if len(out) == max {
			break
		}
	}
	return string(out)
}
