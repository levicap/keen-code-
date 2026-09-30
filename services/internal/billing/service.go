package billing

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/ClickHouse/clickhouse-go/v2/lib/driver"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/audit"
	"keen/internal/httpx"
	"keen/internal/stripe"
)

// Config is Keen Analytics' own billing account. Billing is on only when
// StripeKey is set.
type Config struct {
	StripeKey     string
	WebhookSecret string
	StripeBaseURL string // tests only
	AppOrigin     string
	// Prices maps "<plan>_<month|year>_<eur|usd>" to a Stripe price ID.
	Prices map[string]string
}

type Service struct {
	pool   *pgxpool.Pool
	ch     driver.Conn
	cfg    Config
	stripe *stripe.Client
	Now    func() time.Time
}

func NewService(pool *pgxpool.Pool, ch driver.Conn, cfg Config) *Service {
	s := &Service{pool: pool, ch: ch, cfg: cfg, Now: time.Now}
	if cfg.StripeKey != "" {
		s.stripe = stripe.NewClient(cfg.StripeKey, cfg.StripeBaseURL)
	}
	return s
}

// Enabled reports whether billing is configured. When it isn't, every
// workspace has every feature and no limits.
func (s *Service) Enabled() bool { return s != nil && s.stripe != nil }

type orgBilling struct {
	plan, status, interval, currency, customer string
	trialEnds                                  time.Time
	periodEnd                                  *time.Time
}

func (s *Service) load(ctx context.Context, q pgx.Row) (orgBilling, error) {
	var o orgBilling
	var status, interval, currency, customer *string
	err := q.Scan(&o.plan, &o.trialEnds, &status, &interval, &currency, &customer, &o.periodEnd)
	for _, p := range []struct {
		dst *string
		src *string
	}{{&o.status, status}, {&o.interval, interval}, {&o.currency, currency}, {&o.customer, customer}} {
		if p.src != nil {
			*p.dst = *p.src
		}
	}
	return o, err
}

func (s *Service) org(ctx context.Context, orgID uuid.UUID) (orgBilling, error) {
	o, err := s.load(ctx, s.pool.QueryRow(ctx, `SELECT plan, trial_ends_at, subscription_status, billing_interval,
		billing_currency, stripe_customer_id, current_period_end FROM organizations WHERE id = $1 AND deleted_at IS NULL`, orgID))
	if errors.Is(err, pgx.ErrNoRows) {
		return o, httpx.ErrNotFound
	}
	return o, err
}

// subscribed reports whether a Stripe subscription currently grants its plan.
func subscribed(status string) bool {
	return status == "active" || status == "trialing" || status == "past_due"
}

// effective returns the plan in force and a status for display:
// "active" (paid), "past_due", "trial", or "expired".
func (s *Service) effective(o orgBilling) (Plan, string, bool) {
	if p, ok := PlanByID(o.plan); ok && subscribed(o.status) {
		if o.status == "past_due" {
			return p, "past_due", true
		}
		return p, "active", true
	}
	if s.Now().Before(o.trialEnds) {
		return TrialPlan, "trial", true
	}
	return Plan{}, "expired", false
}

// State is what the dashboard shows on the billing page and in banners.
type State struct {
	Enabled       bool       `json:"enabled"`
	Plan          string     `json:"plan"`   // starter | growth | pro | trial | none
	Status        string     `json:"status"` // active | past_due | trial | expired
	TrialEndsAt   time.Time  `json:"trial_ends_at"`
	TrialDaysLeft int        `json:"trial_days_left"`
	Interval      string     `json:"interval,omitempty"`
	Currency      string     `json:"currency,omitempty"`
	PeriodEnd     *time.Time `json:"period_end,omitempty"`
	Tracking      bool       `json:"tracking"` // false: events aren't being recorded
	Features      []Feature  `json:"features"`
	Limits        struct {
		Events int64 `json:"events"`
		Sites  int   `json:"sites"`
	} `json:"limits"`
	Usage struct {
		Events int64 `json:"events"` // this calendar month (UTC)
		Sites  int   `json:"sites"`
	} `json:"usage"`
	OverLimit bool     `json:"over_limit"`
	Plans     []Plan   `json:"plans"`
	Prices    []string `json:"prices"` // available "<plan>_<interval>_<currency>" keys
	Portal    bool     `json:"portal"` // has a Stripe customer to manage
}

