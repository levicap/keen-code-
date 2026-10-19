# Backend performance and safe rollout

## Measured first release (19 October 2026)

- VPS: 2 vCPU, 1,966 MiB RAM. ClickHouse sampled at 186.43% CPU and
  558.7 MiB, with active merges on disabled, legacy internal diagnostic tables.
  `system.trace_log` held 18.24 GiB and `system.text_log` 5.89 GiB; application
  event/aggregate tables were under 1 MiB each.
- Pausing **only** those diagnostic-table merges brought the next CPU sample
  to 2.51%. No rows, tables, volumes or log files were deleted. Analytics-table
  merges were not stopped. This is an operational sample, not a load-test SLA.
- A repeatable local fake-Google benchmark with 20 simultaneous cold requests
  previously made 20 token refreshes per burst (~18.2 ms). Request coalescing
  reduced this to 1 refresh (~12.5 ms). These are local fixture timings, not
  predicted Google network latency or production dashboard latency.

## Safeguards implemented

- Search Console retains at most 1,024 access-token entries and 256 report
  entries. Reports retain the existing 15-minute TTL. Expired entries are
  cleaned on successful loads and entries are evicted at the configured cap.
- Identical concurrent loads are shared. Each cache permits at most 32 active
  upstream loads, bounded to 35 seconds. One canceled browser request does not
  cancel a refresh that another request needs. Failures are not cached.
- Site/grant/property/date/dimension/limit distinguish reports. Reconnects,
  disconnects and property changes invalidate entries and outstanding loads.
  Database tenant checks still run before a cached report can be returned.
- `keen_api_request_duration_seconds` uses registered route patterns, methods
  and status codes, not actual URLs, site/user IDs, query parameters or tokens.
  `keen_search_console_cache_requests_total` reports hit/load/shared counts.
- Metrics bind inside the backend containers on `:9464`; Compose publishes no
  host metrics port. Existing collector queue/drop/flush and Go runtime metrics
  remain available there. Never proxy metrics onto a public domain.

## Reproduce checks

```sh
cd services
go test ./...
go vet ./...
go test -race -count=10 ./internal/searchconsole ./internal/httpx
go test ./internal/searchconsole -run '^$' -bench BenchmarkAccessTokenBurst -benchtime=5x
```

`services/Dockerfile.sdk-tests` runs the unit/race checks and compiles the API
integration suite. Run that suite against the **local development** database
network with `KEEN_TEST_PG_URL` and `KEEN_TEST_CH_URL`; its harness creates and
removes isolated test databases. Never point it at production.

## Legacy diagnostic merge operation

The small-VPS Compose configuration already disables verbose diagnostic log
writers. Existing log tables nevertheless continue background merges. After a
ClickHouse restart, inspect `system.merges` and run, from the VPS checkout:

```sh
sh tools/ops/legacy-diagnostic-merges.sh pause
```

The script has a fixed allowlist of `system` diagnostic tables; it cannot target
the `keen` database. It preserves the historical logs on disk. The pause is
runtime-only, so reapply after ClickHouse restarts. To resume those merges:

```sh
sh tools/ops/legacy-diagnostic-merges.sh resume
```

Do not truncate or drop these tables without separate approval and an agreed
retention/backup policy. Disk reclamation is not part of this release.

## Deployment and rollback

1. Confirm the server checkout has no overlapping local changes. Back up the
   environment and PostgreSQL schema/data before forward-only migrations.
2. Save the currently running image under a rollback tag. Build the new image
   without replacing running services; run tests before rollout.
3. `tools/ops/configure-google-oauth.py` transfers only the existing Google pair
   from the local ignored env file over host-key-verified SSH. Default mode is
   read-only. `--apply` backs up the remote env with mode 0600, preserves every
   other setting and atomically replaces it. No credentials are logged.
4. Run migrations, then recreate API/collector/worker without recreating the
   databases. Permit the collector to drain before it is stopped.
5. Check health/readiness, provider availability, OAuth callback URLs, MCP auth
   behavior and private metrics. Real Google consent must be completed by the
   user; do not claim a successful grant from a redirect check alone.
6. Roll back the service image tag/config if health or request error rate
   regresses. Retain additive database columns/tables; do not down-migrate live
   data automatically. Deploy frontend changes separately on Vercel.

## Further optimization

Use the new route histograms plus container CPU/RAM, PostgreSQL wait/connection
stats and collector drop/queue counters to establish p50/p95 under a defined
workload. Profile the slowest authenticated dashboard/MCP queries on a local
representative dataset. Change SQL, indexes, pools, batching or rollups only
when measurements show a benefit; rerun filter/comparison, privacy/isolation,
revenue, tracking, bot and MCP regression tests. No Redis, new index, pool-size
increase or analytics-query rewrite was introduced speculatively.
