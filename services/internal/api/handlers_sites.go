package api

import (
	"net/http"

	"keen/internal/auth"
	"keen/internal/httpx"
	"keen/internal/sites"
	"keen/internal/tenant"
)

func (a *API) listSites(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	list, err := a.sites.List(r.Context(), sc)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"sites": list})
	return nil
}

func (a *API) createSite(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	var in sites.CreateInput
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	if err := a.billing.CheckSiteLimit(r.Context(), sc.OrgID); err != nil {
		return err
	}
	st, err := a.sites.Create(r.Context(), sc, in)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusCreated, st)
	return nil
}

func (a *API) getSite(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	st, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, st)
	return nil
}

func (a *API) updateSite(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	var in sites.UpdateInput
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	st, err := a.sites.Update(r.Context(), sc, in)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, st)
	return nil
}

func (a *API) addDomain(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	var in struct {
		Domain string `json:"domain"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	st, err := a.sites.AddDomain(r.Context(), sc, in.Domain)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, st)
	return nil
}

func (a *API) removeDomain(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	st, err := a.sites.RemoveDomain(r.Context(), sc, r.PathValue("hostname"))
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, st)
	return nil
}
