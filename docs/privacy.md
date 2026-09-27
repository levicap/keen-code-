# Privacy: what Keen Analytics collects and keeps

This is the data inventory for Keen Analytics. The Privacy Center in each site's dashboard shows the
same information for that site's settings.

## Collected from website visitors

| Data | How | Stored as |
|---|---|---|
| Page path | Tracker sends `location.pathname` | Path only; query strings are dropped except `utm_*` and `ref` |
| Referring site | Tracker sends the referrer's hostname | Domain only |
| Campaign | `utm_source`, `utm_medium`, `utm_campaign`, `ref` | As sent |
| Paid click | Whether a click ID (gclid, fbclid…) was present | A boolean; the ID itself is never sent |
| Country, region | Looked up from the IP address in memory, in a local database | ISO codes |
| Device, browser, OS | Parsed from the user agent and screen width in memory | Families only (e.g. "mobile", "Chrome", "iOS") |
| Custom events | `keen.track(name, props)` or server-side events | Name and ≤ 10 properties; values that look like emails, phone or card numbers are dropped |
| Core Web Vitals | Optional `v.js` | LCP, INP, CLS, FCP, TTFB per page view |
| Visitor | See below | A 64-bit hash |

**Never stored or logged:**
- IP addresses
- user-agent strings
- full referrer URLs or query strings
- cookies, or cross-site identifiers
- names, email addresses or phone numbers
- city or precise location
- device fingerprints: canvas, fonts, audio and the like
- keystrokes, mouse movements or form contents

A repository test fails the build if a ClickHouse migration adds a column such as `ip`,
`user_agent`, `email` or `city`.

### Visitor identity

- **Cookieless (default).**
  - `visitor = HMAC(daily salt, site ID ‖ IP ‖ user agent)`, truncated to 64 bits.
  - Salts are random, one per day, and deleted after 48 hours. After that, a hash can no longer
    be recomputed from an IP address.
  - The site ID is part of the hash, so the same browser gets unrelated IDs on different sites.
  - Nothing is stored on the device.
  - Unique visitors are therefore counted per day.
- **First-party storage (opt-in per site).**
  - A random UUID is kept in the site's own `localStorage` (`keen_vid`) for a configurable
    number of days (default 30).
  - The server stores only an HMAC of it, keyed per site.
  - This enables attribution across days. Storing an identifier on a device may require
    consent in some jurisdictions.

## Collected from Stripe (when connected)

The site owner connects Stripe with a restricted, read-only key. Keen Analytics reads, for each
payment:
- amount and currency (from the balance transaction)
- product
- the attribution reference

The Stripe customer is stored only as `HMAC(site key, customer ID)`. Names, emails, addresses
and card details are never read into storage. Webhook bodies are verified, reduced to these
fields, and discarded; they are never logged.

## Small-group protection

Every report, insight and AI tool result applies the site's minimum group size *k* (default
5). Segments with fewer than *k* visitors (or customers, for revenue) are merged or hidden, with
complementary suppression so they can't be derived by subtraction. See
[architecture.md](architecture.md#small-group-protection-k-threshold).

Data exports are the exception: they contain the site's underlying pseudonymous records and are
available only to the site's admins.

## Retention

| Data | Kept for | Enforced by |
|---|---|---|
| Raw events, Web Vitals | `raw_retention_days` (default 90) | Hourly retention job; 25-month table TTL as a backstop |
| Hourly aggregates, revenue, attribution | `agg_retention_months` (default 24) | Hourly retention job |
| Insights, AI conversations | `agg_retention_months` | Hourly retention job |
| Daily salts | 48 hours | Worker |
| Stripe webhook idempotency keys | 30 days | Hourly retention job |
| Exports | 7 days | Hourly job deletes the file |
| Backups | 30 days | Backup job prunes; set a bucket lifecycle rule as well |

## Deletion and export

- **Export:** admins can download everything stored for a site as CSV and JSON (Privacy Center).
- **Deletion:** a site's analytics data, a whole site, an organization, or a user account can be
  deleted. What deletion covers and how it is verified are in
  [data-deletion.md](data-deletion.md).

## Services involved

| Service | When | What it receives |
|---|---|---|
| Keen Analytics (your deployment) | Always | Everything above |
| Stripe | Stripe is connected | API calls with the site's restricted key: charges, customers, webhook endpoint |
| Anthropic | A member uses the AI analyst (key configured, site allows it) | The question, the site's name, timezone and currency, and aggregated, threshold-protected tool results; no visitor-level data |
| SMTP provider | Account emails | Account holders' email addresses (not visitors) |

The tracker loads no third-party code. The dashboard self-hosts its fonts and map tiles, so
dashboard users' browsers contact no third-party services.

## Operational logging

- Service logs are structured JSON and never contain IP addresses, request bodies or secrets.
- Caddy access logging is disabled in the production configuration.
- The audit log records who changed what in an organization. It never records IP addresses.
