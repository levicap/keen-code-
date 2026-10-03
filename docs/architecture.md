# Architecture

Status: milestone 1 (tracking and core dashboard). Sections marked *planned* describe later
milestones.

```
Customer website ── a.js ──▶ Go collector ──▶ ClickHouse
                                                  │
Dashboard (Next.js, Netlify) ◀──▶ Go API ◀────────┤
                                     │            │
                                 PostgreSQL   Go worker         (planned: M2+)
                                                  ▲
                             Stripe webhooks ─────┘             (planned: M2)
```

## Collection pipeline

1. **Tracker** (`tracker/src/tracker.js`, ~1.2 KB gzipped, the only tag a site installs). It sends the event name, pathname
   (no query string or fragment), referring hostname (first pageview only), viewport width,
   `utm_source/medium/campaign` and `ref`, whether an ad click ID was present (never its value),
   and custom-event properties. It never reads cookies, form values, keystrokes, pointer
   movement or page content; a test fails the build if such APIs appear.
2. **Collector** (`internal/collector`). Per request it:
   - checks the site exists and the `Origin` belongs to one of its domains;
   - honours GPC if the site enables it;
   - drops bots;
   - rate-limits by a keyed hash of the client address;
   - scrubs properties and paths (values that look like emails, phone or card numbers are
     dropped or redacted);
   - derives the visitor ID, coarse location and device family;
   - groups the event into a session, then hands it to a batch writer.

   The IP address and user agent are used in memory only.
3. **Visitor identity** (`internal/identity`).
   - **Cookieless (default):** `HMAC(daily salt, site ‖ ip ‖ user agent)`, truncated to 64 bits.
     Salts are random per UTC day, shared through Postgres and destroyed after 48 h, so
     identifiers can't be recomputed, don't survive across days and differ per site for the
     same browser.
   - **First-party (opt-in per site):** a random ID in the site's own localStorage, stored only
     as `HMAC(site key, id)`.
4. **Sessions**: 30 minutes of inactivity. They are kept in collector memory, and a session
   continues across UTC midnight via the previous day's hash. Session-entry attributes
   (source, landing page, location, device) are copied onto every event.
5. **Batch writer**: flushes every second or every 5,000 events and retries with backoff. On
   shutdown it drains everything it holds; inserts use their own timeouts, so stopping the
   collector never aborts an in-flight batch.

## Core Web Vitals

- Optional add-ons are loaded by the tracker, not installed: the collector answers the page's first
  pageview with the features the site turned on (`{"v":1,"h":1}`), and the tracker then injects
  `v.js` and/or `h.js` (same collector, same nonce). Sites with neither on download nothing extra.
- `v.js` (optional, ~0.7 KB gzipped) observes LCP, INP (approximated as the
  slowest interaction), CLS (largest session window; 0 when nothing shifts), FCP and TTFB with
  the Performance APIs. It sends five numbers once, when the page is hidden. It reads no
  elements, resource URLs or interaction targets; a test enforces this.
- The collector's `/v` runs the same checks as `/e`, accepts vitals only when the site enables
  them, validates ranges and stores one `web_vitals` row per page load with its session ID.
- Queries report p75 and good / needs improvement / poor shares (web.dev thresholds) overall, by
  page and by device, and compare conversion (a purchase or any goal) across ratings of each
  session's first load. Groups under *k* sessions are folded or redacted like everything else.

## Revenue attribution (Stripe)

- **Connection:** a restricted key (never a secret key) with read access to charges, Checkout
  Sessions, invoices and products, plus write access to webhook endpoints. The key and the webhook
  signing secret are stored encrypted per site.
- **Link between a visit and a payment:** the tracker's `keen.ref()` returns a signed token
  (site, session hash, visitor hash, 48 h expiry, HMAC under the per-site key). It identifies no
  person and is useless on other sites. Stripe Payment Links on the page receive it automatically
  as `client_reference_id`.
- **Webhooks** (`POST /api/v1/stripe/webhook/{site}`):
  - The handler verifies the signature with that site's secret and records the event ID once
    (idempotency).
  - It reduces the event to a minimal job, and Stripe customer and payment intent IDs are
    replaced by site-scoped HMAC references. Payloads are parsed into structs without personal
    fields, so emails, names and addresses are never read.
  - The minimal job is queued in the same transaction as the idempotency record.
