// Package sites manages websites tracked by an organization, their allowed
// domains, and privacy settings (identity mode, thresholds, retention).
package sites

import (
	"context"
	"crypto/rand"
	"encoding/base32"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"
	_ "time/tzdata" // timezone validation must not depend on the host's tz database
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"keen/internal/audit"
	"keen/internal/db"
	"keen/internal/httpx"
	"keen/internal/secretbox"
	"keen/internal/tenant"
)

const maxDomainsPerSite = 20

type Site struct {
	ID                 uuid.UUID `json:"id"`
	OrgID              uuid.UUID `json:"organization_id"`
	PublicID           string    `json:"public_id"`
	Name               string    `json:"name"`
	Domains            []string  `json:"domains"`
	Timezone           string    `json:"timezone"`
	Currency           string    `json:"currency"`
	IdentityMode       string    `json:"identity_mode"`
	FirstPartyTTLDays  int       `json:"first_party_ttl_days"`
	KThreshold         int       `json:"k_threshold"`
	RawRetentionDays   int       `json:"raw_retention_days"`
	AggRetentionMonths int       `json:"agg_retention_months"`
	RespectGPC         bool      `json:"respect_gpc"`
	VitalsEnabled      bool      `json:"vitals_enabled"`
	HeatmapsEnabled    bool      `json:"heatmaps_enabled"`
	AIEnabled          bool      `json:"ai_enabled"`
	// ShareToken is the secret in the public dashboard link; nil when the
	// site isn't shared. Only returned to members.
	ShareToken   *string `json:"share_token"`
	ShareRevenue bool    `json:"share_revenue"`
	// BadgeEnabled serves the public live badge (people online now).
	BadgeEnabled bool      `json:"badge_enabled"`
	CreatedAt    time.Time `json:"created_at"`
}

type Service struct {
	pool *pgxpool.Pool
	box  *secretbox.Box
}

func NewService(pool *pgxpool.Pool, box *secretbox.Box) *Service {
	return &Service{pool: pool, box: box}
}

type CreateInput struct {
	Name     string `json:"name"`
	Domain   string `json:"domain"`
	Timezone string `json:"timezone"`
	Currency string `json:"currency"`
}

var currencyRE = regexp.MustCompile(`^[A-Z]{3}$`)

func validateTimezone(tz string) bool {
	if tz == "" || tz == "Local" {
		return false
	}
	_, err := time.LoadLocation(tz)
	return err == nil
}

func errDomainTaken() error {
	return httpx.Invalid(map[string]string{"domain": "This domain is already registered. Contact support if it's yours."})
}