// State reports the workspace's plan, trial and usage.
func (s *Service) State(ctx context.Context, orgID uuid.UUID) (State, error) {
	st := State{Enabled: s.Enabled(), Plans: Plans, Features: []Feature{}, Prices: []string{}}
	sites, siteIDs, err := s.sites(ctx, orgID)
	if err != nil {
		return st, err
	}
	st.Usage.Sites = sites
	if st.Usage.Events, err = s.monthEvents(ctx, siteIDs); err != nil {
		return st, err
	}
	if !s.Enabled() {
		st.Plan, st.Status, st.Tracking = "none", "active", true
		st.Features = Pro.Features
		return st, nil
	}
	o, err := s.org(ctx, orgID)
	if err != nil {
		return st, err
	}
	plan, status, tracking := s.effective(o)
	st.Status, st.Tracking, st.TrialEndsAt = status, tracking, o.trialEnds
	st.Plan = plan.ID
	if status == "trial" {
		st.Plan = "trial"
	} else if status == "expired" {
		st.Plan = "none"
	}
	if d := time.Until(o.trialEnds); status == "trial" {
		st.TrialDaysLeft = int(d.Hours()/24) + 1
	}
	if plan.Features != nil {
		st.Features = plan.Features
	}
	st.Limits.Events, st.Limits.Sites = plan.Events, plan.Sites
	st.OverLimit = tracking && plan.Events > 0 && st.Usage.Events > plan.Events
	st.Interval, st.Currency, st.PeriodEnd, st.Portal = o.interval, o.currency, o.periodEnd, o.customer != ""
	for key := range s.cfg.Prices {
		st.Prices = append(st.Prices, key)
	}
	return st, nil
}

