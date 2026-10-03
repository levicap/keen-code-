# Keen Analytics

Privacy-first revenue analytics: understand where your customers come from and what generates
revenue — without tracking people across the web.

> Measure websites, not people.

## Repository layout

| Path | What |
| --- | --- |
| `services/` | Go module: `cmd/api` (dashboard API), `cmd/collector` (event ingestion), `cmd/worker` (Stripe processing, attribution, insights, exports, deletion, retention), `cmd/seed` (dev data), `cmd/migrate` |
| `services/migrations/` | PostgreSQL and ClickHouse migrations (goose, embedded in the binaries) |
| `apps/web/` | Next.js 16 dashboard (TypeScript, Tailwind CSS v4), deployed to Netlify |
| `tracker/` | Tracking scripts built into the collector: `a.js` (cookieless) and `a.p.js` (first-party mode), about 1.2–1.3 KB gzipped, the only tag a site installs. They load the optional add-ons `v.js` (Core Web Vitals) and `h.js` (heatmaps) themselves when the site turns them on |
| `tools/` | Generators for the coarse-geography tables (Natural Earth) and the self-hosted OpenStreetMap basemap |
| `deploy/` | Docker Compose for local dependencies and production (Caddy, encrypted backups), env template |
| `docs/` | [Architecture](docs/architecture.md), [privacy inventory](docs/privacy.md), [data deletion](docs/data-deletion.md), [threat model](docs/threat-model.md), [deployment](docs/deploy.md), [server-side events](docs/server-side-events.md) |

## Local development

Requirements: Go 1.26+ (Go downloads the toolchain automatically via `GOTOOLCHAIN=auto`),
Node 24, pnpm, Docker.

```sh
pnpm install
pnpm db:up          # Postgres 17, ClickHouse 25.8, SeaweedFS (S3), Mailpit (email UI at http://localhost:8025)
pnpm migrate        # apply PostgreSQL + ClickHouse migrations
pnpm api            # API on http://localhost:8080
pnpm collector      # event collector on http://localhost:8081 (also serves /js/a.js)
pnpm worker         # background jobs (Stripe events, attribution, insights, exports, deletion, retention)
pnpm web            # dashboard on http://localhost:3000
```

Sign up at http://localhost:3000/signup — the confirmation email lands in Mailpit.

Configuration is read from `KEEN_*` environment variables; see `deploy/.env.example`.
Exports go to a local temporary directory by default; to use the dev S3 service, start the API
and worker with
`KEEN_OBJECT_STORE='s3://keen:keen-dev-secret@localhost:8333/keen?insecure=true&create=true'`.

### AI analyst (optional)

Set `ANTHROPIC_API_KEY` for the API to enable the **Ask AI** tab (model: `KEEN_AI_MODEL`,
default `claude-opus-5`; per-organization cap: `KEEN_AI_DAILY_LIMIT`, default 200 questions per
24 hours). Without a key the tab explains that the analyst isn't configured, and everything else
works. **Insights** don't need a key: they are computed by deterministic rules in the worker.

### Geolocation and the globe (optional, recommended)

- **GeoIP:** put a MaxMind-format city database in `deploy/data/` — for example DB-IP
  "IP to City Lite" (CC BY 4.0, no account needed) — and start the collector with
  `KEEN_GEOIP_PATH=../deploy/data/dbip-city-lite.mmdb`. Only country and subdivision are
  derived; without a database, locations are recorded as unknown.
- **Basemap:** `pnpm basemap` (requires `go install github.com/protomaps/go-pmtiles@latest`)
  extracts a ~15 MB zoom 0–5 OpenStreetMap basemap into `apps/web/public/basemap/`. The globe
  loads it from the dashboard's own origin, so no third-party map service is contacted. In
  production, host the file on object storage/CDN and set `NEXT_PUBLIC_BASEMAP_URL`.

### Demo data

```sh
pnpm seed:history -site <public site id> -days 60      # past traffic, revenue and web vitals, straight into ClickHouse
KEEN_TRUST_PROXY=true pnpm collector                # in another terminal, for live mode
pnpm seed:live -site <public site id> -rate 3          # live visitors through the collector
```

The public site ID is the `data-site` value in the site's install snippet. Seeding refuses to
run when `KEEN_ENV=prod`.

## Docker

```sh
docker compose up --build        # whole stack: dashboard :3000, API :8080, collector :8081, Mailpit :8025, S3
```

- `services/Dockerfile` builds one image with every Go binary (`api`, `collector`, `worker`,
  `migrate`, `seed`); the compose file picks one per container. `migrate` runs once before the
  others start.
- `apps/web/Dockerfile` builds the dashboard as a standalone Next.js server (build context: repo
  root). `NEXT_PUBLIC_*` URLs are compiled in, so pass them as build args.
- GeoIP: put the database in `deploy/data/` and start with
  `KEEN_GEOIP_PATH=/data/dbip-city-lite.mmdb docker compose up`.
- Globe basemap: run `pnpm basemap` before building the web image so it is included.
- The defaults are for local use. For production use `deploy/docker-compose.prod.yml` (Caddy with
  automatic TLS, hardened containers, nightly encrypted backups); see [docs/deploy.md](docs/deploy.md).

## Tests

```sh
pnpm test:go                # unit tests, including repository-wide privacy guards
pnpm test:go:integration    # API, collector, analyst tools and insights against Postgres and ClickHouse, incl. the cross-tenant suite
pnpm tracker:test           # tracker size budget (1.5 KB gzipped) and forbidden-API checks
pnpm lint:web && pnpm build:web
```

The integration suite creates and drops throwaway Postgres and ClickHouse databases per test,
so it is safe to run against the dev containers. Set
`KEEN_TEST_S3_URL='s3://keen:keen-dev-secret@localhost:8333/keen-test?insecure=true&create=true'`
to run the export and deletion tests against S3 instead of a temporary directory. The analyst tests use a scripted model and don't
call the Anthropic API.
