package revenue

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"keen/internal/audit"
	"keen/internal/db"
	"keen/internal/httpx"
	"keen/internal/revenuecat"
	"keen/internal/tenant"
)

func RevenueCatSecretAD(siteID uuid.UUID) string { return "revenuecat_webhook:" + siteID.String() }

// RevenueCatStatus describes a site's RevenueCat connection. The webhook
// authorization value is shown to admins so they can paste it into
// RevenueCat; it only lets someone send purchase events for this site.
type RevenueCatStatus struct {
	Connected     bool       `json:"connected"`
	Sandbox       bool       `json:"sandbox"`
	WebhookURL    string     `json:"webhook_url"`
	Authorization string     `json:"authorization,omitempty"`
	ConnectedAt   *time.Time `json:"connected_at,omitempty"`
	LastEventAt   *time.Time `json:"last_event_at,omitempty"`
}

func (c *Connections) revenueCatWebhookURL(siteID uuid.UUID) string {
	return c.PublicAPIURL + "/api/v1/revenuecat/webhook/" + siteID.String()
}

// RevenueCatStatus returns the connection; the authorization value is
// included only when reveal is set (admins).
func (c *Connections) RevenueCatStatus(ctx context.Context, sc tenant.Scope, reveal bool) (RevenueCatStatus, error) {
	st := RevenueCatStatus{WebhookURL: c.revenueCatWebhookURL(sc.SiteID)}
	var secretCT []byte
	var connectedAt time.Time
	err := c.Pool.QueryRow(ctx, `
		SELECT secret_cipher, sandbox, connected_at, last_event_at
		FROM revenuecat_connections WHERE site_id = $1 AND organization_id = $2`, sc.SiteID, sc.OrgID).
		Scan(&secretCT, &st.Sandbox, &connectedAt, &st.LastEventAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return st, nil
	}
	if err != nil {
		return st, err
	}
	st.Connected, st.ConnectedAt = true, &connectedAt
	if reveal {
		secret, err := c.Box.Open(secretCT, RevenueCatSecretAD(sc.SiteID))
		if err != nil {
			return st, err
		}
		st.Authorization = "Bearer " + string(secret)
	}
	return st, nil
}

// ConnectRevenueCat creates the connection with a new webhook secret, or
// updates the sandbox setting of an existing one. rotate replaces the secret.
func (c *Connections) ConnectRevenueCat(ctx context.Context, sc tenant.Scope, sandbox, rotate bool) (RevenueCatStatus, error) {
	secretCT, err := c.Box.Seal([]byte(revenuecat.NewSecret()), RevenueCatSecretAD(sc.SiteID))
	if err != nil {
		return RevenueCatStatus{}, err
	}
	err = db.InTx(ctx, c.Pool, func(tx pgx.Tx) error {
		var created bool
		if err := tx.QueryRow(ctx, `
			INSERT INTO revenuecat_connections (site_id, organization_id, secret_cipher, sandbox, connected_by)
			VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (site_id) DO UPDATE SET sandbox = EXCLUDED.sandbox,
			    secret_cipher = CASE WHEN $6 THEN EXCLUDED.secret_cipher ELSE revenuecat_connections.secret_cipher END
			RETURNING xmax = 0`, sc.SiteID, sc.OrgID, secretCT, sandbox, sc.UserID, rotate).Scan(&created); err != nil {
			return err
		}
		if !created && !rotate {
			return nil
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "revenuecat.connect",
			TargetType: "site", TargetID: sc.SiteID.String(), Metadata: map[string]any{"rotated": !created}})
	})
	if err != nil {
		return RevenueCatStatus{}, err
	}
	return c.RevenueCatStatus(ctx, sc, true)
}

// DisconnectRevenueCat forgets the secret, so further webhooks are refused.
// Revenue already recorded is kept until the site's data is deleted.
func (c *Connections) DisconnectRevenueCat(ctx context.Context, sc tenant.Scope) error {
	return db.InTx(ctx, c.Pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM revenuecat_connections WHERE site_id = $1 AND organization_id = $2`, sc.SiteID, sc.OrgID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return httpx.ErrNotFound
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "revenuecat.disconnect",
			TargetType: "site", TargetID: sc.SiteID.String()})
	})
}

// RevenueCatSecrets returns the webhook secret and site key, or ok=false if
// the site has no RevenueCat connection.
func (c *Connections) RevenueCatSecrets(ctx context.Context, siteID uuid.UUID) (secret string, siteKey []byte, sandbox, ok bool, err error) {
	var secretCT, siteKeyCT []byte
	err = c.Pool.QueryRow(ctx, `
		SELECT c.secret_cipher, k.key_ciphertext, c.sandbox
		FROM revenuecat_connections c
		JOIN site_keys k ON k.site_id = c.site_id
		JOIN sites s ON s.id = c.site_id AND s.deleted_at IS NULL
		WHERE c.site_id = $1`, siteID).Scan(&secretCT, &siteKeyCT, &sandbox)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil, false, false, nil
	}
	if err != nil {
		return "", nil, false, false, err
	}
	s, err := c.Box.Open(secretCT, RevenueCatSecretAD(siteID))
	if err != nil {
		return "", nil, false, false, err
	}
	if siteKey, err = c.Box.Open(siteKeyCT, SiteKeyAD(siteID)); err != nil {
		return "", nil, false, false, err
	}
	return string(s), siteKey, sandbox, true, nil
}
