# Next.js SDK first-release local test

No production changes or genuine provider crawls are required for this test.
Synthetic crawler user agents remain unverified. Browser tracking is exercised
separately in a real browser.

## Services and installation

Apply PostgreSQL migration `00020_crawler_sdk.sql` before starting the updated
API and collector. The local API is on 8080, collector on 8081, dashboard on 3005.
Old API keys retain their existing behavior. New `crawler_ingest` keys cannot
read MCP or send conversion events. They can only report bots and connectivity.

Build `packages/keen-analytics` with `npm test` (also runs SDK tests). The local
fixture is `packages/keen-analytics/fixtures/next`; install its dependencies or
link the monorepo's web dependencies there. It must resolve the built local SDK,
not the old npm package.

Create a dedicated test site named **Next.js SDK local E2E**, domain
`sdk-e2e.local`, and add `lvh.me` as a second domain. Create an ingestion-only key
under Settings → Installation. Run the built CLI inside the fixture:

```sh
node ../../bin/keen.mjs setup --host http://localhost:8081 --site YOUR_PUBLIC_ID --hostname sdk-e2e.local
```

Paste the key at the hidden prompt. The installer checks authentication before
writing `.env.local` and the version-appropriate proxy/middleware. It never
overwrites existing middleware or differing env values. For this fixture the
generated proxy is already included: remove it only in a disposable copy if
you want to repeat the installer from scratch. Existing installs can use:

```sh
node ../../bin/keen.mjs check --hostname sdk-e2e.local
```

Run the fixture's Next.js dev server bound to `127.0.0.1:3011`. The loopback
hostname `lvh.me` must resolve to `127.0.0.1`; the automated test checks that
before sending requests. No hosts-file changes or public tunnel are needed.

## End-to-end assertions

### Quick manual check on the configured local fixture

Open `http://lvh.me:3011/` and the test site's **Bots & AI crawlers** report.
If the fixture isn't running, start it from the repository root:

```powershell
node apps/web/node_modules/next/dist/bin/next dev packages/keen-analytics/fixtures/next --hostname 127.0.0.1 --port 3011
```

From another PowerShell terminal, send six requests through the website:

```powershell
1..6 | ForEach-Object {
  Invoke-WebRequest 'http://lvh.me:3011/pricing' -UserAgent 'GPTBot/1.0' | Out-Null
}
```

Refresh the report after a few seconds. Expect six more GPTBot/AI-training
requests, **UA only**, and no additional human pageviews. These are synthetic
user-agent claims, not actual requests from OpenAI. Six requests make the
breakdown visible with the default minimum group size of five. Ensure `lvh.me`
still resolves to `127.0.0.1` and is registered on the fixture site.

### Automated website → collector → dashboard/MCP test

Provide the local demo account credentials using `KEEN_TEST_EMAIL` and
`KEEN_TEST_PASSWORD`, then run `node e2e.mjs` from the fixture. Do not put passwords
or keys in command arguments, committed files, or screenshots.

Each run adds **12 synthetic crawler page requests** through the Next.js website,
not directly to `/bot-events`. It verifies exact request growth, unverified
classification, exclusion of API/assets/health/prefetch/GPC requests, unchanged
human totals, connected status, and equality of MCP/dashboard reports. A temporary
MCP reader key is revoked in `finally`. The server fixture's ingestion key stays
active so you can continue testing; revoke it in Settings when done.

For the existing browser SDK, open `http://lvh.me:3011/` in a normal browser:

1. Confirm a normal pageview appears in the fixture site's human analytics.
2. Click **Send test signup event**; expect `sdk_test_signup`.
3. Click **Pricing page**; expect `/pricing` from client-side navigation.
4. Check that these actions do not increase crawler counts.

The unchanged tracker intentionally ignores `localhost`, so use the verified
loopback hostname for browser tests. Counts below the site's privacy threshold
may hide individual breakdown rows. Do not lower privacy settings just to pass.

## Connection meanings and limits

- **Not connected**: no usable diagnostic connection (or the key was revoked).
- **Collector checked**: setup/check authenticated; no runtime request yet.
- **Connected**: eligible website requests sent a runtime check within 15 minutes.
- **Idle**: no recent runtime check; quiet traffic is not necessarily an outage.

Checks never fabricate traffic. Only installed matcher paths are covered; an
upstream CDN may serve requests without reaching Next.js. IP verification needs
an explicitly trusted address resolver. Raw IP/UA are used transiently for
classification and are not persisted. No automated hosting authorization or
public deployment is included in this release.
