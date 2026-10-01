-- +goose Up

-- Milestone Quest: badges a site has earned. Once earned a badge stays, even
-- if the numbers behind it later drop.
CREATE TABLE site_milestones (
    site_id   uuid NOT NULL REFERENCES sites (id) ON DELETE CASCADE,
    key       text NOT NULL,
    earned_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (site_id, key)
);

-- +goose Down
DROP TABLE site_milestones;