// Create adds a site with its first domain and a fresh per-site key.
func (s *Service) Create(ctx context.Context, sc tenant.Scope, in CreateInput) (Site, error) {
	fields := map[string]string{}
	host, err := NormalizeHostname(in.Domain)
	if err != nil {
		fields["domain"] = err.Error()
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = host
	}
	if utf8.RuneCountInString(name) > 80 {
		fields["name"] = "Use at most 80 characters."
	}
	if in.Timezone == "" {
		in.Timezone = "UTC"
	}
	if !validateTimezone(in.Timezone) {
		fields["timezone"] = "Unknown timezone."
	}
	in.Currency = strings.ToUpper(strings.TrimSpace(in.Currency))
	if in.Currency == "" {
		in.Currency = "EUR"
	}
	if !currencyRE.MatchString(in.Currency) {
		fields["currency"] = "Use a 3-letter ISO currency code."
	}
	if len(fields) > 0 {
		return Site{}, httpx.Invalid(fields)
	}

	id := uuid.Must(uuid.NewV7())
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		return Site{}, err
	}
	sealed, err := s.box.Seal(key, siteKeyAD(id))
	if err != nil {
		return Site{}, err
	}
	err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			INSERT INTO sites (id, organization_id, public_id, name, timezone, currency)
			VALUES ($1, $2, $3, $4, $5, $6)`, id, sc.OrgID, newPublicID(), name, in.Timezone, in.Currency); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO site_domains (site_id, organization_id, hostname) VALUES ($1, $2, $3)`,
			id, sc.OrgID, host); err != nil {
			if db.IsUniqueViolation(err, "site_domains_hostname_key") {
				return errDomainTaken()
			}
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO site_keys (site_id, organization_id, key_ciphertext) VALUES ($1, $2, $3)`,
			id, sc.OrgID, sealed); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "site.create",
			TargetType: "site", TargetID: id.String(), Metadata: map[string]any{"domain": host}})
	})
	if err != nil {
		return Site{}, err
	}
	return s.Get(ctx, tenant.Scope{UserID: sc.UserID, OrgID: sc.OrgID, SiteID: id, Role: sc.Role})
}

func siteKeyAD(siteID uuid.UUID) string { return "site_key:" + siteID.String() }

func newPublicID() string {
	b := make([]byte, 10)
	_, _ = rand.Read(b)
	return strings.ToLower(base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(b))
}

const siteColumns = `s.id, s.organization_id, s.public_id, s.name, s.timezone, s.currency, s.identity_mode,
	s.first_party_ttl_days, s.k_threshold, s.raw_retention_days, s.agg_retention_months, s.respect_gpc,
	s.vitals_enabled, s.heatmaps_enabled, s.ai_enabled, s.share_token, s.share_revenue, s.badge_enabled, s.created_at,
	COALESCE((SELECT array_agg(d.hostname ORDER BY d.created_at, d.hostname) FROM site_domains d WHERE d.site_id = s.id), '{}')`

func scanSite(row pgx.Row) (Site, error) {
	var st Site
	err := row.Scan(&st.ID, &st.OrgID, &st.PublicID, &st.Name, &st.Timezone, &st.Currency, &st.IdentityMode,
		&st.FirstPartyTTLDays, &st.KThreshold, &st.RawRetentionDays, &st.AggRetentionMonths, &st.RespectGPC,
		&st.VitalsEnabled, &st.HeatmapsEnabled, &st.AIEnabled, &st.ShareToken, &st.ShareRevenue, &st.BadgeEnabled, &st.CreatedAt, &st.Domains)
	return st, err
}

// Get returns the site in scope. The WHERE clause repeats the organization
// check as defense in depth.
func (s *Service) Get(ctx context.Context, sc tenant.Scope) (Site, error) {
	st, err := scanSite(s.pool.QueryRow(ctx, `SELECT `+siteColumns+` FROM sites s
		WHERE s.id = $1 AND s.organization_id = $2 AND s.deleted_at IS NULL`, sc.SiteID, sc.OrgID))
	if errors.Is(err, pgx.ErrNoRows) {
		return Site{}, httpx.ErrNotFound
	}
	return st, err
}

// ByShareToken returns the site behind a public dashboard link.
func (s *Service) ByShareToken(ctx context.Context, token string) (Site, error) {
	if len(token) < 20 || len(token) > 64 {
		return Site{}, httpx.ErrNotFound
	}
	st, err := scanSite(s.pool.QueryRow(ctx, `SELECT `+siteColumns+` FROM sites s
		WHERE s.share_token = $1 AND s.deleted_at IS NULL`, token))
	if errors.Is(err, pgx.ErrNoRows) {
		return Site{}, httpx.ErrNotFound
	}
	return st, err
}

// ByBadge returns the site for a live badge, by its public site ID, only if
// the owner turned the badge on.
func (s *Service) ByBadge(ctx context.Context, publicID string) (Site, error) {
	if len(publicID) < 8 || len(publicID) > 32 {
		return Site{}, httpx.ErrNotFound
	}
	st, err := scanSite(s.pool.QueryRow(ctx, `SELECT `+siteColumns+` FROM sites s
		WHERE s.public_id = $1 AND s.badge_enabled AND s.deleted_at IS NULL`, publicID))
	if errors.Is(err, pgx.ErrNoRows) {
		return Site{}, httpx.ErrNotFound
	}
	return st, err
}

// ShareInput turns the public dashboard on or off. Regenerate replaces the
// link, so the old one stops working.
type ShareInput struct {
	Enabled    bool `json:"enabled"`
	Revenue    bool `json:"revenue"`
	Regenerate bool `json:"regenerate"`
}

// SetShare updates the public dashboard settings.
func (s *Service) SetShare(ctx context.Context, sc tenant.Scope, in ShareInput) (Site, error) {
	err := db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		var q string
		args := []any{sc.SiteID, sc.OrgID}
		switch {
		case !in.Enabled:
			q = `UPDATE sites SET share_token = NULL, share_revenue = false WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL`
		case in.Regenerate:
			q = `UPDATE sites SET share_token = $3, share_revenue = $4 WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL`
			args = append(args, newShareToken(), in.Revenue)
		default:
			q = `UPDATE sites SET share_token = COALESCE(share_token, $3), share_revenue = $4
				WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL`
			args = append(args, newShareToken(), in.Revenue)
		}
		tag, err := tx.Exec(ctx, q, args...)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return httpx.ErrNotFound
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "site.share",
			TargetType: "site", TargetID: sc.SiteID.String(),
			Metadata: map[string]any{"enabled": in.Enabled, "revenue": in.Enabled && in.Revenue, "regenerated": in.Regenerate}})
	})
	if err != nil {
		return Site{}, err
	}
	return s.Get(ctx, sc)
}

// newShareToken is 128 random bits: unguessable, so the link is the secret.
func newShareToken() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return strings.ToLower(base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(b))
}

func (s *Service) List(ctx context.Context, sc tenant.Scope) ([]Site, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+siteColumns+` FROM sites s
		WHERE s.organization_id = $1 AND s.deleted_at IS NULL ORDER BY s.created_at`, sc.OrgID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Site, error) { return scanSite(r) })
}

// UpdateInput holds optional settings; nil fields are left unchanged.
type UpdateInput struct {
	Name               *string `json:"name"`
	Timezone           *string `json:"timezone"`
	Currency           *string `json:"currency"`
	IdentityMode       *string `json:"identity_mode"`
	FirstPartyTTLDays  *int    `json:"first_party_ttl_days"`
	KThreshold         *int    `json:"k_threshold"`
	RawRetentionDays   *int    `json:"raw_retention_days"`
	AggRetentionMonths *int    `json:"agg_retention_months"`
	RespectGPC         *bool   `json:"respect_gpc"`
	VitalsEnabled      *bool   `json:"vitals_enabled"`
	HeatmapsEnabled    *bool   `json:"heatmaps_enabled"`
	AIEnabled          *bool   `json:"ai_enabled"`
	BadgeEnabled       *bool   `json:"badge_enabled"`
}

func (in UpdateInput) validate() map[string]string {
	f := map[string]string{}
	if in.Name != nil {
		n := strings.TrimSpace(*in.Name)
		if n == "" || utf8.RuneCountInString(n) > 80 {
			f["name"] = "Use 1 to 80 characters."
		}
		*in.Name = n
	}
	if in.Timezone != nil && !validateTimezone(*in.Timezone) {
		f["timezone"] = "Unknown timezone."
	}
	if in.Currency != nil {
		*in.Currency = strings.ToUpper(strings.TrimSpace(*in.Currency))
		if !currencyRE.MatchString(*in.Currency) {
			f["currency"] = "Use a 3-letter ISO currency code."
		}
	}
	if in.IdentityMode != nil && *in.IdentityMode != "cookieless" && *in.IdentityMode != "first_party" {
		f["identity_mode"] = "Choose cookieless or first_party."
	}
	checkRange(f, "first_party_ttl_days", in.FirstPartyTTLDays, 1, 395)
	checkRange(f, "k_threshold", in.KThreshold, 1, 1000)
	checkRange(f, "raw_retention_days", in.RawRetentionDays, 1, 760)
	checkRange(f, "agg_retention_months", in.AggRetentionMonths, 1, 25)
	return f
}

func checkRange(f map[string]string, field string, v *int, lo, hi int) {
	if v != nil && (*v < lo || *v > hi) {
		f[field] = fmt.Sprintf("Must be between %d and %d.", lo, hi)
	}
}

func (s *Service) Update(ctx context.Context, sc tenant.Scope, in UpdateInput) (Site, error) {
	if f := in.validate(); len(f) > 0 {
		return Site{}, httpx.Invalid(f)
	}
	err := db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			UPDATE sites SET
				name                 = COALESCE($3, name),
				timezone             = COALESCE($4, timezone),
				currency             = COALESCE($5, currency),
				identity_mode        = COALESCE($6, identity_mode),
				first_party_ttl_days = COALESCE($7, first_party_ttl_days),
				k_threshold          = COALESCE($8, k_threshold),
				raw_retention_days   = COALESCE($9, raw_retention_days),
				agg_retention_months = COALESCE($10, agg_retention_months),
				respect_gpc          = COALESCE($11, respect_gpc),
				vitals_enabled       = COALESCE($12, vitals_enabled),
				ai_enabled           = COALESCE($13, ai_enabled),
				badge_enabled        = COALESCE($14, badge_enabled),
				heatmaps_enabled     = COALESCE($15, heatmaps_enabled),
				updated_at           = now()
			WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL`,
			sc.SiteID, sc.OrgID, in.Name, in.Timezone, in.Currency, in.IdentityMode, in.FirstPartyTTLDays,
			in.KThreshold, in.RawRetentionDays, in.AggRetentionMonths, in.RespectGPC, in.VitalsEnabled, in.AIEnabled,
			in.BadgeEnabled, in.HeatmapsEnabled)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return httpx.ErrNotFound
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "site.settings_update",
			TargetType: "site", TargetID: sc.SiteID.String(), Metadata: map[string]any{"changes": in}})
	})
	if err != nil {
		return Site{}, err
	}
	return s.Get(ctx, sc)
}

