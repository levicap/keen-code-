package collector

import (
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"net/http"
)

// Tracker scripts built from /tracker (pnpm --filter @keen/tracker build).
//
//go:embed static/*.js
var static embed.FS

// ServeScripts serves /js/a.js (cookieless), /js/a.p.js (first-party), /js/v.js
// (Core Web Vitals) and /js/h.js (heatmaps).
func ServeScripts(mux *http.ServeMux) {
	for _, name := range []string{"a.js", "a.p.js", "v.js", "h.js"} {
		body, err := static.ReadFile("static/" + name)
		if err != nil {
			panic(err)
		}
		sum := sha256.Sum256(body)
		etag := `"` + hex.EncodeToString(sum[:8]) + `"`
		mux.HandleFunc("GET /js/"+name, func(w http.ResponseWriter, r *http.Request) {
			h := w.Header()
			h.Set("Content-Type", "text/javascript; charset=utf-8")
			// The URL isn't versioned, so the cache is a day, not a year: a
			// fixed script reaches every site within a day. Browsers may keep
			// using a stale copy for a week while they refresh it in the
			// background, and the ETag makes that refresh a tiny 304.
			h.Set("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800")
			h.Set("ETag", etag)
			h.Set("Cross-Origin-Resource-Policy", "cross-origin")
			h.Set("X-Content-Type-Options", "nosniff")
			if r.Header.Get("If-None-Match") == etag {
				w.WriteHeader(http.StatusNotModified)
				return
			}
			_, _ = w.Write(body)
		})
	}
}
