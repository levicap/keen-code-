-- +goose Up

-- Billing, per organization (the workspace that owns the sites). Only used
-- when billing is configured (KEEN_BILLING_STRIPE_KEY); self-hosted
-- installations stay unlimited.
ALTER TABLE organizations
    -- starter | growth | pro once subscribed; 'trial' before.
    ADD COLUMN plan                   text NOT NULL DEFAULT 'trial',
    ADD COLUMN trial_ends_at          timestamptz NOT NULL DEFAULT now() + interval '14 days',
    ADD COLUMN stripe_customer_id     text,
    ADD COLUMN stripe_subscription_id text,
    -- Stripe subscription status: active, trialing, past_due, canceled, unpaid…
    ADD COLUMN subscription_status    text,
    ADD COLUMN billing_interval       text,  -- month | year
    ADD COLUMN billing_currency       text,  -- eur | usd
    ADD COLUMN current_period_end     timestamptz;
CREATE UNIQUE INDEX organizations_stripe_customer_key ON organizations (stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;

-- Existing workspaces get a fresh 14-day trial from today.
UPDATE organizations SET trial_ends_at = now() + interval '14 days';

-- Webhook idempotency for our own billing events.
CREATE TABLE billing_events_processed (
    event_id     text PRIMARY KEY,
    processed_at timestamptz NOT NULL DEFAULT now()
);

-- Organizations changing plan or status must reach the collector quickly.
-- +goose StatementBegin
CREATE FUNCTION notify_org_billing() RETURNS trigger AS $$
BEGIN
    PERFORM pg_notify('site_changes', NEW.id::text);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd
CREATE TRIGGER organizations_billing_notify
    AFTER UPDATE OF plan, subscription_status, trial_ends_at ON organizations
    FOR EACH ROW EXECUTE FUNCTION notify_org_billing();

-- +goose Down
DROP TRIGGER organizations_billing_notify ON organizations;
DROP FUNCTION notify_org_billing();
DROP TABLE billing_events_processed;
DROP INDEX organizations_stripe_customer_key;
ALTER TABLE organizations
    DROP COLUMN current_period_end, DROP COLUMN billing_currency, DROP COLUMN billing_interval,
    DROP COLUMN subscription_status, DROP COLUMN stripe_subscription_id, DROP COLUMN stripe_customer_id,
    DROP COLUMN trial_ends_at, DROP COLUMN plan;
