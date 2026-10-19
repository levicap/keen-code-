# Local comparison, MCP and crawler demo

This is synthetic data for `crawler-demo.local` on localhost only. It is not
production traffic or real payments. The VPS is not changed.

- Frontend: http://localhost:3005
- API / MCP: http://localhost:8080/api/v1/mcp
- Collector: http://localhost:8081
- Demo login: `bots-demo@keen.local` (use the local demo password).
- Site: `01a15398-1c89-76c8-97f3-3f91d277619e`.

## Comparison data

On 2026-10-19 the existing development seeder added 6,132 visits over 60 days
(2026-08-21 through 2026-10-19), plus synthetic conversions and web vitals.
Existing data was preserved. The seeder is additive; do not rerun it unless you
want additional mock traffic.

Open Traffic or Overview, click **Compare periods**, choose **This month vs
last month** or **Last 7 days vs previous 7 days**, and apply. Both periods have
multiple visible Google-source points, so leaving the Google filter enabled is
fine. Other sources, devices and pages are also populated. No GeoIP database is
installed locally, so the generated history has no country information.

## Repeat the live smoke test

From the repository root in PowerShell 7:

```powershell
$demoCredential = Get-Credential -UserName 'bots-demo@keen.local'
./services/scripts/test-local-mcp-bots.ps1 -Credential $demoCredential
```

The script only targets the localhost crawler demo. Each run:

1. Creates a temporary read-only site key, initializes MCP, checks tool
   permissions, and compares MCP totals against the dashboard.
2. Verifies monthly and weekly chart data, including Google-source filtering.
3. Adds 26 synthetic bot requests under a unique `/__keen_test__/bots-*` path:
   12 unverified GPTBot, 8 ClaudeBot, and 6 Googlebot requests with a simulated
   trusted-forwarded address from Google's official crawler feed.
4. Verifies that bots do not increase human pageviews, request query strings
   and raw identifiers are not exposed, and MCP returns the same bot totals.
5. Adds six normal browser-control pageviews using distinct browser versions.
   The collector's proxy-trust setting is not weakened for this test.
6. Revokes the temporary key in `finally` and checks that MCP returns 401.

The test makes one external read to Google's published IP feed; the synthetic
crawler requests themselves are sent only to localhost. Test requests remain
visible in **More → Bots & AI crawlers**. Repeated tests add another test batch.

OAuth/PKCE, scope enforcement, tenant isolation, token replay/revocation, bot
ingestion and comparison behavior are also covered by the Go integration tests
`TestOAuthAndMCPTools`, `TestMCPServer`, `TestBotAnalytics`, and
`TestRevenueSelectedComparison`, which use isolated disposable databases.
