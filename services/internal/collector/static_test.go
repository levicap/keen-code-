package collector

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestScriptsCacheAndRevalidate(t *testing.T) {
	mux := http.NewServeMux()
	ServeScripts(mux)
	res := httptest.NewRecorder()
	mux.ServeHTTP(res, httptest.NewRequest("GET", "/js/a.js", nil))
	etag := res.Header().Get("ETag")
	if res.Code != 200 || etag == "" || !strings.Contains(res.Header().Get("Cache-Control"), "max-age=86400") || res.Body.Len() == 0 {
		t.Fatalf("first load: %d %q %q", res.Code, etag, res.Header().Get("Cache-Control"))
	}
	req := httptest.NewRequest("GET", "/js/a.js", nil)
	req.Header.Set("If-None-Match", etag)
	res = httptest.NewRecorder()
	mux.ServeHTTP(res, req)
	if res.Code != http.StatusNotModified || res.Body.Len() != 0 {
		t.Fatalf("revalidation: %d, %d bytes", res.Code, res.Body.Len())
	}
}
