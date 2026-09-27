-- +goose Up
-- Revenue from Stripe, isolated from visitor data: rows are keyed by
-- customer_ref (an HMAC of the Stripe customer ID under the site key) and
-- joined to traffic only through customer_attribution. No names, emails or
-- raw Stripe customer IDs are stored.

-- Payments (positive) and refunds (negative), in the settlement currency.
-- A refund row holds the charge's cumulative refunded amount; the highest
-- version wins.
-- +goose StatementBegin
CREATE TABLE revenue_events
(
    site_id          UUID,
    ts               DateTime64(3, 'UTC'),
    stripe_object_id String,
    type             LowCardinality(String),
    amount_minor     Int64,
    currency         LowCardinality(String),
    customer_ref     String,
    subscription_ref String,
    product_id       String,
    product_name     String,
    version          UInt64
)
ENGINE = ReplacingMergeTree(version)
ORDER BY (site_id, stripe_object_id);
-- +goose StatementEnd

-- First touch per customer: the session that first brought them.
-- +goose StatementBegin
CREATE TABLE customer_attribution
(
    site_id         UUID,
    customer_ref    String,
    session_id      UInt64,
    visitor_id      UInt64,
    touched_at      DateTime64(6, 'UTC'),
    source          LowCardinality(String),
    medium          LowCardinality(String),
    campaign        String,
    referrer_domain String,
    landing_page    String,
    country         LowCardinality(String),
    region          LowCardinality(String),
    device_type     LowCardinality(String),
    model           LowCardinality(String),
    version         UInt64
)
ENGINE = ReplacingMergeTree(version)
ORDER BY (site_id, customer_ref);
-- +goose StatementEnd

-- Latest known state of each subscription (monthly-normalized amount).
-- +goose StatementBegin
CREATE TABLE subscriptions
(
    site_id          UUID,
    subscription_ref String,
    customer_ref     String,
    status           LowCardinality(String),
    mrr_minor        Int64,
    currency         LowCardinality(String),
    started_at       DateTime64(3, 'UTC'),
    ended_at         Nullable(DateTime64(3, 'UTC')),
    version          UInt64
)
ENGINE = ReplacingMergeTree(version)
ORDER BY (site_id, subscription_ref);
-- +goose StatementEnd

-- +goose Down
DROP TABLE subscriptions;
DROP TABLE customer_attribution;
DROP TABLE revenue_events;