- **Worker:**
  - Fetches the charge for its settlement amount and product.
  - Records payments and refunds in `revenue_events`.
  - Verifies the ref and links the customer reference to the first-touch session: the referenced
    session in cookieless mode, the visitor's earliest session within 30 days in first-party mode.
    The earliest touch wins.
  - Records a `$purchase` event in that session so goals and funnels can use purchases.
- **Isolation:** revenue rows hold only amounts, currencies, products and customer references.
  They join traffic data only through `customer_attribution`, and every revenue breakdown is
  thresholded on *customers*, so no row describes one person's purchases.

## Small-group protection (k-threshold)

`internal/privacy` is the only package that can construct a `privacy.Safe[T]`, and API handlers
can only write `Safe` values (`writeSafe`). The rules:

- **Whole-site, unfiltered totals** are not segments and are shown as is.
- **Filtered totals and time series** redact any value from fewer than *k* visitors.
- **Breakdowns** fold groups under *k* into "Other". If "Other" would itself be under *k*, the
  smallest visible groups are folded in too (complementary suppression). This stops a hidden
  group being recovered by subtracting the visible rows from the total. If everything is under
  *k*, the breakdown shows "Not enough data".
- **The realtime globe** shows a region only when it alone has ≥ *k* visitors. The rest of a
  country becomes a country bubble, applying the same complementary rule. Countries under *k*
  go to "Other locations", which reads "a few" when it is itself under *k*. Bubbles sit at
  fixed Natural Earth label points; no coordinates are derived from visitors.

*k* is a per-site setting (default 5, minimum 2).

## AI analyst

`internal/ai` answers questions with Claude through a tool-use loop that the API runs. The
model never queries a database. It can only call a fixed set of tools:

- overview, revenue, sources, pages, conversion by segment, period comparison, funnels, goals,
  Core Web Vitals, automated checks.

Each tool calls the same analytics engine as the dashboard. Its results are therefore
`privacy.Safe` values that have already passed k-threshold suppression. The site is bound
server-side from the tenant scope; tool inputs are enums (period, dimension, metric) under
strict schemas.

The model must finish with `final_answer`: a headline plus four kinds of items.

- **Facts** cite the tool calls behind them.
- **Calculations** give a formula and a result.
- **Assumptions.**
- **Recommendations.**

Before anything is shown, a grounding check (`grounding.go`) verifies every number:

- **Fact numbers** must match a value in the tool results the fact cites, within the precision
  they are written at. Re-expressions count: 0.029 → 2.9%, 6180 → €6.2K, ms → s. A fact may
  also quote a verified calculation result.
- **Calculations** are re-evaluated from their formula. Every operand must itself come from a
  tool result.
- **Headline and recommendations** may use any tool result or verified calculation.

If anything fails, the problems go back to the model as a tool error for one revision. What
still fails after that is shown to the user marked "not verified", never silently dropped.

The request to the Anthropic API contains the question, the site's name, timezone and currency,
and the aggregated tool results. It contains no visitor-level data, IDs, IP addresses or
personal data, because none exist in the analytics store. Conversations are stored in
PostgreSQL (`ai_conversations`, `ai_messages`) with the tool calls behind each answer. They are
private to the member who asked. Sites can turn the analyst off, and each organization has a
daily question cap.

## Automated insights

`internal/insights` runs deterministic rules; no language model is involved. The worker runs
them hourly for every site, and an admin can run them on demand. Each rule works on the last
complete week, compared with the week before, or on the last complete day, in the site's
timezone:

- **Revenue change** of at least 10%. The change is broken down by source, device and landing
  page, and the largest contributor is named.
- **Conversion-rate shifts** by segment. Each requires at least 200 visitors per side, a
  two-proportion z-test at p < 0.05, and at least a 15% relative change.
- **Unusually valuable sources**, where revenue per visitor is at least 1.5× the site average.
- **High-traffic landing pages** that convert far below average.
- **Slow first page loads converting less**, from purchase conversion by LCP rating. The text
  calls this a correlation.
- **Traffic and revenue anomalies** on the last day against the same weekday in the previous
  four weeks, using a robust z-score (median and MAD) with |z| ≥ 3.5.

