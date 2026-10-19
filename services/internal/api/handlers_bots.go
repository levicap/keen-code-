package api

import (
	"net/http"
	"strings"
	"time"

	"keen/internal/analytics"
	"keen/internal/auth"
	"keen/internal/httpx"
	"keen/internal/tenant"
)

func (a *API) statsBots(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	q, _, err := parseQuery(r, site, time.Now())
	if err != nil {
		return err
	}
	if len(q.Filters) > 0 {
		return httpx.NewError(http.StatusBadRequest, "bad_filter", "Bot reports support category, verification and page filters, not human visitor filters.")
	}
	category, verification, path := r.URL.Query().Get("category"), r.URL.Query().Get("verification"), r.URL.Query().Get("page")
	if !analytics.ValidBotCategory(category) || (verification != "" && verification != "verified" && verification != "ua_only") || len(path) > 2048 || (path != "" && !strings.HasPrefix(path, "/")) {
		return httpx.NewError(http.StatusBadRequest, "bad_filter", "Invalid bot category, verification or page filter.")
	}
	result, err := a.analytics.BotTraffic(r.Context(), sc, q, category, verification, path)
	if err != nil {
		return err
	}
	return writeSafe(w, result)
}