func (s *Service) AddDomain(ctx context.Context, sc tenant.Scope, raw string) (Site, error) {
	host, err := NormalizeHostname(raw)
	if err != nil {
		return Site{}, httpx.Invalid(map[string]string{"domain": err.Error()})
	}
	err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM site_domains WHERE site_id = $1`, sc.SiteID).Scan(&n); err != nil {
			return err
		}
		if n >= maxDomainsPerSite {
			return httpx.Invalid(map[string]string{"domain": fmt.Sprintf("A site can have at most %d domains.", maxDomainsPerSite)})
		}
		_, err := tx.Exec(ctx, `INSERT INTO site_domains (site_id, organization_id, hostname) VALUES ($1, $2, $3)`, sc.SiteID, sc.OrgID, host)
		if db.IsUniqueViolation(err, "") {
			return errDomainTaken()
		}
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "site.domain_add",
			TargetType: "site", TargetID: sc.SiteID.String(), Metadata: map[string]any{"domain": host}})
	})
	if err != nil {
		return Site{}, err
	}
	return s.Get(ctx, sc)
}

var errLastDomain = httpx.NewError(http.StatusConflict, "last_domain", "A site needs at least one domain.")

func (s *Service) RemoveDomain(ctx context.Context, sc tenant.Scope, raw string) (Site, error) {
	host, err := NormalizeHostname(raw)
	if err != nil {
		return Site{}, httpx.ErrNotFound
	}
	err = db.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		// Lock the site's domains so two concurrent removals can't delete the last one.
		rows, err := tx.Query(ctx, `SELECT hostname FROM site_domains WHERE site_id = $1 AND organization_id = $2 FOR UPDATE`, sc.SiteID, sc.OrgID)
		if err != nil {
			return err
		}
		hosts, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			return err
		}
		found := false
		for _, h := range hosts {
			found = found || h == host
		}
		if !found {
			return httpx.ErrNotFound
		}
		if len(hosts) == 1 {
			return errLastDomain
		}
		if _, err := tx.Exec(ctx, `DELETE FROM site_domains WHERE site_id = $1 AND hostname = $2`, sc.SiteID, host); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{OrgID: sc.OrgID, ActorID: sc.UserID, Action: "site.domain_remove",
			TargetType: "site", TargetID: sc.SiteID.String(), Metadata: map[string]any{"domain": host}})
	})
	if err != nil {
		return Site{}, err
	}
	return s.Get(ctx, sc)
}
