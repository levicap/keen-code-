-- +goose Up

-- A site owner may turn off small-group hiding (minimum group size 1). New
-- sites still default to 5; the dashboard warns before allowing 1.
ALTER TABLE sites DROP CONSTRAINT IF EXISTS sites_k_threshold_check;
ALTER TABLE sites ADD CONSTRAINT sites_k_threshold_check CHECK (k_threshold BETWEEN 1 AND 1000);

-- +goose Down
UPDATE sites SET k_threshold = 2 WHERE k_threshold < 2;
ALTER TABLE sites DROP CONSTRAINT IF EXISTS sites_k_threshold_check;
ALTER TABLE sites ADD CONSTRAINT sites_k_threshold_check CHECK (k_threshold BETWEEN 2 AND 1000);
