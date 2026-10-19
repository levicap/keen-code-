# Threat model

This covers what Keen Analytics protects, from whom, and how. The data in scope:
- analytics data about website visitors;
- revenue data from site owners' Stripe accounts;
- site owners' accounts and secrets.

## Assets

| Asset | Where |
|---|---|
| Visitor analytics (pseudonymous events, aggregates) | ClickHouse |
| Revenue and attribution (keyed hashes, amounts) | ClickHouse, Postgres |
| Stripe restricted keys and webhook secrets | Postgres, AES-256-GCM encrypted with the master key |
| Per-site HMAC keys (visitor IDs, customer refs, ref tokens) | Postgres, encrypted |
| API keys | Postgres, HMAC-SHA256 with a pepper derived from the master key |
| Account passwords | Postgres, argon2id |
| Sessions | Postgres, SHA-256 of an opaque token; `HttpOnly`, `Secure`, `SameSite=Lax` cookie |

## Threats and mitigations

| Threat | Mitigation |
|---|---|
| **Re-identifying a visitor** from analytics | No IPs, user agents, cookies or cross-site IDs are stored. Visitor hashes use daily salts that are deleted after 48 hours and are site-scoped. k-threshold suppression (with complementary suppression) applies to every report, insight and AI tool result. |
| **Another tenant reading data** | Every route declares its access level. The tenant resolver ties the user, membership and site together in one query and returns 404 for foreign resources. ClickHouse queries go through `ch.Scoped`, which binds `site_id` and refuses SQL without it. An integration test attacks every route with another organization's session. |
| **Forged Stripe webhooks** | Each request is verified with the site's own webhook secret, with a timestamp tolerance, and is idempotent per event. The same test forges webhooks with no signature and with another tenant's secret. |
| **Forged attribution** | Ref tokens are HMAC-signed with the site key, expire after 48 hours and are bound to the site. |
| **Stolen API key** | Keys are site-scoped, rate limited and revocable. Legacy site keys add events and read analytics via MCP; crawler-ingestion keys cannot read MCP or send conversions. Browser-Origin rejection is defense in depth, not authentication. |
| **CSRF** | Mutating requests need a session-bound `X-CSRF-Token`. CORS allows only the dashboard origin. Cookies are `SameSite=Lax`. |
| **XSS in the dashboard** | React escaping, a strict CSP (`frame-ancestors 'none'`, no third-party origins), and no third-party scripts or fonts. |
| **Credential stuffing** | argon2id, per-IP and per-email rate limits, and uniform responses for unknown accounts. |
| **Signup pre-hijacking** | An account is created only after its email address is verified. |
| **AI prompt injection or leakage** | The model has read-only tools over the tenant's own suppressed aggregates. The scope is bound server-side, not chosen by the model. Every number in an answer is checked against tool results. Answers are stored per user. |
| **Database leak** | Stripe keys and site keys are encrypted with a master key the database does not hold. API keys and passwords are hashed. Analytics are pseudonymous. |
| **Backup leak** | Postgres dumps are encrypted client-side. ClickHouse backups are password-protected archives. Both expire after 30 days. |
| **Server logs leaking personal data** | Logs never contain IPs, bodies or secrets. Caddy access logs are off. The audit log stores no IPs. |
| **Data kept longer than promised** | An hourly retention job runs, with table TTLs as a backstop. Deletion is verified to leave zero rows (see [data-deletion.md](data-deletion.md)). |

## Out of scope and known limits

- A compromised host (root on the server) can read the master key from the environment.
- In cookieless mode, a visitor who keeps the same IP and user agent within one day is
  linkable within that day for that site. This is how unique visitors are counted.
- Site owners can see raw pseudonymous events in exports. That is their own data, and exports
  are admin-only and audited.
- Denial of service beyond per-site and per-client rate limits relies on the hosting provider.
