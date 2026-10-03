-- +goose Up

-- Heatmaps: an opt-in per site, like Core Web Vitals. When off, the
-- collector drops click reports.
ALTER TABLE sites ADD COLUMN heatmaps_enabled boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE sites DROP COLUMN heatmaps_enabled;
