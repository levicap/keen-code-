# keen

Privacy-first revenue analytics: measure websites, not people. This package loads the Keen Analytics tracker into any web app. It sets no cookies, does no fingerprinting and collects no personal data.

```sh
npm install keen-analytics
```

You need two values from your Keen Analytics dashboard (**Site settings → Install**):

- `site`: your site ID
- `host`: your collector URL, for example `https://c.example.com`

## React / Next.js

### Next.js server crawler tracking (0.2.0)

The browser component measures human visits. Crawlers that never run JavaScript
need this server integration. Install once; requests are reported automatically
afterward. Existing browser tracking is not replaced or modified.

1. In Keen, open **Settings → Installation** and create an **ingestion-only** key.
2. Run `npx keen setup` in the Next.js app directory. Supply the collector URL,
   public site ID, registered domain, and key when prompted. The key prompt is
   hidden. The installer previews changes and asks before writing files.
3. Restart Next.js. For deployment, add `KEEN_COLLECTOR_URL`, `KEEN_SITE_ID`, and
   `KEEN_CRAWLER_KEY` to your hosting project's server environment, then redeploy.
   Never prefix the key with `NEXT_PUBLIC_`.

This source release is not automatically published to npm. When testing from a
checkout, build/link the local package and run
`node /path/to/keen-analytics/bin/keen.mjs setup` instead.

The installer creates `proxy.js/ts` for Next.js 16+, or `middleware.js/ts` for
13–15. It respects `src/` projects and refuses to overwrite existing middleware,
conflicting environment values, or a static-export project. Existing browser
installation and unrelated environment values stay unchanged.

For existing middleware, wrap your existing function and preserve its matcher:

```ts
import { withKeen } from "keen-analytics/next";
// Keep your existing function, including auth, redirects, headers and cookies.
export default withKeen(existingMiddleware);
// Keep your existing export const config = ...
```

Coverage follows that matcher. Reporting uses `event.waitUntil` and a bounded
timeout; collector errors never replace your application's response. It excludes
non-GET requests, APIs, assets, health checks, prefetch/RSC requests and GPC
opt-outs. Only hostname, pathname (no query/fragment), UA and an optional trusted
IP are forwarded. UA/IP are classified transiently, not stored by Keen. No
cookies, authorization headers, request bodies or visitor identifiers are forwarded.

By default **no client IP is forwarded**. Do not trust arbitrary forwarded headers.
For provider IP verification, supply `clientIP(request)` in the second argument
to `withKeen`, using an address guaranteed by your hosting/reverse-proxy setup.
Without it, crawler UA claims remain unverified. Hosting permissions aren't
configured automatically in this release.

`npx keen check --hostname example.com` checks authentication without adding
traffic. It reads the generated `.env.local` or exported server environment.
The dashboard distinguishes **Not connected**, **Collector checked**,
**Connected**, and **Idle**. Runtime checks run on eligible page requests, at
most every five minutes per instance. Fifteen minutes without a check becomes
Idle, not proof of a failure. Revoked credentials no longer establish a connection.

While a recent runtime connection is active, server reporting is authoritative
for crawler counts; browser events still filter bots without counting them twice.
Configuration propagates through the collector cache (up to one minute). Install
one server adapter per request. Bot POSTs are best-effort and are not retried
after ambiguous failures; this is not a complete access log or an exactly-once
delivery guarantee. Historical discarded traffic cannot be recovered.

Upstream CDN cache hits that bypass Next.js are outside this adapter's coverage.
Static exports need a future edge/hosting integration. The browser tracker still
intentionally excludes localhost page visits. See `docs/next-sdk-testing.md`
in the repository for the loopback virtual-host end-to-end test.

### Browser component

```tsx
import { KeenAnalytics } from "keen-analytics/react";

export default function App() {
  return (
    <>
      <KeenAnalytics site="YOUR_SITE_ID" host="https://c.example.com" />
      {/* your app */}
    </>
  );
}
```

In the Next.js App Router, put it in `app/layout.tsx`. It renders nothing and runs only in the browser.

## Vue / Nuxt

```ts
import { createApp } from "vue";
import { KeenPlugin } from "keen-analytics/vue";

createApp(App).use(KeenPlugin, { site: "YOUR_SITE_ID", host: "https://c.example.com" }).mount("#app");
```

In components you can use `inject("keen").track("Signup")` or `this.$keen.track("Signup")`.

## Angular

```ts
// main.ts
import { init } from "keen-analytics";

init({ site: "YOUR_SITE_ID", host: "https://c.example.com" });
bootstrapApplication(AppComponent, appConfig);
```

## Svelte, SvelteKit, Solid, Astro, plain JS

```ts
import { init } from "keen-analytics";
init({ site: "YOUR_SITE_ID", host: "https://c.example.com" });
```

Page views are counted automatically, including client-side route changes made with any router that uses the History API.

## Custom events

```ts
import { track } from "keen-analytics";

track("Signup", { plan: "pro" });
```

Properties are limited to 10 keys, with string, number or boolean values. Values that look like emails, phone numbers or card numbers are dropped by the collector. Calls made before the script has loaded are queued.

Without JavaScript: `<button data-keen-event="Signup">`.

## Revenue attribution with Stripe

Stripe Payment Links (`buy.stripe.com`) on the page are handled automatically. For Checkout Sessions you create yourself, see the Stripe guide in your Keen Analytics dashboard. `ref()` returns a short-lived token for the current visit, or `null` when tracking is blocked:

```ts
import { ref } from "keen-analytics";
const token = await ref();
```

## Options

| Option | Default | Meaning |
|---|---|---|
| `site` | required | Site ID |
| `host` | required | Collector URL |
| `firstParty` | `false` | First-party storage mode: keeps a random ID in your site's localStorage for multi-day attribution. It may require consent in some jurisdictions. |
| `ttlDays` | `30` | First-party mode only: days before that ID is replaced |
| `vitals` | `false` | Deprecated and ignored: turn Core Web Vitals and heatmaps on in Settings; the tracker loads them itself |
| `nonce` | none | CSP nonce for the injected script |

`ignoreThisBrowser()` stops counting your own visits; `ignoreThisBrowser(false)` turns counting back on. Visits from `localhost` are never counted.

If your site sets a Content-Security-Policy, allow your collector host in `script-src` and `connect-src`.

## Server-side rendering

Importing and calling this package on the server is safe: every function does nothing until it runs in a browser.