func (s *Service) sites(ctx context.Context, orgID uuid.UUID) (int, []uuid.UUID, error) {
	rows, err := s.pool.Query(ctx, `SELECT id FROM sites WHERE organization_id = $1 AND deleted_at IS NULL`, orgID)
	if err != nil {
		return 0, nil, err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
	return len(ids), ids, err
}

func (s *Service) monthEvents(ctx context.Context, siteIDs []uuid.UUID) (int64, error) {
	if len(siteIDs) == 0 || s.ch == nil {
		return 0, nil
	}
	now := s.Now().UTC()
	start := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	var n uint64
	err := s.ch.QueryRow(ctx, `SELECT count() FROM events WHERE site_id IN (?) AND ts >= ?`, siteIDs, start).Scan(&n)
	return int64(n), err
}

// errPlan is the 402 returned when a feature isn't in the current plan.
func errPlan(f Feature, expired bool) error {
	if expired {
		return httpx.NewError(http.StatusPaymentRequired, "plan_required",
			"Your free trial has ended. Choose a plan to keep using "+strings.ToLower(FeatureNames[f])+".")
	}
	return httpx.NewError(http.StatusPaymentRequired, "plan_required",
		fmt.Sprintf("%s is available on the %s plan and above.", FeatureNames[f], MinPlanFor(f).Name))
}

// Require returns a 402 error unless the workspace's plan includes f.
func (s *Service) Require(ctx context.Context, orgID uuid.UUID, f Feature) error {
	if !s.Enabled() {
		return nil
	}
	o, err := s.org(ctx, orgID)
	if err != nil {
		return err
	}
	plan, status, _ := s.effective(o)
	if plan.Has(f) {
		return nil
	}
	return errPlan(f, status == "expired")
}

// CheckSiteLimit returns a 402 error if the workspace can't add a site.
func (s *Service) CheckSiteLimit(ctx context.Context, orgID uuid.UUID) error {
	if !s.Enabled() {
		return nil
	}
	o, err := s.org(ctx, orgID)
	if err != nil {
		return err
	}
	plan, status, _ := s.effective(o)
	if status == "expired" {
		return httpx.NewError(http.StatusPaymentRequired, "plan_required", "Your free trial has ended. Choose a plan to add sites.")
	}
	n, _, err := s.sites(ctx, orgID)
	if err != nil {
		return err
	}
	if n >= plan.Sites {
		next := "Contact us for more."
		for _, p := range Plans {
			if p.Sites > plan.Sites {
				next = fmt.Sprintf("Upgrade to %s for up to %d.", p.Name, p.Sites)
				break
			}
		}
		return httpx.NewError(http.StatusPaymentRequired, "plan_required",
			fmt.Sprintf("Your plan includes %d %s. %s", plan.Sites, map[bool]string{true: "site", false: "sites"}[plan.Sites == 1], next))
	}
	return nil
}

// Checkout starts a Stripe Checkout session and returns its URL.
func (s *Service) Checkout(ctx context.Context, orgID, userID uuid.UUID, email, orgName, planID, interval, currency string) (string, error) {
	if !s.Enabled() {
		return "", httpx.NewError(http.StatusNotFound, "billing_disabled", "Billing isn't set up on this server.")
	}
	price := s.cfg.Prices[planID+"_"+interval+"_"+currency]
	if price == "" {
		return "", httpx.Invalid(map[string]string{"plan": "This plan isn't available in that currency or interval."})
	}
	o, err := s.org(ctx, orgID)
	if err != nil {
		return "", err
	}
	customer := o.customer
	if customer == "" {
		if customer, err = s.stripe.CreateCustomer(ctx, email, orgName, orgID.String()); err != nil {
			return "", fmt.Errorf("create customer: %w", err)
		}
		if _, err := s.pool.Exec(ctx, `UPDATE organizations SET stripe_customer_id = $2 WHERE id = $1`, orgID, customer); err != nil {
			return "", err
		}
	}
	base := strings.TrimRight(s.cfg.AppOrigin, "/") + "/app/billing"
	u, err := s.stripe.SubscriptionCheckout(ctx, customer, price, orgID.String(), base+"?checkout=success", base+"?checkout=cancelled")
	if err != nil {
		return "", fmt.Errorf("checkout: %w", err)
	}
	_ = audit.Record(ctx, s.pool, audit.Entry{OrgID: orgID, ActorID: userID, Action: "billing.checkout", TargetType: "org",
		TargetID: orgID.String(), Metadata: map[string]any{"plan": planID, "interval": interval, "currency": currency}})
	return u, nil
}

// Portal opens the Stripe customer portal.
func (s *Service) Portal(ctx context.Context, orgID uuid.UUID) (string, error) {
	if !s.Enabled() {
		return "", httpx.NewError(http.StatusNotFound, "billing_disabled", "Billing isn't set up on this server.")
	}
	o, err := s.org(ctx, orgID)
	if err != nil {
		return "", err
	}
	if o.customer == "" {
		return "", httpx.NewError(http.StatusConflict, "no_customer", "Choose a plan first.")
	}
	return s.stripe.PortalSession(ctx, o.customer, strings.TrimRight(s.cfg.AppOrigin, "/")+"/app/billing")
}

// PlanForPrice maps a Stripe price ID back to its plan, interval and currency.
func (s *Service) PlanForPrice(price string) (plan, interval, currency string, ok bool) {
	for key, id := range s.cfg.Prices {
		if id == price {
			parts := strings.Split(key, "_")
			if len(parts) == 3 {
				return parts[0], parts[1], parts[2], true
			}
		}
	}
	return "", "", "", false
}

// HandleWebhook applies a verified billing event from Stripe. Subscription
// details are always re-read from Stripe, so event order doesn't matter.
func (s *Service) HandleWebhook(ctx context.Context, payload []byte, signature string) error {
	if !s.Enabled() || s.cfg.WebhookSecret == "" {
		return httpx.ErrNotFound
	}
	if err := stripe.VerifySignature(payload, signature, s.cfg.WebhookSecret, s.Now()); err != nil {
		return httpx.NewError(http.StatusBadRequest, "bad_signature", "Invalid signature.")
	}
	var ev struct {
		ID   string `json:"id"`
		Type string `json:"type"`
		Data struct {
			Object struct {
				ID           string            `json:"id"`
				Subscription string            `json:"subscription"`
				Metadata     map[string]string `json:"metadata"`
			} `json:"object"`
		} `json:"data"`
	}
	if err := json.Unmarshal(payload, &ev); err != nil || ev.ID == "" {
		return httpx.NewError(http.StatusBadRequest, "bad_event", "Unreadable event.")
	}
	var subID string
	switch ev.Type {
	case "checkout.session.completed":
		subID = ev.Data.Object.Subscription
	case "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted":
		subID = ev.Data.Object.ID
	default:
		return nil // not a billing event we act on
	}
	tag, err := s.pool.Exec(ctx, `INSERT INTO billing_events_processed (event_id) VALUES ($1) ON CONFLICT DO NOTHING`, ev.ID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 || subID == "" {
		return nil // already processed
	}
	sub, err := s.stripe.GetSubscription(ctx, subID)
	if err != nil {
		// Let Stripe retry: forget that we saw the event.
		_, _ = s.pool.Exec(ctx, `DELETE FROM billing_events_processed WHERE event_id = $1`, ev.ID)
		return fmt.Errorf("get subscription: %w", err)
	}
	return s.applySubscription(ctx, sub)
}

func (s *Service) applySubscription(ctx context.Context, sub stripe.Subscription) error {
	if len(sub.Items.Data) == 0 {
		return nil
	}
	item := sub.Items.Data[0]
	plan, interval, currency, ok := s.PlanForPrice(item.Price.ID)
	if !ok {
		return nil // a price this server doesn't sell
	}
	end := item.CurrentPeriodEnd
	if end == 0 {
		end = sub.CurrentPeriodEnd
	}
	var periodEnd *time.Time
	if end > 0 {
		t := time.Unix(end, 0).UTC()
		periodEnd = &t
	}
	orgID := sub.Metadata["org_id"]
	q := `UPDATE organizations SET plan = $2, subscription_status = $3, stripe_subscription_id = $4, billing_interval = $5,
		billing_currency = $6, current_period_end = $7, updated_at = now() WHERE `
	args := []any{nil, plan, sub.Status, sub.ID, interval, currency, periodEnd}
	if id, err := uuid.Parse(orgID); err == nil {
		q += "id = $1"
		args[0] = id
	} else {
		q += "stripe_customer_id = $1"
		args[0] = sub.Customer.ID
	}
	if _, err := s.pool.Exec(ctx, q, args...); err != nil {
		return err
	}
	return nil
}