All inputs come from the analytics engine, so they are already suppressed. Insights are stored
with the numbers behind them (`evidence`) and deduplicated per site, rule and period.

## Data lifecycle

`internal/lifecycle` handles retention, deletion and export. The worker runs all three, and each
is covered by integration tests.

- **Retention:** an hourly job deletes each site's rows older than its raw or aggregate
  retention period, grouping sites that share the same settings. It checks before deleting, so
  a quiet run issues no ClickHouse mutations. The 25-month table TTLs are a backstop.
- **Deletion:** a request hides the site or organization at once, then an idempotent, resumable
  job purges every store and verifies that nothing is left. See
  [data-deletion.md](data-deletion.md).
- **Export:** a job streams each site table from ClickHouse to CSV, adds the site configuration
  and insights as JSON, and uploads the zip to object storage (`internal/objstore`: S3, or a
  local directory in dev). Admins download it through the API: tenant-checked, audited, and
  available for 7 days.
- **API keys** (`internal/apikeys`) let a site's backend send events to the collector. See
  [server-side-events.md](server-side-events.md).

## Data stores

- **PostgreSQL** holds application data: users, sessions, organizations, memberships,
  invitations, sites, site domains, encrypted per-site keys, the audit log, AI conversations and
  insights, deletion requests, export records and hashed API keys. It never holds analytics
  events.
- **Object storage** (S3-compatible) holds data exports, which expire after 7 days.
- **ClickHouse** holds analytics data:
  - `events`: one row per pageview or custom event;
  - `stats_hourly`: hourly per-dimension aggregates, filled by a materialized view and kept for
    the aggregate retention period after raw events expire.

  Every analytics query runs through `ch.Scoped`, which binds `site_id` from the resolved tenant
  scope and refuses SQL that reads a table without the site filter. A repository test
  (`services/internal/privacycheck`) fails the build if a ClickHouse migration introduces a
  column such as `ip`, `user_agent`, `email` or `city`.

## Tenant isolation

Every customer-owned row carries `organization_id`; site-owned rows also carry `site_id`.

The API never trusts IDs from the client. Routes are registered with an access level
(`Public`, `Authed`, `Org`, `Site`) in `services/internal/api/router.go`. For `Org` and `Site`
routes the router resolves, before the handler runs:

```
session cookie → user → membership in the organization → site belongs to that organization
```

and passes the handler a `tenant.Scope`. Handlers and services only act through that scope;
queries repeat the `organization_id` condition as defense in depth. A resource in another
organization is reported as **404**, never 403, so its existence is not revealed. Insufficient
role within your own organization is 403.

`TestCrossTenantIsolation` enumerates every registered route, substitutes another tenant's IDs
and asserts 404 for a foreign user and 401 for an anonymous one. New routes are covered
automatically, and the test fails if a route takes `{orgID}`/`{siteID}` without being registered
as an `Org`/`Site` route.

Roles: `owner` (members, roles, and later billing and deletion), `admin` (sites, settings,
invitations), `viewer` (read-only).

## Accounts and sessions

- **Signup by email link.** Signup asks only for an email address. The emailed link lets the
  recipient choose a password, so nobody can pre-register someone else's address with a
  password they know. Responses are identical whether or not an account exists.
- Passwords: argon2id (19 MiB, t=2, p=1).
- Sessions: a random 256-bit token in an `HttpOnly`, `SameSite=Lax` cookie; only its SHA-256 is
  stored. Password reset signs out every session.
- CSRF: state-changing requests must carry `X-CSRF-Token` (an HMAC of the session ID) and, when
  present, an `Origin` equal to the dashboard origin. CORS allows credentials only from the
  dashboard origin.
- Rate limits on signup, login and reset are keyed by email and by a keyed hash of the client
  address. The raw address is never stored or logged; `httpx.ClientAddr` is the only code
  allowed to read it (enforced by a repository test).

## Secrets

Per-site HMAC keys (and later Stripe keys) are encrypted with AES-256-GCM under
`KEEN_MASTER_KEY`. The associated data binds each ciphertext to its purpose and owner, so a
ciphertext copied into another row does not decrypt.

## Account email addresses

Keen Analytics stores the email addresses of its own customers (dashboard users) because sign-in,
password reset and invitations need them. It does not collect the email addresses of visitors
to customer websites.
