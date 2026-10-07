// Package config loads service configuration from KEEN_* environment variables.
package config

import (
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Env string // "dev" or "prod"

	APIAddr       string // listen address of the API service
	CollectorAddr string // listen address of the collector

	// GeoIPPath points to a MaxMind-format city database; empty disables geolocation.
	GeoIPPath string
	// ASNPath points to a MaxMind-format ASN database (e.g. DB-IP "IP to ASN
	// Lite"); it lets the collector drop traffic from data centers. Empty
	// disables that filter.
	ASNPath     string
	MetricsAddr string // internal-only Prometheus listener; empty disables it

	PostgresURL   string
	ClickHouseURL string

	// AppOrigin is the dashboard origin (Netlify in prod). It is the only origin
	// allowed to make credentialed requests to the API.
	AppOrigin string

	// PlatformAdmins are the emails (lowercase) allowed to see the
	// platform-wide admin stats (KEEN_PLATFORM_ADMINS, comma-separated).
	PlatformAdmins []string

	CookieDomain string
	CookieSecure bool
	SessionTTL   time.Duration

	// TrustProxy makes services read the client address from X-Forwarded-For
	// (set by Caddy). Only enable when the service is not directly reachable.
	TrustProxy bool

	// MasterKey encrypts secrets at rest (site keys, Stripe keys). 32 bytes.
	MasterKey []byte

	// PublicAPIURL is where Stripe sends webhooks (e.g. https://api.keenanalytics.example).
	PublicAPIURL string
	// StripeAPIURL overrides the Stripe API base URL (tests and local fakes only).
	StripeAPIURL string

	// ObjectStoreURL is where exports are stored: s3://… or file://…
	ObjectStoreURL string

	SMTPURL  string // e.g. smtp://user:pass@host:587; empty logs emails instead
	MailFrom string

	// Sign in with Google: an OAuth client from Google Cloud Console. Both
	// empty disables it. The redirect URI to register is
	// PublicAPIURL + "/api/v1/auth/google/callback".
	GoogleClientID     string
	GoogleClientSecret string

	// Billing through Keen Analytics' own Stripe account. Empty key: billing
	// is off and every workspace is unlimited (self-hosting, development).
	BillingStripeKey     string
	BillingWebhookSecret string
	// BillingPrices maps "<plan>_<month|year>_<eur|usd>" to Stripe price IDs,
	// from KEEN_PRICE_<PLAN>_<INTERVAL>_<CURRENCY> variables.
	BillingPrices map[string]string

	// AnthropicAPIKey enables the AI analyst; empty disables it.
	AnthropicAPIKey string
	AIModel         string
	// AIDailyLimit caps analyst questions per organization per 24 hours.
	AIDailyLimit int
}

func (c Config) IsProd() bool { return c.Env == "prod" }

