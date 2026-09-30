package api

import (
	"errors"
	"io"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"keen/internal/auth"
	"keen/internal/db"
	"keen/internal/httpx"
	"keen/internal/jobs"
	"keen/internal/revenue"
	"keen/internal/revenuecat"
	"keen/internal/tenant"
)

// --- RevenueCat connection ---

func (a *API) revenueCatStatus(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	st, err := a.stripe.RevenueCatStatus(r.Context(), sc, sc.Role.AtLeast(tenant.Admin))
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, st)
	return nil
}

func (a *API) revenueCatConnect(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	var in struct {
		Sandbox bool `json:"sandbox"`
		Rotate  bool `json:"rotate"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	st, err := a.stripe.ConnectRevenueCat(r.Context(), sc, in.Sandbox, in.Rotate)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, st)
	return nil
}

func (a *API) revenueCatDisconnect(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	if err := a.stripe.DisconnectRevenueCat(r.Context(), sc); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}

var errBadAuthorization = httpx.NewError(http.StatusUnauthorized, "bad_authorization", "Invalid authorization.")

// revenueCatWebhook checks the Authorization header, records the event once,
// and queues a minimized copy (no personal data, no raw RevenueCat IDs).
func (a *API) revenueCatWebhook(w http.ResponseWriter, r *http.Request) error {
	siteID, err := uuid.Parse(r.PathValue("siteID"))
	if err != nil {
		return httpx.ErrNotFound
	}
	payload, err := io.ReadAll(r.Body)
	if err != nil {
		return httpx.NewError(http.StatusRequestEntityTooLarge, "too_large", "Payload too large.")
	}
	secret, siteKey, sandbox, ok, err := a.stripe.RevenueCatSecrets(r.Context(), siteID)
	if err != nil {
		return err
	}
	if !ok {
		return httpx.ErrNotFound
	}
	if !revenuecat.Authorized(r.Header.Get("Authorization"), secret) {
		return errBadAuthorization
	}
	ev, handled, err := revenuecat.ParseEvent(payload)
	if err != nil {
		return httpx.NewError(http.StatusBadRequest, "bad_event", "Malformed event.")
	}
	if !handled || (ev.Sandbox && !sandbox && ev.Type != "TEST") {
		httpx.JSON(w, http.StatusOK, map[string]string{"status": "ignored"})
		return nil
	}
	job := revenue.NewRevenueCatJob(siteKey, ev)
	err = db.InTx(r.Context(), a.pool, func(tx pgx.Tx) error {
		var inserted bool
		err := tx.QueryRow(r.Context(), `INSERT INTO revenuecat_events_processed (site_id, event_id) VALUES ($1, $2)
			ON CONFLICT DO NOTHING RETURNING true`, siteID, ev.ID).Scan(&inserted)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil // already received; RevenueCat retried
		}
		if err != nil {
			return err
		}
		_, err = a.jobs.InsertTx(r.Context(), tx, jobs.RevenueCatEvent{SiteID: siteID, Job: job}, nil)
		return err
	})
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, map[string]string{"status": "received"})
	return nil
}
