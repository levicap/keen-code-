-- +goose Up
-- Separate minute-level request counts, without visitor identifiers or raw headers.
-- +goose StatementBegin
CREATE TABLE bot_requests
(
    site_id UUID,
    ts DateTime('UTC'),
    pathname String,
    crawler LowCardinality(String),
    category LowCardinality(String),
    verified UInt8,
    requests UInt64
)
ENGINE = SummingMergeTree(requests)
PARTITION BY toYYYYMM(ts)
ORDER BY (site_id, ts, crawler, category, verified, pathname)
TTL ts + INTERVAL 25 MONTH;
-- +goose StatementEnd

-- +goose Down
DROP TABLE bot_requests;
