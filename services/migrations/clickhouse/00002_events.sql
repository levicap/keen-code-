-- +goose Up
-- One row per pageview or custom event.
--
-- visitor_id: 64-bit hash scoped to one site. In cookieless mode it is derived
--   from a salt that is destroyed after 48h, so it cannot be recomputed or
--   linked to anything outside this site and day.
-- session_id: random per session.
-- The session-entry dimensions (source ... os) are copied onto every event of
-- the session so breakdowns need no joins. `region` is an ISO 3166-2
-- subdivision code (e.g. DE-BY); nothing finer is ever stored.
-- +goose StatementBegin
CREATE TABLE events
(
    site_id         UUID,
    ts              DateTime64(6, 'UTC'),
    event_id        UUID,
    name            LowCardinality(String),
    visitor_id      UInt64,
    session_id      UInt64,
    pathname        String,
    props           Map(LowCardinality(String), String),
    source          LowCardinality(String),
    medium          LowCardinality(String),
    campaign        String,
    referrer_domain String,
    landing_page    String,
    country         LowCardinality(String),
    region          LowCardinality(String),
    device_type     LowCardinality(String),
    browser         LowCardinality(String),
    os              LowCardinality(String)
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(ts)
ORDER BY (site_id, toDate(ts), session_id, ts)
-- Backstop only: per-site retention (default 90 days) is enforced by the worker.
TTL toDateTime(ts) + INTERVAL 25 MONTH;
-- +goose StatementEnd

-- Hourly aggregates per dimension value, kept for the aggregate retention
-- period after raw events are deleted. dim = '' holds site totals.
-- +goose StatementBegin
CREATE TABLE stats_hourly
(
    site_id   UUID,
    hour      DateTime('UTC'),
    dim       LowCardinality(String),
    value     String,
    visitors  AggregateFunction(uniq, UInt64),
    sessions  AggregateFunction(uniq, UInt64),
    pageviews SimpleAggregateFunction(sum, UInt64),
    events    SimpleAggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMM(hour)
ORDER BY (site_id, dim, hour, value)
TTL hour + INTERVAL 25 MONTH;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE MATERIALIZED VIEW stats_hourly_mv TO stats_hourly AS
SELECT
    site_id,
    toStartOfHour(ts) AS hour,
    d.1 AS dim,
    d.2 AS value,
    uniqState(visitor_id) AS visitors,
    uniqState(session_id) AS sessions,
    toUInt64(countIf(name = 'pageview')) AS pageviews,
    toUInt64(count()) AS events
FROM events
ARRAY JOIN [
    ('', ''),
    ('source', source), ('medium', medium), ('campaign', campaign),
    ('referrer', referrer_domain), ('landing_page', landing_page), ('page', pathname),
    ('country', country), ('region', region),
    ('device', device_type), ('browser', browser), ('os', os)
] AS d
GROUP BY site_id, hour, dim, value;
-- +goose StatementEnd

-- +goose Down
DROP VIEW stats_hourly_mv;
DROP TABLE stats_hourly;
DROP TABLE events;
