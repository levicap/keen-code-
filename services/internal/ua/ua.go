// Package ua reduces a user agent to coarse families: device type, browser
// and operating system, with no versions. The user agent string itself is
// never stored.
package ua

import "strings"

type Info struct {
	Device  string // desktop | mobile | tablet
	Browser string
	OS      string
	Bot     bool
}

const Unknown = "Other"

var botMarkers = []string{
	"bot", "crawl", "spider", "slurp", "headless", "lighthouse", "pingdom", "uptime", "monitor",
	"preview", "facebookexternalhit", "embedly", "python-requests", "curl/", "wget/", "go-http-client",
	"httpclient", "axios/", "node-fetch", "phantomjs", "selenium", "scrapy", "feedfetcher", "java/",
}

// Parse classifies ua. width is the viewport width reported by the tracker
// (0 if unknown); it refines the device type.
func Parse(ua string, width int) Info {
	l := strings.ToLower(ua)
	info := Info{Browser: browser(l), OS: osFamily(l)}
	if l == "" {
		info.Bot = true
		return info
	}
	for _, m := range botMarkers {
		if strings.Contains(l, m) {
			info.Bot = true
			break
		}
	}
	info.Device = device(l, width)
	return info
}

func browser(l string) string {
	switch {
	case strings.Contains(l, "edg/") || strings.Contains(l, "edga/") || strings.Contains(l, "edgios/"):
		return "Edge"
	case strings.Contains(l, "opr/") || strings.Contains(l, "opera"):
		return "Opera"
	case strings.Contains(l, "samsungbrowser/"):
		return "Samsung Internet"
	case strings.Contains(l, "firefox/") || strings.Contains(l, "fxios/"):
		return "Firefox"
	case strings.Contains(l, "chrome/") || strings.Contains(l, "crios/") || strings.Contains(l, "chromium/"):
		return "Chrome"
	case strings.Contains(l, "safari/") && strings.Contains(l, "version/"):
		return "Safari"
	}
	return Unknown
}

func osFamily(l string) string {
	switch {
	case strings.Contains(l, "iphone") || strings.Contains(l, "ipod"):
		return "iOS"
	case strings.Contains(l, "ipad"):
		return "iPadOS"
	case strings.Contains(l, "android"):
		return "Android"
	case strings.Contains(l, "cros"):
		return "ChromeOS"
	case strings.Contains(l, "windows"):
		return "Windows"
	case strings.Contains(l, "mac os x") || strings.Contains(l, "macintosh"):
		return "macOS"
	case strings.Contains(l, "linux"):
		return "Linux"
	}
	return Unknown
}

func device(l string, width int) string {
	switch {
	case strings.Contains(l, "ipad") || strings.Contains(l, "tablet") ||
		(strings.Contains(l, "android") && !strings.Contains(l, "mobile")):
		return "tablet"
	case strings.Contains(l, "mobi") || strings.Contains(l, "iphone"):
		return "mobile"
	}
	// Width buckets catch desktop-mode mobile browsers and iPads that report as macOS.
	switch {
	case width > 0 && width < 600:
		return "mobile"
	case width > 0 && width < 1024 && strings.Contains(l, "macintosh"):
		return "tablet"
	}
	return "desktop"
}
