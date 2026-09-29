-- +goose Up

-- Scroll depth goals: reached when a visitor scrolls at least depth percent
-- of a page (match is the page path or pattern; empty means any page).
ALTER TABLE goals DROP CONSTRAINT IF EXISTS goals_kind_check;
ALTER TABLE goals ADD CONSTRAINT goals_kind_check CHECK (kind IN ('event', 'page', 'scroll'));
ALTER TABLE goals ADD COLUMN depth integer NOT NULL DEFAULT 0 CHECK (depth BETWEEN 0 AND 100);

-- +goose Down
DELETE FROM goals WHERE kind = 'scroll';
ALTER TABLE goals DROP COLUMN depth;
ALTER TABLE goals DROP CONSTRAINT IF EXISTS goals_kind_check;
ALTER TABLE goals ADD CONSTRAINT goals_kind_check CHECK (kind IN ('event', 'page'));
