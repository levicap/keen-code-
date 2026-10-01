package api

import (
	"net/http"

	"keen/internal/auth"
	"keen/internal/httpx"
	"keen/internal/tenant"
)

// siteMilestones: Milestone Quest progress for a site. It also stores badges
// earned since the last look.
func (a *API) siteMilestones(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	res, err := a.quests.Get(r.Context(), sc, site.Currency)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, res)
	return nil
}
