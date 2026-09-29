-- +goose Up

-- Public dashboard: a read-only share link. share_token is a random secret
-- in the URL (NULL = not shared). Revenue is shown only if share_revenue.
ALTER TABLE sites
    ADD COLUMN share_token   text,
    ADD COLUMN share_revenue boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX sites_share_token_key ON sites (share_token) WHERE share_token IS NOT NULL;

-- +goose Down
DROP INDEX sites_share_token_key;
ALTER TABLE sites DROP COLUMN share_revenue, DROP COLUMN share_token;
