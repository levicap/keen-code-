-- +goose Up
ALTER TABLE api_keys ADD COLUMN scope text NOT NULL DEFAULT 'site'
    CHECK (scope IN ('site', 'crawler_ingest'));
CREATE TABLE crawler_connections (
    site_id uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
    key_hash bytea NOT NULL REFERENCES api_keys(key_hash) ON DELETE CASCADE,
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    last_runtime_at timestamptz,
    sdk_version text NOT NULL,
    PRIMARY KEY (site_id, key_hash)
);
-- +goose Down
DROP TABLE crawler_connections;
ALTER TABLE api_keys DROP COLUMN scope;
