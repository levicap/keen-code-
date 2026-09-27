# Deploying Keen Analytics

Keen Analytics runs on a single host with Docker Compose: `deploy/docker-compose.prod.yml`.

- **Caddy** terminates TLS for the API and collector domains, with automatic certificates.
- **Services:** the API, collector and worker.
- **Databases:** Postgres and ClickHouse. They are not published outside the Docker network.
- **backup** takes encrypted nightly backups.
- **The dashboard** is a Next.js app. Deploy it to Netlify (`apps/web/netlify.toml`), or run it on
  the same host with the `dashboard` profile.

## Requirements

- A Linux host with Docker 27+, ports 80 and 443 open, and about 4 GB of RAM for small and medium
  sites.
- DNS records for two names pointing at the host, e.g. `api.example.com` and `c.example.com`
  (the collector serves the tracking script and receives events).
- S3-compatible object storage:
  - one bucket for exports (`KEEN_OBJECT_STORE`);
  - a separate bucket, or at least separate credentials, for backups.

  Any S3 API works: AWS S3, Backblaze B2, Scaleway, Hetzner, or self-hosted SeaweedFS.
- An SMTP account for account emails.
- Optionally, an Anthropic API key for the AI analyst.

## First deployment

```sh
cp deploy/.env.example deploy/.env
$EDITOR deploy/.env     # fill in every production value (see the comments in the file)
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build
```

- `migrate` runs first and applies the Postgres and ClickHouse migrations; the other services
  wait for it.
- `KEEN_ENV=prod` makes the services refuse to start without:
  - a 32-byte `KEEN_MASTER_KEY`;
  - secure cookies;
  - an object store.
- **Keep the master key and the backup passphrase somewhere other than this server.** The master
  key encrypts stored secrets (Stripe keys, per-site keys); the passphrase is needed to restore
  backups.

Deploy the dashboard with these settings:
- `NEXT_PUBLIC_API_URL=https://<API_DOMAIN>`
- `NEXT_PUBLIC_COLLECTOR_URL=https://<COLLECTOR_DOMAIN>`
- `KEEN_APP_ORIGIN` set to the dashboard's origin. It is the only origin allowed to call the API
  with credentials.

For the globe basemap, run `pnpm basemap` before building the dashboard, or host the `.pmtiles`
file and set `NEXT_PUBLIC_BASEMAP_URL`.

Geolocation is optional: put a MaxMind-format city database (e.g. DB-IP City Lite) in
`deploy/data/` and set `KEEN_GEOIP_PATH=/data/<file>.mmdb`.

## Hardening built in

- **Containers:** the Go services run as a non-root user with read-only root filesystems and
  `no-new-privileges`. `/tmp` is a tmpfs, used for assembling exports.
- **Edge headers:** Caddy adds HSTS, `nosniff` and a strict referrer policy. The API also gets
  `default-src 'none'` CSP and `X-Frame-Options: DENY`.
- **Dashboard headers:** CSP, frame blocking, COOP and a permissions policy, set in
  `next.config.ts`.
- **No access logs:** Caddy access logging stays off, because it would record visitor IP
  addresses.
- **Metrics:** Prometheus metrics are served on `:9464` inside the Docker network only.

## Backups

The `backup` service runs every day at `BACKUP_AT` (UTC) and writes to `BACKUP_S3_BUCKET`:
- `backups/postgres/<timestamp>.dump.enc`: a `pg_dump`, encrypted with AES-256 (openssl, PBKDF2)
  before it leaves the host;
- `backups/clickhouse/<timestamp>.zip`: a ClickHouse native backup, written by ClickHouse
  directly to S3 as a password-protected archive.

Backups older than 30 days are deleted by the job. As a second guard, also add a lifecycle rule
on the bucket that expires objects under `backups/` after 30 days.

Run a backup now:

```sh
docker compose -f deploy/docker-compose.prod.yml exec backup backup.sh
```

### Restore

Stop the application services, then restore from a timestamp printed by `backup.sh` or listed
in the bucket:

```sh
docker compose -f deploy/docker-compose.prod.yml stop api collector worker
docker compose -f deploy/docker-compose.prod.yml exec backup restore.sh postgres 20260926T031700Z
# ClickHouse restores into a database that must not exist: drop (or rename) the damaged one first
docker compose -f deploy/docker-compose.prod.yml exec clickhouse clickhouse-client --user secrito --password "$CLICKHOUSE_PASSWORD" -q "DROP DATABASE secrito"
docker compose -f deploy/docker-compose.prod.yml exec backup restore.sh clickhouse 20260926T031700Z
docker compose -f deploy/docker-compose.prod.yml start api collector worker
```

`restore.sh <kind> <timestamp> <database>` restores into another database instead, which is
useful for testing. The backup and restore scripts are tested against the dev stack: the restored
row counts matched the source, and a wrong passphrase was rejected.

## Upgrades

```sh
git pull
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build
```

Migrations run automatically before the new services start. Take a backup first.

## Monitoring

- **Health endpoints:** `GET /healthz` on the API and collector for liveness, and `GET /readyz`
  on the API (checks Postgres).
- **Metrics to watch:**
  - collector `keen_collector_dropped_events_total{reason}` and
    `keen_collector_flush_errors_total`;
  - River job failures in the worker logs;
  - failed deletions, shown in Organization settings and `deletion_requests.last_error`.
