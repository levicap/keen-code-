-- +goose Up

-- Live badge: an opt-in image a site can embed showing how many people are
-- on it right now.
ALTER TABLE sites ADD COLUMN badge_enabled boolean NOT NULL DEFAULT false;

-- Forecast Duel: each member's prediction for a site's week (Monday-based,
-- in the site's timezone).
CREATE TABLE forecasts (
    site_id       uuid NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
    week_start    date NOT NULL,
    user_id       uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    visitors      bigint NOT NULL CHECK (visitors >= 0),
    revenue_minor bigint CHECK (revenue_minor >= 0),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (site_id, week_start, user_id)
);

-- +goose Down
DROP TABLE forecasts;
ALTER TABLE sites DROP COLUMN badge_enabled;
