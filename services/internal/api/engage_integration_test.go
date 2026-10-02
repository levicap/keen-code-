//go:build integration

package api_test

import (
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestLiveBadge(t *testing.T) {
	e := newEnv(t)
	u := e.signup("badge@example.com")
	site := u.createSite("badge.example")
	siteID, publicID := site["id"].(string), site["public_id"].(string)

	get := func(id string) (int, string, http.Header) {
		t.Helper()
		res, err := http.Get(e.srv.URL + "/api/v1/badge/" + id + ".svg?theme=dark")
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		return res.StatusCode, string(b), res.Header
	}

	// Off by default: a placeholder badge, no count.
	if code, body, _ := get(publicID); code != http.StatusNotFound || !strings.Contains(body, "– online now") {
		t.Fatalf("badge before opt-in: %d %s", code, body)
	}

	in := e.collector(fixedGeo{})
	for i := range 3 {
		in.send("https://badge.example", fmt.Sprintf("203.0.113.%d", 120+i), `{"s":"`+publicID+`","p":"/"}`)
	}
	in.flush()
	u.must(http.StatusOK, "PATCH", "/api/v1/sites/"+siteID, map[string]any{"badge_enabled": true})

	code, body, h := get(publicID)
	if code != http.StatusOK || !strings.Contains(body, "3 online now") || h.Get("Content-Type") != "image/svg+xml; charset=utf-8" {
		t.Fatalf("badge: %d %q %v", code, body, h)
	}
	if !strings.Contains(h.Get("Cache-Control"), "max-age=30") {
		t.Fatalf("cache header: %q", h.Get("Cache-Control"))
	}
	if code, _, _ := get("nope-not-a-site"); code != http.StatusNotFound {
		t.Fatalf("unknown site: %d", code)
	}
}
