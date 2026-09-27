package revenue

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/audit"
	"keen/internal/db"
	"keen/internal/httpx"
	"keen/internal/secretbox"
	"keen/internal/stripe"
	"keen/internal/tenant"
)

// Connections manages each site's Stripe connection.
type Connections struct {
	Pool          *pgxpool.Pool
	Box           *secretbox.Box
	StripeBaseURL string
	PublicAPIURL  string // base URL Stripe posts webhooks to
}

type Status struct {
	Connected   bool       `json:"connected"`
	Livemode    bool       `json:"livemode,omitempty"`
	KeyHint     string     `json:"key_hint,omitempty"`
	Webhook     string     `json:"webhook,omitempty"` // "managed" (registered by Keen Analytics) or "manual"
	ConnectedAt *time.Time `json:"connected_at,omitempty"`
	LastEventAt *time.Time `json:"last_event_at,omitempty"`
	WebhookURL  string     `json:"webhook_url"`
}

func (c *Connections) webhookURL(siteID uuid.UUID) string {
	return c.PublicAPIURL + "/api/v1/stripe/webhook/" + siteID.String()
}

// publiclyReachable reports whether Stripe can deliver webhooks to our API.
func (c *Connections) publiclyReachable() bool {
	u, err := url.Parse(c.PublicAPIURL)
	if err != nil || u.Scheme != "https" {
		return false
	}
	h := u.Hostname()
	return h != "localhost" && !strings.HasPrefix(h, "127.") && h != "::1"
}

func (c *Connections) Status(ctx context.Context, sc tenant.Scope) (Status, error) {
	st := Status{WebhookURL: c.webhookURL(sc.SiteID)}
	var endpointID string
	var connectedAt time.Time
	err := c.Pool.QueryRow(ctx, `
		SELECT livemode, key_hint, webhook_endpoint_id, connected_at, last_event_at
		FROM stripe_connections WHERE site_id = $1 AND organization_id = $2`, sc.SiteID, sc.OrgID).
		Scan(&st.Livemode, &st.KeyHint, &endpointID, &connectedAt, &st.LastEventAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return st, nil
	}
	if err != nil {
		return st, err
	}
	st.Connected, st.ConnectedAt = true, &connectedAt
	st.Webhook = "managed"
	if endpointID == "" {
		st.Webhook = "manual"
	}
	return st, nil
}

func invalidKey(msg string) error { return httpx.Invalid(map[string]string{"api_key": msg}) }

