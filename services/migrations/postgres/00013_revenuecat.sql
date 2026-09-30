-- +goose Up

-- One RevenueCat project per site. RevenueCat authenticates its webhooks
-- with a fixed Authorization header value, generated here and encrypted with
-- the master key (see internal/secretbox).
CREATE TABLE revenuecat_connections (
    site_id         uuid PRIMARY KEY REFERENCES sites (id) ON DELETE CASCADE,
    organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    secret_cipher   bytea NOT NULL,
    sandbox         boolean NOT NULL DEFAULT false, -- also record sandbox purchases (for testing)
    connected_by    uuid REFERENCES users (id) ON DELETE SET NULL,
    connected_at    timestamptz NOT NULL DEFAULT now(),
    last_event_at   timestamptz
);

-- Webhook idempotency: each RevenueCat event is processed once per site.
CREATE TABLE revenuecat_events_processed (
    site_id     uuid NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
    event_id    text NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (site_id, event_id)
);

-- +goose Down
DROP TABLE revenuecat_events_processed;
DROP TABLE revenuecat_connections;
