-- +goose Up

-- Sign-up details: an optional company name (also used to name the personal
-- workspace) and when the person accepted the Terms and Privacy Policy.
ALTER TABLE users
    ADD COLUMN company           text NOT NULL DEFAULT '',
    ADD COLUMN terms_accepted_at timestamptz,
    -- Google account ID ("sub") for Sign in with Google. Never the Google
    -- profile itself: only this stable identifier, the email and the name.
    ADD COLUMN google_sub        text;
CREATE UNIQUE INDEX users_google_sub_key ON users (google_sub) WHERE google_sub IS NOT NULL;

-- Accounts created with Google have no password until they set one through
-- "Forgot password"; an empty hash never matches at login.
COMMENT ON COLUMN users.password_hash IS 'argon2id PHC string, or empty for accounts without a password';

ALTER TABLE email_tokens
    ADD COLUMN company           text NOT NULL DEFAULT '',
    ADD COLUMN terms_accepted_at timestamptz;

-- +goose Down
ALTER TABLE email_tokens DROP COLUMN terms_accepted_at, DROP COLUMN company;
DROP INDEX users_google_sub_key;
ALTER TABLE users DROP COLUMN google_sub, DROP COLUMN terms_accepted_at, DROP COLUMN company;
