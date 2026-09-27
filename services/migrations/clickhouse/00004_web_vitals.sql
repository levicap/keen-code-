-- +goose Up
-- One row per page load that reported Core Web Vitals. Metrics are in
-- milliseconds except CLS (unitless); NULL when the browser didn't report
-- one. session_id links a load to its session so performance can be compared
-- with conversion. No browser telemetry beyond these five numbers is kept.
-- +goose StatementBegin
CREATE TABLE web_vitals
(
    site_id     UUID,
    ts          DateTime64(6, 'UTC'),
    session_id  UInt64,
    pathname    String,
    device_type LowCardinality(String),
    country     LowCardinality(String),
    lcp         Nullable(Float32),
    inp         Nullable(Float32),
    cls         Nullable(Float32),
    fcp         Nullable(Float32),
    ttfb        Nullable(Float32)
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(ts)
ORDER BY (site_id, toDate(ts), pathname, ts)
-- Backstop only: per-site raw retention is enforced by the worker.
TTL toDateTime(ts) + INTERVAL 25 MONTH;
-- +goose StatementEnd

-- +goose Down
DROP TABLE web_vitals;
