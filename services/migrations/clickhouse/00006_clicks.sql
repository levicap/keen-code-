-- +goose Up
-- One row per click on sites that turned heatmaps on: where on the page it
-- landed (page pixels), the viewport width and the page height when it
-- happened. No element, text or selector is kept.
-- +goose StatementBegin
CREATE TABLE clicks
(
    site_id     UUID,
    ts          DateTime64(6, 'UTC'),
    session_id  UInt64,
    pathname    String,
    device_type LowCardinality(String),
    x           UInt32,
    y           UInt32,
    vw          UInt16,
    page_h      UInt32
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(ts)
ORDER BY (site_id, pathname, toDate(ts), ts)
-- Backstop only: per-site raw retention is enforced by the worker.
TTL toDateTime(ts) + INTERVAL 25 MONTH;
-- +goose StatementEnd

-- +goose Down
DROP TABLE clicks;
