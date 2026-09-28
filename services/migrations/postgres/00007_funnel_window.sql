-- +goose Up

-- Conversion window: how long a visitor has, from the first step, to complete
-- the funnel. 30 minutes, 1 hour, 24 hours or 7 days.
ALTER TABLE funnels ADD COLUMN window_seconds integer NOT NULL DEFAULT 86400
    CHECK (window_seconds IN (1800, 3600, 86400, 604800));

-- +goose Down
ALTER TABLE funnels DROP COLUMN window_seconds;
