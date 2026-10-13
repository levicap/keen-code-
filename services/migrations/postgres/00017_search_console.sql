-- +goose Up

-- Google Search Console: one read-only grant per site. The refresh token is
-- encrypted with the master key (secretbox), like Stripe keys.
CREATE TABLE search_console_connections (
    site_id                  uuid PRIMARY KEY REFERENCES sites (id) ON DELETE CASCADE,
    organization_id          uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    property                 text NOT NULL DEFAULT '', -- e.g. sc-domain:example.com; '' until chosen
    refresh_token_ciphertext bytea NOT NULL,
    connected_by             uuid REFERENCES users (id) ON DELETE SET NULL,
    created_at               timestamptz NOT NULL DEFAULT now(),
    updated_at               timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE search_console_connections;
