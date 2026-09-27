-- +goose Up

-- Organizations being deleted are hidden immediately; the deletion job
-- removes them once every store has been purged.
ALTER TABLE organizations ADD COLUMN deleted_at timestamptz;

-- Deletion requests and their progress. Each step is idempotent, so a failed
-- request can be retried from the start. Rows keep only identifiers and
-- timestamps and have no foreign keys: they are the record that a deletion
-- happened after the organization or site itself is gone.
CREATE TABLE deletion_requests (
    id              uuid PRIMARY KEY,
    organization_id uuid NOT NULL,
    site_id         uuid,
    scope           text NOT NULL CHECK (scope IN ('site_data', 'site', 'org')),
    requested_by    uuid,
    status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'failed')),
    steps_done      text[] NOT NULL DEFAULT '{}',
    last_error      text NOT NULL DEFAULT '',
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    completed_at    timestamptz,
    CHECK ((scope = 'org') = (site_id IS NULL))
);
CREATE INDEX deletion_requests_org_idx ON deletion_requests (organization_id, created_at DESC);

-- Data exports: a zip in object storage, downloadable by admins for 7 days.
CREATE TABLE exports (
    id              uuid PRIMARY KEY,
    site_id         uuid NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
    organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    requested_by    uuid REFERENCES users (id) ON DELETE SET NULL,
    status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'ready', 'failed', 'expired')),
    object_key      text NOT NULL DEFAULT '',
    size_bytes      bigint NOT NULL DEFAULT 0,
    error           text NOT NULL DEFAULT '',
    created_at      timestamptz NOT NULL DEFAULT now(),
    completed_at    timestamptz,
    expires_at      timestamptz
);
CREATE INDEX exports_site_idx ON exports (site_id, created_at DESC);

-- Site-scoped API keys for server-side event ingestion. Only an HMAC of the
-- key (peppered with a key derived from the master key) is stored.
CREATE TABLE api_keys (
    id              uuid PRIMARY KEY,
    site_id         uuid NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
    organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    name            text NOT NULL,
    prefix          text NOT NULL,
    key_hash        bytea NOT NULL,
    created_by      uuid REFERENCES users (id) ON DELETE SET NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    last_used_at    timestamptz,
    revoked_at      timestamptz
);
CREATE UNIQUE INDEX api_keys_hash_key ON api_keys (key_hash);
CREATE INDEX api_keys_site_idx ON api_keys (site_id);

-- Collectors cache active keys; reload them when keys change.
CREATE TRIGGER api_keys_notify AFTER INSERT OR UPDATE OR DELETE ON api_keys
    FOR EACH STATEMENT EXECUTE FUNCTION notify_site_change();

-- +goose Down
DROP TRIGGER api_keys_notify ON api_keys;
DROP TABLE api_keys;
DROP TABLE exports;
DROP TABLE deletion_requests;
ALTER TABLE organizations DROP COLUMN deleted_at;
