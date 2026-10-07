-- +goose Up
-- Keen Analytics records the land the IL code covers as Palestine (PS); the
-- collector does so from now on (geo.Canonical). This rewrites data stored
-- before that, so reports, filters and exports agree. IL subdivisions are
-- dropped: the PS country totals already include them.

-- +goose StatementBegin
ALTER TABLE events UPDATE country = 'PS', region = '' WHERE country = 'IL' SETTINGS mutations_sync = 1;
-- +goose StatementEnd
-- +goose StatementBegin
ALTER TABLE web_vitals UPDATE country = 'PS' WHERE country = 'IL' SETTINGS mutations_sync = 1;
-- +goose StatementEnd
-- +goose StatementBegin
ALTER TABLE customer_attribution UPDATE country = 'PS', region = '' WHERE country = 'IL' SETTINGS mutations_sync = 1;
-- +goose StatementEnd
-- +goose StatementBegin
ALTER TABLE revenue_events UPDATE payment_country = 'PS' WHERE payment_country = 'IL' SETTINGS mutations_sync = 1;
-- +goose StatementEnd

-- stats_hourly keys rows by value, which can't be updated: copy the country
-- rows under PS (aggregate states merge as usual), then remove the IL rows.
-- +goose StatementBegin
INSERT INTO stats_hourly (site_id, hour, dim, value, visitors, sessions, pageviews, events)
SELECT site_id, hour, dim, 'PS', visitors, sessions, pageviews, events
FROM stats_hourly WHERE dim = 'country' AND value = 'IL';
-- +goose StatementEnd
-- +goose StatementBegin
ALTER TABLE stats_hourly DELETE WHERE (dim = 'country' AND value = 'IL') OR (dim = 'region' AND startsWith(value, 'IL-'))
SETTINGS mutations_sync = 1;
-- +goose StatementEnd

-- +goose Down
-- Not reversible: the original codes aren't kept.
SELECT 1;
