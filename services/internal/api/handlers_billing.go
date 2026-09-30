package api

import (
	"io"
	"net/http"

	"keen/internal/auth"
	"keen/internal/billing"
	"keen/internal/httpx"
	"keen/internal/tenant"
)

// gate wraps a site handler so it only runs when the workspace's plan
// includes feature f; otherwise it answers 402 plan_required.
func (a *API) gate(f billing.Feature, h scopedHandler) scopedHandler {
	return func(w http.ResponseWriter, r *http.Request, sess *auth.Session, sc tenant.Scope) error {
		if err := a.billing.Require(r.Context(), sc.OrgID, f); err != nil {
			return err
		}
		return h(w, r, sess, sc)
	}
}

// billingState: GET /api/v1/orgs/{orgID}/billing
func (a *API) billingState(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	st, err := a.billing.State(r.Context(), sc.OrgID)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, st)
	return nil
}

// billingCheckout: POST /api/v1/orgs/{orgID}/billing/checkout {plan, interval, currency}
func (a *API) billingCheckout(w http.ResponseWriter, r *http.Request, sess *auth.Session, sc tenant.Scope) error {
	var in struct {
		Plan     string `json:"plan"`
		Interval string `json:"interval"`
		Currency string `json:"currency"`
	}
	if err := httpx.DecodeJSON(r, &in); err != nil {
		return err
	}
	org, err := a.orgs.Get(r.Context(), sc)
	if err != nil {
		return err
	}
	u, err := a.billing.Checkout(r.Context(), sc.OrgID, sess.User.ID, sess.User.Email, org.Name, in.Plan, in.Interval, in.Currency)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, map[string]string{"url": u})
	return nil
}

// billingPortal: POST /api/v1/orgs/{orgID}/billing/portal
func (a *API) billingPortal(w http.ResponseWriter, r *http.Request, _ *auth.Session, sc tenant.Scope) error {
	u, err := a.billing.Portal(r.Context(), sc.OrgID)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, map[string]string{"url": u})
	return nil
}

// billingWebhook: POST /api/v1/billing/webhook, signed by Stripe.
func (a *API) billingWebhook(w http.ResponseWriter, r *http.Request) error {
	payload, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		return err
	}
	if err := a.billing.HandleWebhook(r.Context(), payload, r.Header.Get("Stripe-Signature")); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}
