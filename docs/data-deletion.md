# Data deletion

## What can be deleted

| Request | Who | Effect |
|---|---|---|
| **Site analytics data** | Site admins (Privacy Center) | Removes everything collected so far. The site, its settings, goals, API keys and Stripe connection stay, and collection continues. |
| **Site** | Site admins (Settings → Danger zone) | The site stops collecting immediately. Then it is removed along with all its data, exports and settings, and its Stripe webhook. |
| **Organization** | Owners (Organization settings) | Hidden from all members immediately. Then every site in it is removed as above, along with members, invitations and the audit log. |
| **Account** | The user (Account) | Removes the login, sessions and the user's AI conversations. Organizations where the user is the only member are deleted as above. The user must first hand over ownership of organizations that have other members. |

Every deletion must be confirmed by typing the site or organization name; account deletion needs
the password. Each request is recorded in `deletion_requests`, and site-level requests are also
recorded in the organization's audit log.

## How it works

`POST`/`DELETE` → `lifecycle.Begin` (one transaction):
- marks the site or organization deleted, so dashboards and API routes return 404 at once;
- updates the site configuration, which fires a Postgres notification: collectors reload and
  drop the site's events and in-memory sessions within moments;
- records the request and enqueues a `delete_data` job.

The worker's `lifecycle.Deleter` waits 30 seconds for collector buffers to flush. It then runs
these steps in order, recording each one in `steps_done`:

| Step | What it does |
|---|---|
| `stripe` | Deletes the webhook endpoint from the customer's Stripe account and the encrypted key |
| `jobs` | Deletes queued jobs for the site (Stripe events, exports) that could write data back |
| `clickhouse` | `ALTER TABLE … DELETE WHERE site_id IN (…)` on every site table, with `mutations_sync = 2`, so rows are physically removed when the step completes |
| `objects` | Deletes the export files under `exports/<org>/<site>/` in object storage |
| `postgres` | Deletes the site (or organization) row; foreign keys cascade to domains, keys, Stripe connection, attribution links, goals, funnels, insights, AI conversations, exports and API keys. A site-data purge deletes the data tables only. |
| `verify` | Counts rows for the site in every ClickHouse table and fails unless all are zero |

- **Idempotence:** every step is idempotent. A failed request retries with backoff (up to 25
  attempts) and resumes at the first unfinished step. Progress shows in Organization settings.
- **Coverage:** the list of ClickHouse tables lives in `internal/lifecycle/tables.go`. A test
  fails if a migration creates a table that isn't on it.
- **End-to-end check:** `TestSiteDeletionPurgesEverything` seeds every ClickHouse table and
  every Postgres table that holds site data. After deletion it asserts that all of them are
  empty for the site, and that a second site in the same organization is untouched.

## What remains

- **Backups** keep deleted data until they expire, at most 30 days.
- **`deletion_requests` rows** hold identifiers, scope and timestamps only, with no foreign
  keys. They are the lasting record that a deletion happened.
- **Audit entries of other organizations** are not affected.
