-- +goose Up

-- Daily random salts for cookieless visitor hashing. A salt is deleted two
-- days after its day ends, after which visitor hashes from that day can no
-- longer be recomputed from an IP address and user agent.
CREATE TABLE salts (
    day        date PRIMARY KEY,
    salt       bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Tell collectors to reload site configuration when sites, domains or keys change.
-- +goose StatementBegin
CREATE FUNCTION notify_site_change() RETURNS trigger AS $$
BEGIN
    PERFORM pg_notify('site_changes', '');
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd

CREATE TRIGGER sites_notify AFTER INSERT OR UPDATE OR DELETE ON sites
    FOR EACH STATEMENT EXECUTE FUNCTION notify_site_change();
CREATE TRIGGER site_domains_notify AFTER INSERT OR UPDATE OR DELETE ON site_domains
    FOR EACH STATEMENT EXECUTE FUNCTION notify_site_change();
CREATE TRIGGER site_keys_notify AFTER INSERT OR UPDATE OR DELETE ON site_keys
    FOR EACH STATEMENT EXECUTE FUNCTION notify_site_change();

-- +goose Down
DROP TRIGGER site_keys_notify ON site_keys;
DROP TRIGGER site_domains_notify ON site_domains;
DROP TRIGGER sites_notify ON sites;
DROP FUNCTION notify_site_change();
DROP TABLE salts;
