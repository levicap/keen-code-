package collector

import (
	"embed"
	"net/http"
)

// Tracker scripts built from /tracker (pnpm --filter @keen/tracker build).
//
//go:embed static/*.js
var static embed.FS

// ServeScripts serves /js/a.js (cookieless), /js/a.p.js (first-party) and /js/v.js (Core Web Vitals).
func ServeScripts(mux *http.ServeMux) {
	for _, name := range []string{"a.js", "a.p.js", "v.js"} {
		body, err := static.ReadFile("static/" + name)
		if err != nil {
			panic(err)
		}
		mux.HandleFunc("GET /js/"+name, func(w http.ResponseWriter, r *http.Request) {
			h := w.Header()
			h.Set("Content-Type", "text/javascript; charset=utf-8")
			// Short cache so script fixes reach sites quickly.
			h.Set("Cache-Control", "public, max-age=3600")
			h.Set("Cross-Origin-Resource-Policy", "cross-origin")
			h.Set("X-Content-Type-Options", "nosniff")
			_, _ = w.Write(body)
		})
	}
}
