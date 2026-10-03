# keen

Privacy-first revenue analytics: measure websites, not people. This package loads the Keen Analytics tracker into any web app. It sets no cookies, does no fingerprinting and collects no personal data.

```sh
npm install keen-analytics
```

You need two values from your Keen Analytics dashboard (**Site settings → Install**):

- `site`: your site ID
- `host`: your collector URL, for example `https://c.example.com`

## React / Next.js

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