// Connect validates a restricted key, sets up the webhook and stores both
// secrets encrypted. manualSecret (whsec_…) skips webhook registration, for
// local development with `stripe listen`.
func (c *Connections) Connect(ctx context.Context, sc tenant.Scope, apiKey, manualSecret string) (Status, error) {
	apiKey = strings.TrimSpace(apiKey)
	if !strings.HasPrefix(apiKey, "rk_live_") && !strings.HasPrefix(apiKey, "rk_test_") {
		return Status{}, invalidKey("Use a restricted key (rk_live_… or rk_test_…). Secret keys grant far more access than Keen Analytics needs.")
	}
	client := stripe.NewClient(apiKey, c.StripeBaseURL)
	if err := client.CheckAccess(ctx); err != nil {
		var se *stripe.Error
		switch {
		case errors.As(err, &se) && se.Status == http.StatusUnauthorized:
			return Status{}, invalidKey("Stripe rejected this key. Check that it was copied completely and hasn't been revoked.")
		case stripe.IsPermission(err):
			return Status{}, invalidKey("This key can't read charges. Grant it Charges: Read.")
		default:
			return Status{}, err
		}
	}

	var endpoint stripe.WebhookEndpoint
	switch {
	case manualSecret != "":
		if !strings.HasPrefix(manualSecret, "whsec_") {
			return Status{}, httpx.Invalid(map[string]string{"webhook_secret": "Webhook signing secrets start with whsec_."})
		}
		endpoint.Secret = manualSecret
	case !c.publiclyReachable():
		return Status{}, httpx.Invalid(map[string]string{"webhook_secret": "Stripe can't reach " + c.PublicAPIURL +
			". For local development, run `stripe listen --forward-to " + c.webhookURL(sc.SiteID) + "` and paste the signing secret it prints."})
	default:
		ep, err := client.CreateWebhookEndpoint(ctx, c.webhookURL(sc.SiteID))
		if stripe.IsPermission(err) {
			return Status{}, invalidKey("This key can't create webhooks. Grant it Webhook Endpoints: Write.")
		}
		if err != nil {
			return Status{}, err
		}
		endpoint = ep
	}

	keyCT, err := c.Box.Seal([]byte(apiKey), StripeKeyAD(sc.SiteID))
	if err != nil {
		return Status{}, err
	}
	secretCT, err := c.Box.Seal([]byte(endpoint.Secret), WebhookSecretAD(sc.SiteID))
	if err != nil {
		return Status{}, err
	}
	hint := apiKey[:8] + "…" + apiKey[len(apiKey)-4:]
	livemode := strings.HasPrefix(apiKey, "rk_live_")

	var previousEndpoint string
	err = db.InTx(ctx, c.Pool, func(tx pgx.Tx) error {
		_ = tx.QueryRow(ctx, `SELECT webhook_endpoint_id FROM stripe_connections WHERE site_id = $1 FOR UPDATE`, sc.SiteID).
			Scan(&previousEndpoint)
		if _, err := tx.Exec(ctx, `
			INSERT INTO stripe_connections (site_id, organization_id, key_ciphertext, key_hint, livemode,
			                                webhook_endpoint_id, webhook_secret_cipher, connected_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
			ON CONFLICT (site_id) DO UPDATE SET key_ciphertext = EXCLUDED.key_ciphertext, key_hint = EXCLUDED.key_hint,
			    livemode = EXCLUDED.livemode, webhook_endpoint_id = EXCLUDED.webhook_endpoint_id,
			    webhook_secret_cipher = EXCLUDED.webhook_secret_cipher, connected_by = EXCLUDED.connected_by,
			    connected_at = now(), last_event_at = NULL`,
			sc.SiteID, sc.OrgID, keyCT, hint, livemode, endpoint.ID, secretCT, sc.UserID); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "stripe.connect",
			TargetType: "site", TargetID: sc.SiteID.String(), Metadata: map[string]any{"livemode": livemode, "key_hint": hint}})
	})
	if err != nil {
		return Status{}, err
	}
	if previousEndpoint != "" && previousEndpoint != endpoint.ID {
		_ = client.DeleteWebhookEndpoint(ctx, previousEndpoint) // best effort; the old key may be revoked
	}
	return c.Status(ctx, sc)
}

// Disconnect removes the webhook (best effort) and forgets the key.
// Revenue already recorded is kept until the site's data is deleted.
func (c *Connections) Disconnect(ctx context.Context, sc tenant.Scope) error {
	var keyCT []byte
	var endpointID string
	err := c.Pool.QueryRow(ctx, `SELECT key_ciphertext, webhook_endpoint_id FROM stripe_connections
		WHERE site_id = $1 AND organization_id = $2`, sc.SiteID, sc.OrgID).Scan(&keyCT, &endpointID)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.ErrNotFound
	}
	if err != nil {
		return err
	}
	if endpointID != "" {
		if key, err := c.Box.Open(keyCT, StripeKeyAD(sc.SiteID)); err == nil {
			_ = stripe.NewClient(string(key), c.StripeBaseURL).DeleteWebhookEndpoint(ctx, endpointID)
		}
	}
	return db.InTx(ctx, c.Pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `DELETE FROM stripe_connections WHERE site_id = $1`, sc.SiteID); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "stripe.disconnect",
			TargetType: "site", TargetID: sc.SiteID.String()})
	})
}

// WebhookSecrets returns the site's webhook secret and site key, or
// ok=false if the site has no Stripe connection.
func (c *Connections) WebhookSecrets(ctx context.Context, siteID uuid.UUID) (secret string, siteKey []byte, livemode, ok bool, err error) {
	var secretCT, siteKeyCT []byte
	err = c.Pool.QueryRow(ctx, `
		SELECT c.webhook_secret_cipher, k.key_ciphertext, c.livemode
		FROM stripe_connections c
		JOIN site_keys k ON k.site_id = c.site_id
		JOIN sites s ON s.id = c.site_id AND s.deleted_at IS NULL
		WHERE c.site_id = $1`, siteID).Scan(&secretCT, &siteKeyCT, &livemode)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil, false, false, nil
	}
	if err != nil {
		return "", nil, false, false, err
	}
	s, err := c.Box.Open(secretCT, WebhookSecretAD(siteID))
	if err != nil {
		return "", nil, false, false, err
	}
	siteKey, err = c.Box.Open(siteKeyCT, SiteKeyAD(siteID))
	if err != nil {
		return "", nil, false, false, err
	}
	return string(s), siteKey, livemode, true, nil
}
