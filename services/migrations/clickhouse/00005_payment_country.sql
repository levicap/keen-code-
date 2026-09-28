-- +goose Up
-- Country of the payment (billing address country, else the card's issuing
-- country), as a two-letter code. Nothing else from the address is stored.
-- Used only in aggregate: visit country -> payment country routes.
-- +goose StatementBegin
ALTER TABLE revenue_events ADD COLUMN IF NOT EXISTS payment_country LowCardinality(String) DEFAULT '' AFTER currency;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE revenue_events DROP COLUMN IF EXISTS payment_country;
-- +goose StatementEnd
