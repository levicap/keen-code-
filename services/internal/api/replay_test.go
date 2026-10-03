package api

import (
	"net/http"
	"testing"
)

func TestFrameable(t *testing.T) {
	const app = "https://www.getkeen.cc"
	cases := []struct {
		name string
		h    http.Header
		want bool
	}{
		{"no headers", http.Header{}, true},
		{"x-frame-options deny", http.Header{"X-Frame-Options": {"DENY"}}, false},
		{"x-frame-options sameorigin", http.Header{"X-Frame-Options": {"SAMEORIGIN"}}, false},
		{"frame-ancestors none", http.Header{"Content-Security-Policy": {"default-src 'self'; frame-ancestors 'none'"}}, false},
		{"frame-ancestors self", http.Header{"Content-Security-Policy": {"frame-ancestors 'self'"}}, false},
		{"frame-ancestors star", http.Header{"Content-Security-Policy": {"frame-ancestors *"}}, true},
		{"frame-ancestors app", http.Header{"Content-Security-Policy": {"frame-ancestors 'self' https://www.getkeen.cc"}}, true},
		{"frame-ancestors wildcard", http.Header{"Content-Security-Policy": {"frame-ancestors https://*.getkeen.cc"}}, true},
		{"csp without frame-ancestors", http.Header{"Content-Security-Policy": {"default-src 'self'"}}, true},
		{"self on the dashboard's origin", http.Header{"X-Frame-Options": {"SAMEORIGIN"}, "Content-Security-Policy": {"frame-ancestors 'self'"}}, true},
	}
	for _, c := range cases {
		page := "https://example.com"
		if c.name == "self on the dashboard's origin" {
			page = app
		}
		if got := frameable(c.h, page, app); got != c.want {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
	}
}

func TestPublicOnly(t *testing.T) {
	for addr, ok := range map[string]bool{
		"93.184.215.14:443": true, "127.0.0.1:443": false, "10.0.0.5:443": false, "192.168.1.1:443": false,
		"169.254.169.254:80": false, "[::1]:443": false, "0.0.0.0:443": false, "[fd00::1]:443": false,
	} {
		if err := publicOnly("tcp", addr, nil); (err == nil) != ok {
			t.Errorf("%s: err=%v, want allowed=%v", addr, err, ok)
		}
	}
}
