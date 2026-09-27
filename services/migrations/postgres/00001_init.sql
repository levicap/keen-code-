-- +goose Up
-- Application database. Analytics events never live here (see ClickHouse).
-- Every tenant-owned row carries organization_id; site-owned rows also carry site_id.

CREATE TABLE users (
    id                uuid PRIMARY KEY,
    -- Dashboard account email (a Keen Analytics customer, not a tracked visitor).
    -- Needed for sign-in, verification and password reset. Stored lowercased.
    email             text NOT NULL,
    name              text NOT NULL DEFAULT '',
    password_hash     text NOT NULL,
    email_verified_at timestamptz,
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (email);

-- Dashboard sign-in sessions. Only a SHA-256 of the cookie token is stored.
CREATE TABLE auth_sessions (
    id           uuid PRIMARY KEY,
    user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash   bytea NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    expires_at   timestamptz NOT NULL
);
CREATE UNIQUE INDEX auth_sessions_token_hash_key ON auth_sessions (token_hash);
CREATE INDEX auth_sessions_user_id_idx ON auth_sessions (user_id);

-- Single-use emailed tokens (hash only).
--   signup:         proves control of `email`; the password is chosen when the
--                   link is opened, so nobody can pre-register someone else's
--                   address with a password they know.
--   reset_password: resets the password of `user_id`.
CREATE TABLE email_tokens (
    token_hash  bytea PRIMARY KEY,
    purpose     text NOT NULL CHECK (purpose IN ('signup', 'reset_password')),
    email       text NOT NULL,
    user_id     uuid REFERENCES users (id) ON DELETE CASCADE,
    name        text NOT NULL DEFAULT '',
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CHECK ((purpose = 'reset_password') = (user_id IS NOT NULL))
);
CREATE INDEX email_tokens_user_id_idx ON email_tokens (user_id);
CREATE INDEX email_tokens_email_idx ON email_tokens (email);

CREATE TABLE organizations (
    id         uuid PRIMARY KEY,
    name       text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
    organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    user_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role            text NOT NULL CHECK (role IN ('owner', 'admin', 'viewer')),
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, user_id)
);
CREATE INDEX memberships_user_id_idx ON memberships (user_id);

CREATE TABLE invitations (
    id              uuid PRIMARY KEY,
    organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    email           text NOT NULL,
    role            text NOT NULL CHECK (role IN ('admin', 'viewer')),
    token_hash      bytea NOT NULL,
    invited_by      uuid REFERENCES users (id) ON DELETE SET NULL,
    expires_at      timestamptz NOT NULL,
    accepted_at     timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX invitations_token_hash_key ON invitations (token_hash);
CREATE INDEX invitations_org_idx ON invitations (organization_id);

CREATE TABLE sites (
    id                   uuid PRIMARY KEY,
    organization_id      uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    -- Opaque identifier used in the tracking snippet (data-site). Not secret.
    public_id            text NOT NULL,
    name                 text NOT NULL,
    timezone             text NOT NULL DEFAULT 'UTC',
    currency             text NOT NULL DEFAULT 'EUR',
    -- 'cookieless' (daily-rotating hash, default) or 'first_party' (opt-in localStorage id).
    identity_mode        text NOT NULL DEFAULT 'cookieless' CHECK (identity_mode IN ('cookieless', 'first_party')),
    first_party_ttl_days integer NOT NULL DEFAULT 30 CHECK (first_party_ttl_days BETWEEN 1 AND 395),
    -- Minimum group size before a segment's numbers are shown.
    k_threshold          integer NOT NULL DEFAULT 5 CHECK (k_threshold BETWEEN 2 AND 1000),
    raw_retention_days   integer NOT NULL DEFAULT 90 CHECK (raw_retention_days BETWEEN 1 AND 760),
    agg_retention_months integer NOT NULL DEFAULT 24 CHECK (agg_retention_months BETWEEN 1 AND 25),
    respect_gpc          boolean NOT NULL DEFAULT false,
    vitals_enabled       boolean NOT NULL DEFAULT true,
    ai_enabled           boolean NOT NULL DEFAULT true,
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now(),
    deleted_at           timestamptz
);
CREATE UNIQUE INDEX sites_public_id_key ON sites (public_id);
CREATE INDEX sites_org_idx ON sites (organization_id) WHERE deleted_at IS NULL;

-- Hostnames allowed to send events for a site. A hostname belongs to one site.
CREATE TABLE site_domains (
    site_id         uuid NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
    organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    hostname        text NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (site_id, hostname)
);
CREATE UNIQUE INDEX site_domains_hostname_key ON site_domains (hostname);

-- Per-site HMAC key (encrypted with the master key). Used to scope identifiers
-- (first-party visitor ids, Stripe customer refs, attribution tokens) to one site.
CREATE TABLE site_keys (
    site_id         uuid PRIMARY KEY REFERENCES sites (id) ON DELETE CASCADE,
    organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    key_ciphertext  bytea NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now()
);

-- Security-relevant actions. Never stores IP addresses or request bodies.
CREATE TABLE audit_log (
    id              bigserial PRIMARY KEY,
    organization_id uuid REFERENCES organizations (id) ON DELETE CASCADE,
    actor_user_id   uuid REFERENCES users (id) ON DELETE SET NULL,
    action          text NOT NULL,
    target_type     text NOT NULL DEFAULT '',
    target_id       text NOT NULL DEFAULT '',
    metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_org_created_idx ON audit_log (organization_id, created_at DESC);

-- +goose Down
DROP TABLE audit_log;
DROP TABLE site_keys;
DROP TABLE site_domains;
DROP TABLE sites;
DROP TABLE invitations;
DROP TABLE memberships;
DROP TABLE organizations;
DROP TABLE email_tokens;
DROP TABLE auth_sessions;
DROP TABLE users;
