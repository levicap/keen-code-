-- +goose Up

-- Date of birth given at sign-up, used to check that account holders are at
-- least 18. Deleted with the account. Accounts created with Google or by
-- invitation may not have one.
ALTER TABLE users ADD COLUMN birth_date date;
ALTER TABLE email_tokens ADD COLUMN birth_date date;

-- +goose Down
ALTER TABLE email_tokens DROP COLUMN birth_date;
ALTER TABLE users DROP COLUMN birth_date;
