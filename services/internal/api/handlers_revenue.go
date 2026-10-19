package api

import (
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"keen/internal/analytics"
	"keen/internal/auth"
	"keen/internal/db"
	"keen/internal/goals"
	"keen/internal/httpx"
	"keen/internal/jobs"
	"keen/internal/privacy"
	"keen/internal/revenue"
	"keen/internal/stripe"
	"keen/internal/tenant"
)

// --- Stripe connection ---

func (a *API) stripeStatus(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	st, err := a.stripe.Status(r.Context(), sc)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, st)
	return nil
}

func (a *API) stripeConnect(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	var in struct {
		APIKey        string `json:"api_key"`
		WebhookSecret string `json:"webhook_secret"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	st, err := a.stripe.Connect(r.Context(), sc, in.APIKey, in.WebhookSecret)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, st)
	return nil
}

func (a *API) stripeDisconnect(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	if err := a.stripe.Disconnect(r.Context(), sc); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}

var errBadSignature = httpx.NewError(http.StatusBadRequest, "bad_signature", "Invalid Stripe signature.")

// stripeWebhook verifies a Stripe event, records it once, and queues a
// minimized copy (no personal data, no raw Stripe customer IDs) for the worker.
func (a *API) stripeWebhook(w http.ResponseWriter, r *http.Request) error {
	siteID, err := uuid.Parse(r.PathValue("siteID"))
	if err != nil {
		return httpx.ErrNotFound
	}
	payload, err := io.ReadAll(r.Body)
	if err != nil {
		return httpx.NewError(http.StatusRequestEntityTooLarge, "too_large", "Payload too large.")
	}
	secret, siteKey, livemode, ok, err := a.stripe.WebhookSecrets(r.Context(), siteID)
	if err != nil {
		return err
	}
	if !ok {
		return httpx.ErrNotFound
	}
	if err := stripe.VerifySignature(payload, r.Header.Get("Stripe-Signature"), secret, time.Now()); err != nil {
		return errBadSignature
	}
	ev, handled, err := stripe.ParseEvent(payload)
	if err != nil {
		return httpx.NewError(http.StatusBadRequest, "bad_event", "Malformed event.")
	}
	if !handled || ev.Livemode != livemode {
		httpx.JSON(w, http.StatusOK, map[string]string{"status": "ignored"})
		return nil
	}
	job := revenue.NewJob(siteKey, ev)
	err = db.InTx(r.Context(), a.pool, func(tx pgx.Tx) error {
		var inserted bool
		err := tx.QueryRow(r.Context(), `INSERT INTO stripe_events_processed (site_id, event_id) VALUES ($1, $2)
			ON CONFLICT DO NOTHING RETURNING true`, siteID, ev.ID).Scan(&inserted)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil // already received; Stripe retried
		}
		if err != nil {
			return err
		}
		_, err = a.jobs.InsertTx(r.Context(), tx, jobs.StripeEvent{SiteID: siteID, Job: job}, nil)
		return err
	})
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, map[string]string{"status": "received"})
	return nil
}

// --- Goals and funnels ---

func (a *API) listGoals(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	list, err := a.goals.Goals(r.Context(), sc)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"goals": list})
	return nil
}

func (a *API) createGoal(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	var in goals.Goal
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	g, err := a.goals.CreateGoal(r.Context(), sc, in)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusCreated, g)
	return nil
}

func (a *API) deleteGoal(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	id, err := pathUUID(r, "goalID")
	if err != nil {
		return err
	}
	if err := a.goals.DeleteGoal(r.Context(), sc, id); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}

func (a *API) listFunnels(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	list, err := a.goals.Funnels(r.Context(), sc)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"funnels": list})
	return nil
}

func (a *API) createFunnel(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	var in goals.Funnel
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	f, err := a.goals.CreateFunnel(r.Context(), sc, in)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusCreated, f)
	return nil
}

func (a *API) deleteFunnel(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	id, err := pathUUID(r, "funnelID")
	if err != nil {
		return err
	}
	if err := a.goals.DeleteFunnel(r.Context(), sc, id); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}

func (a *API) statsGoals(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	q, _, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	list, err := a.goals.Goals(r.Context(), sc)
	if err != nil {
		return err
	}
	res, err := a.analytics.Goals(r.Context(), sc, q, list)
	if err != nil {
		return err
	}
	return writeSafe(w, privacy.Map(res, func(g []analytics.GoalStat) map[string]any {
		return map[string]any{"goals": g}
	}))
}

func (a *API) statsFunnel(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	id, err := pathUUID(r, "funnelID")
	if err != nil {
		return err
	}
	f, err := a.goals.Funnel(r.Context(), sc, id)
	if err != nil {
		return err
	}
	q, _, err := a.siteQuery(r, sc)
	if err != nil {
		return err
	}
	res, err := a.analytics.Funnel(r.Context(), sc, q, f.Steps, f.Window)
	if err != nil {
		return err
	}
	return writeSafe(w, privacy.Map(res, func(steps []analytics.FunnelStep) map[string]any {
		return map[string]any{"funnel": map[string]any{"id": f.ID, "name": f.Name, "window_seconds": f.Window}, "steps": steps}
	}))
}

// --- Revenue ---

func (a *API) revenueQuery(r *http.Request, sc tenant.Scope) (analytics.Query, string, error) {
	site, err := a.sites.Get(r.Context(), sc)
	if err != nil {
		return analytics.Query{}, "", err
	}
	q, _, err := a.querySite(r, sc, site)
	return q, site.Currency, err
}

func (a *API) statsRevenue(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	q, currency, err := a.revenueQuery(r, sc)
	if err != nil {
		return err
	}
	cmp, info, err := parseCompare(r.URL.Query(), q)
	if err != nil {
		return err
	}
	if cmp == nil {
		previous := q.Previous()
		cmp, info = &previous, describeComparison("previous", previous)
	}
	res, err := a.analytics.RevenueOverviewVs(r.Context(), sc, q, *cmp, currency)
	if err != nil {
		return err
	}
	return writeSafe(w, privacy.Map(res, func(o analytics.RevenueOverview) any {
		if !info.Available {
			o.Previous = analytics.RevenueTotals{Suppressed: true}
		}
		return struct {
			analytics.RevenueOverview
			Compare *Comparison `json:"compare"`
		}{o, info}
	}))
}

func (a *API) statsRevenueTimeseries(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	q, currency, err := a.revenueQuery(r, sc)
	if err != nil {
		return err
	}
	res, err := a.analytics.RevenueTimeseries(r.Context(), sc, q, currency)
	if err != nil {
		return err
	}
	return writeSafe(w, privacy.Map(res, func(p []analytics.RevenuePoint) map[string]any {
		return map[string]any{"currency": currency, "points": p}
	}))
}

func (a *API) statsRevenueBreakdown(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	dim := r.PathValue("dim")
	if _, ok := analytics.AttributionDims[dim]; !ok && dim != "product" {
		return httpx.ErrNotFound
	}
	q, currency, err := a.revenueQuery(r, sc)
	if err != nil {
		return err
	}
	res, err := a.analytics.RevenueBreakdown(r.Context(), sc, q, dim, currency, limitParam(r, 10, 100))
	if err != nil {
		return err
	}
	return writeSafe(w, res)
}
