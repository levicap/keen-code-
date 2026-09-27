package api

import (
	"net/http"

	"keen/internal/auth"
	"keen/internal/httpx"
	"keen/internal/orgs"
	"keen/internal/tenant"
)

func (a *API) listOrgs(w http.ResponseWriter, r *http.Request, sess *auth.Session) error {
	list, err := a.orgs.ListForUser(r.Context(), sess.User.ID)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"organizations": list})
	return nil
}

func (a *API) createOrg(w http.ResponseWriter, r *http.Request, sess *auth.Session) error {
	var in struct {
		Name string `json:"name"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	name, msg := orgs.ValidateName(in.Name)
	if msg != "" {
		return httpx.Invalid(map[string]string{"name": msg})
	}
	o, err := a.orgs.Create(r.Context(), sess.User.ID, name)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusCreated, o)
	return nil
}

func (a *API) getOrg(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	o, err := a.orgs.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, o)
	return nil
}

func (a *API) renameOrg(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	var in struct {
		Name string `json:"name"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	name, msg := orgs.ValidateName(in.Name)
	if msg != "" {
		return httpx.Invalid(map[string]string{"name": msg})
	}
	o, err := a.orgs.Rename(r.Context(), sc, name)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, o)
	return nil
}

func (a *API) listMembers(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	list, err := a.orgs.Members(r.Context(), sc)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"members": list})
	return nil
}

func (a *API) updateMember(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	userID, err := pathUUID(r, "userID")
	if err != nil {
		return err
	}
	var in struct {
		Role tenant.Role `json:"role"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	if !in.Role.Valid() {
		return httpx.Invalid(map[string]string{"role": "Choose owner, admin or viewer."})
	}
	if err := a.orgs.UpdateRole(r.Context(), sc, userID, in.Role); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}

func (a *API) removeMember(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	userID, err := pathUUID(r, "userID")
	if err != nil {
		return err
	}
	if err := a.orgs.RemoveMember(r.Context(), sc, userID); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}

func (a *API) listInvitations(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	list, err := a.orgs.Invitations(r.Context(), sc)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"invitations": list})
	return nil
}

func (a *API) createInvitation(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	var in struct {
		Email string      `json:"email"`
		Role  tenant.Role `json:"role"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	email, ok := auth.NormalizeEmail(in.Email)
	if !ok {
		return errInvalidEmail
	}
	if in.Role != tenant.Admin && in.Role != tenant.Viewer {
		return httpx.Invalid(map[string]string{"role": "Invite as admin or viewer. Promote to owner after they join."})
	}
	inv, err := a.orgs.Invite(r.Context(), sc, email, in.Role)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusCreated, inv)
	return nil
}

func (a *API) revokeInvitation(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	id, err := pathUUID(r, "invitationID")
	if err != nil {
		return err
	}
	if err := a.orgs.RevokeInvitation(r.Context(), sc, id); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}

func (a *API) previewInvitation(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Token string `json:"token"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	p, err := a.orgs.PreviewInvitation(r.Context(), in.Token)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, p)
	return nil
}

func (a *API) acceptInvitation(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Token    string `json:"token"`
		Name     string `json:"name"`
		Password string `json:"password"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	name, err := cleanName(in.Name)
	if err != nil {
		return err
	}
	orgID, token, newSess, err := a.orgs.AcceptInvitation(r.Context(), sessionFrom(r.Context()), in.Token, name, in.Password)
	if err != nil {
		return err
	}
	resp := map[string]any{"organization_id": orgID}
	if newSess != nil {
		a.cookies.set(w, token)
		resp["session"] = sessionResponse{User: newSess.User, CSRFToken: newSess.CSRFToken}
	}
	httpx.JSON(w, http.StatusOK, resp)
	return nil
}
