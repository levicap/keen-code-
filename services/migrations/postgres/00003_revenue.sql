-- +goose Up

-- One Stripe account per site, connected with a restricted API key.
-- Both secrets are encrypted with the master key (see internal/secretbox).
CREATE TABLE stripe_connections (
    site_id               uuid PRIMARY KEY REFERENCES sites (id) ON DELETE CASCADE,
    organization_id       uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    key_ciphertext        bytea NOT NULL,
    key_hint              text NOT NULL,          -- e.g. "rk_live_…a1b2", for display only
    livemode              boolean NOT NULL,
    webhook_endpoint_id   text NOT NULL DEFAULT '', -- '' when the webhook was set up manually
    webhook_secret_cipher bytea NOT NULL,
    connected_by          uuid REFERENCES users (id) ON DELETE SET NULL,
    connected_at          timestamptz NOT NULL DEFAULT now(),
    last_event_at         timestamptz
);

-- Webhook idempotency: each Stripe event is processed once per site.
CREATE TABLE stripe_events_processed (
    site_id     uuid NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
    event_id    text NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (site_id, event_id)
);

-- First-touch attribution: which session first brought a paying customer.
-- customer_ref is HMAC(site key, Stripe customer or payment intent ID); the
-- raw Stripe ID is never stored.
CREATE TABLE attribution_links (
    site_id         uuid NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
    organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    customer_ref    text NOT NULL,
    session_id      bigint NOT NULL,
    visitor_id      bigint NOT NULL,
    touched_at      timestamptz NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (site_id, customer_ref)
);

-- Conversion goals: a custom event name or a page path (exact, or prefix with a trailing *).
CREATE TABLE goals (
    id              uuid PRIMARY KEY,
    site_id         uuid NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
    organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    name            text NOT NULL,
    kind            text NOT NULL CHECK (kind IN ('event', 'page')),
    match           text NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX goals_site_idx ON goals (site_id);

-- Funnels: ordered steps evaluated within a session.
CREATE TABLE funnels (
    id              uuid PRIMARY KEY,
    site_id         uuid NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
    organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    name            text NOT NULL,
    steps           jsonb NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX funnels_site_idx ON funnels (site_id);

-- +goose Down
DROP TABLE funnels;
DROP TABLE goals;
DROP TABLE attribution_links;
DROP TABLE stripe_events_processed;
DROP TABLE stripe_connections;
