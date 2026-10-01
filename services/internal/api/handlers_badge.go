package api

import (
	"fmt"
	"html"
	"net/http"
	"strings"
	"time"

	"keen/internal/tenant"
)

// liveBadge serves the live badge: a small SVG a site can embed with an img
// tag, showing how many people are on it right now. Only sites whose owner
// turned the badge on are served; it shows the same site-wide "online" count
// as the dashboard, nothing more.
//
//	GET /api/v1/badge/{publicID}.svg?theme=light|dark
func (a *API) liveBadge(w http.ResponseWriter, r *http.Request) error {
	if !sharedLimiter.Allow(a.clientKey(r)) {
		return writeBadge(w, "light", "–", http.StatusTooManyRequests)
	}
	id := strings.TrimSuffix(r.PathValue("file"), ".svg")
	theme := r.URL.Query().Get("theme")
	site, err := a.sites.ByBadge(r.Context(), id)
	if err != nil {
		return writeBadge(w, theme, "–", http.StatusNotFound)
	}
	n, err := a.analytics.Online(r.Context(), tenant.Scope{OrgID: site.OrgID, SiteID: site.ID, Role: tenant.Viewer}, time.Now())
	if err != nil {
		return writeBadge(w, theme, "–", http.StatusOK)
	}
	return writeBadge(w, theme, fmtCount(n), http.StatusOK)
}

func fmtCount(n uint64) string {
	s := fmt.Sprint(n)
	for i := len(s) - 3; i > 0; i -= 3 {
		s = s[:i] + "," + s[i:]
	}
	return s
}

// writeBadge draws the badge. Widths are estimated from character counts
// (the text uses a common sans-serif stack), which is precise enough for a
// pill with padding.
func writeBadge(w http.ResponseWriter, theme, count string, status int) error {
	bg, fg, muted, border := "#ffffff", "#16171d", "#666a79", "#e5e7ee"
	if theme == "dark" {
		bg, fg, muted, border = "#16171d", "#f2f3f7", "#a1a5b3", "#2c2e38"
	}
	label := count + " online now"
	brand := "Keen Analytics"
	labelW := 6.5 * float64(len(label))
	brandW := 5.9 * float64(len(brand))
	width := 12 + 8 + 8 + labelW + 14 + brandW + 12
	svg := fmt.Sprintf(`<svg xmlns="http://www.w3.org/2000/svg" width="%.0f" height="28" viewBox="0 0 %.0f 28" role="img" aria-label="%s on this site right now">`+
		`<rect x="0.5" y="0.5" width="%.0f" height="27" rx="13.5" fill="%s" stroke="%s"/>`+
		`<circle cx="16" cy="14" r="4" fill="#16a34a"><animate attributeName="opacity" values="1;0.35;1" dur="2s" repeatCount="indefinite"/></circle>`+
		`<g font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif" font-size="12">`+
		`<text x="28" y="18" fill="%s" font-weight="600">%s</text>`+
		`<text x="%.0f" y="18" fill="%s">· %s</text></g></svg>`,
		width, width, html.EscapeString(label), width-1, bg, border, fg, html.EscapeString(label), 28+labelW+6, muted, brand)
	h := w.Header()
	h.Set("Content-Type", "image/svg+xml; charset=utf-8")
	// Short cache: the count follows visitors closely without hammering the API.
	h.Set("Cache-Control", "public, max-age=30")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
	w.WriteHeader(status)
	_, err := w.Write([]byte(svg))
	return err
}