// Load reads the environment. Missing required values are reported together.
func Load() (Config, error) {
	var errs []string
	c := Config{
		Env:             get("KEEN_ENV", "dev"),
		APIAddr:         get("KEEN_API_ADDR", ":8080"),
		CollectorAddr:   get("KEEN_COLLECTOR_ADDR", ":8081"),
		GeoIPPath:       get("KEEN_GEOIP_PATH", ""),
		ASNPath:         get("KEEN_ASN_PATH", ""),
		MetricsAddr:     getAllowEmpty("KEEN_METRICS_ADDR", "127.0.0.1:9464"),
		PostgresURL:     get("KEEN_PG_URL", "postgres://keen:keen@localhost:5432/keen?sslmode=disable"),
		ClickHouseURL:   get("KEEN_CH_URL", "clickhouse://keen:keen@localhost:9000/keen"),
		AppOrigin:       strings.TrimRight(get("KEEN_APP_ORIGIN", "http://localhost:3000"), "/"),
		CookieDomain:    get("KEEN_COOKIE_DOMAIN", ""),
		PublicAPIURL:    strings.TrimRight(get("KEEN_PUBLIC_API_URL", "http://localhost:8080"), "/"),
		StripeAPIURL:    get("KEEN_STRIPE_API_URL", "https://api.stripe.com"),
		SMTPURL:         get("KEEN_SMTP_URL", "smtp://localhost:1025"),
		MailFrom:        get("KEEN_MAIL_FROM", "Keen Analytics <no-reply@keenanalytics.example>"),
		ObjectStoreURL:  get("KEEN_OBJECT_STORE", "file://"+filepath.ToSlash(filepath.Join(os.TempDir(), "keen-objects"))),
		AnthropicAPIKey: os.Getenv("ANTHROPIC_API_KEY"),
		AIModel:         get("KEEN_AI_MODEL", "claude-opus-5"),

		BillingStripeKey:     os.Getenv("KEEN_BILLING_STRIPE_KEY"),
		BillingWebhookSecret: os.Getenv("KEEN_BILLING_WEBHOOK_SECRET"),
		BillingPrices:        billingPrices(),

		PlatformAdmins:     emailList(os.Getenv("KEEN_PLATFORM_ADMINS")),
		GoogleClientID:     os.Getenv("KEEN_GOOGLE_CLIENT_ID"),
		GoogleClientSecret: os.Getenv("KEEN_GOOGLE_CLIENT_SECRET"),
	}
	if c.Env != "dev" && c.Env != "prod" && c.Env != "test" {
		errs = append(errs, "KEEN_ENV must be dev, test or prod")
	}

	secure, err := strconv.ParseBool(get("KEEN_COOKIE_SECURE", strconv.FormatBool(c.Env == "prod")))
	if err != nil {
		errs = append(errs, "KEEN_COOKIE_SECURE must be a boolean")
	}
	c.CookieSecure = secure

	trust, err := strconv.ParseBool(get("KEEN_TRUST_PROXY", "false"))
	if err != nil {
		errs = append(errs, "KEEN_TRUST_PROXY must be a boolean")
	}
	c.TrustProxy = trust

	ttl, err := time.ParseDuration(get("KEEN_SESSION_TTL", "720h"))
	if err != nil || ttl <= 0 {
		errs = append(errs, "KEEN_SESSION_TTL must be a positive duration")
	}
	c.SessionTTL = ttl

	limit, err := strconv.Atoi(get("KEEN_AI_DAILY_LIMIT", "200"))
	if err != nil || limit < 0 {
		errs = append(errs, "KEEN_AI_DAILY_LIMIT must be a non-negative integer")
	}
	c.AIDailyLimit = limit

	mk := os.Getenv("KEEN_MASTER_KEY")
	switch {
	case mk == "" && c.Env != "prod":
		// Deterministic dev-only key so local data survives restarts. Never used in prod.
		c.MasterKey = []byte("keen-dev-master-key-32-bytes!!!!")
	case mk == "":
		errs = append(errs, "KEEN_MASTER_KEY is required in prod (base64, 32 bytes)")
	default:
		key, err := base64.StdEncoding.DecodeString(mk)
		if err != nil || len(key) != 32 {
			errs = append(errs, "KEEN_MASTER_KEY must be base64 encoding of exactly 32 bytes")
		}
		c.MasterKey = key
	}

	if c.IsProd() && os.Getenv("KEEN_OBJECT_STORE") == "" {
		errs = append(errs, "KEEN_OBJECT_STORE is required in prod (s3://ACCESS:SECRET@host/bucket)")
	}
	if (c.GoogleClientID == "") != (c.GoogleClientSecret == "") {
		errs = append(errs, "KEEN_GOOGLE_CLIENT_ID and KEEN_GOOGLE_CLIENT_SECRET must be set together")
	}
	if c.IsProd() && !c.CookieSecure {
		errs = append(errs, "KEEN_COOKIE_SECURE must be true in prod")
	}
	if len(errs) > 0 {
		return Config{}, fmt.Errorf("invalid configuration:\n  - %s", strings.Join(errs, "\n  - "))
	}
	return c, nil
}

func getAllowEmpty(key, def string) string {
	if v, ok := os.LookupEnv(key); ok {
		return v
	}
	return def
}

func emailList(s string) []string {
	var out []string
	for _, e := range strings.Split(s, ",") {
		if e = strings.ToLower(strings.TrimSpace(e)); e != "" {
			out = append(out, e)
		}
	}
	return out
}

func get(key, def string) string {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		return v
	}
	return def
}

func billingPrices() map[string]string {
	out := map[string]string{}
	for _, kv := range os.Environ() {
		k, v, ok := strings.Cut(kv, "=")
		name, isPrice := strings.CutPrefix(k, "KEEN_PRICE_")
		if !ok || !isPrice || v == "" {
			continue
		}
		parts := strings.Split(strings.ToLower(name), "_")
		if len(parts) == 3 && (parts[1] == "month" || parts[1] == "year") && (parts[2] == "eur" || parts[2] == "usd") {
			out[strings.Join(parts, "_")] = v
		}
	}
	return out
}
