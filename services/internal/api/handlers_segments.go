package api

import (
	"net/http"

	"keen/internal/auth"
	"keen/internal/httpx"
	"keen/internal/segments"
	"keen/internal/tenant"
)

// listSegments: GET /api/v1/sites/{siteID}/segments
func (a *API) listSegments(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	list, err := a.segments.List(r.Context(), sc)
	if err != nil {
		return err
	}
	if list == nil {
		list = []segments.Segment{}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"segments": list})
	return nil
}

// createSegment: POST /api/v1/sites/{siteID}/segments {name, filters}
func (a *API) createSegment(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	var in segments.Segment
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	seg, err := a.segments.Create(r.Context(), sc, in)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusCreated, seg)
	return nil
}

// updateSegment: PUT /api/v1/sites/{siteID}/segments/{segmentID} {name, filters}
func (a *API) updateSegment(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	id, err := pathUUID(r, "segmentID")
	if err != nil {
		return err
	}
	var in segments.Segment
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	in.ID = id
	seg, err := a.segments.Update(r.Context(), sc, in)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, seg)
	return nil
}

// deleteSegment: DELETE /api/v1/sites/{siteID}/segments/{segmentID}
func (a *API) deleteSegment(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	id, err := pathUUID(r, "segmentID")
	if err != nil {
		return err
	}
	if err := a.segments.Delete(r.Context(), sc, id); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}
