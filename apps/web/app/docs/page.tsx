import type { Metadata } from "next";
import Link from "next/link";
import { COLLECTOR_URL } from "@/lib/api";
import { CodeBlock } from "./code-block";
import { DocsShell, Section, type TocItem } from "./shell";

export const metadata: Metadata = {
  title: "Install guide: script tag & npm package",
  description:
    "Add Keen Analytics to any website: a one-line script tag, or the keen-analytics npm package for React, Next.js, Vue, Angular, Svelte and more. Custom events, Stripe revenue attribution and server-side events.",
  alternates: { canonical: "/docs" },
  openGraph: { type: "article", url: "/docs", title: "Install guide: script tag & npm package · Keen Analytics", images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image", images: ["/opengraph-image"] },
};

const HOST = COLLECTOR_URL;
const SITE = "YOUR_SITE_ID";

const TOC: TocItem[] = [
  { id: "before", label: "Before you start" },
  { id: "script", label: "Option 1: script tag" },
  { id: "npm", label: "Option 2: npm package" },
  { id: "react", label: "React", sub: true },
  { id: "nextjs", label: "Next.js", sub: true },
  { id: "vue", label: "Vue & Nuxt", sub: true },
  { id: "angular", label: "Angular", sub: true },
  { id: "others", label: "Svelte, Astro & others", sub: true },
  { id: "events", label: "Custom events" },
  { id: "revenue", label: "Revenue attribution" },
  { id: "server", label: "Server-side events" },
  { id: "options", label: "Options" },
  { id: "csp", label: "Content Security Policy" },
  { id: "verify", label: "Check the installation" },
  { id: "privacy", label: "What is collected" },
];

export default function DocsPage() {
  return (
    <DocsShell current="/docs" toc={TOC}>
          <p className="text-sm font-semibold tracking-wide text-accent uppercase">Integration guide</p>
          <h1 className="mt-2 text-4xl font-extrabold tracking-tight">Install Keen Analytics</h1>
          <p className="mt-4 text-lg text-muted">
            Add Keen Analytics to any website in a couple of minutes: paste one script tag, or install the{" "}
            <code className="text-text">keen-analytics</code> package in your JavaScript app. Both load the same tiny tracker —
            no cookies, no fingerprinting, no personal data.
          </p>

          <Section id="before" title="Before you start">
            <p>You need two values from your dashboard:</p>
            <ul className="mt-2 list-disc space-y-1 pl-6">
              <li>
                <b>Site ID</b> — in <b>Settings → Installation</b>. It’s public; it only identifies which site the data belongs to.
              </li>
              <li>
                <b>Collector URL</b> — where the tracker sends data: <code>{HOST}</code>
              </li>
            </ul>
            <p className="mt-3 text-sm text-muted">
              No account yet?{" "}
              <Link href="/signup" className="font-medium text-accent hover:underline">
                Sign up
              </Link>{" "}
              and add a site first.
            </p>
          </Section>

          <Section id="script" title="Option 1: script tag">
            <p>
              The simplest way, and the one to use for WordPress, Webflow, Shopify, static sites or anything with an HTML{" "}
              <code>&lt;head&gt;</code>. Paste this into every page:
            </p>
            <CodeBlock lang="html" code={`<script defer data-site="${SITE}" src="${HOST}/js/a.js"></script>`} />
            <p>
              That’s it: page views are counted, including navigation in single-page apps. The script is under 1 KB and loads
              without blocking your page.
            </p>
          </Section>

          <Section id="npm" title="Option 2: npm package">
            <p>
              For apps built with a bundler (React, Next.js, Vue, Angular, Svelte…). The package has no dependencies, ships
              TypeScript types, and is safe to import during server-side rendering — it does nothing until it runs in a browser.
            </p>
            <CodeBlock lang="sh" code={`npm install keen-analytics\n# or: pnpm add keen-analytics / yarn add keen-analytics`} />
          </Section>

          <Section id="react" title="React" sub>
            <p>Render the component once, near the root of your app. It renders nothing.</p>
            <CodeBlock
              lang="tsx"
              code={`import { KeenAnalytics } from "keen-analytics/react";

export default function App() {
  return (
    <>
      <KeenAnalytics site="${SITE}" host="${HOST}" />
      {/* your app */}
    </>
  );
}`}
            />
          </Section>

          <Section id="nextjs" title="Next.js" sub>
            <p>
              With the App Router, add it to <code>app/layout.tsx</code>. Page changes made by the router are counted
              automatically.
            </p>
            <CodeBlock
              lang="tsx"
              code={`// app/layout.tsx
import { KeenAnalytics } from "keen-analytics/react";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <KeenAnalytics site="${SITE}" host="${HOST}" />
        {children}
      </body>
    </html>
  );
}`}
            />
            <p className="text-sm text-muted">
              Pages Router: put the same component in <code>pages/_app.tsx</code>.
            </p>
          </Section>

          <Section id="vue" title="Vue & Nuxt" sub>
            <CodeBlock
              lang="ts"
              code={`// main.ts
import { createApp } from "vue";
import { KeenPlugin } from "keen-analytics/vue";
import App from "./App.vue";

createApp(App)
  .use(KeenPlugin, { site: "${SITE}", host: "${HOST}" })
  .mount("#app");`}
            />
            <p>
              In components, use <code>inject(&quot;keen&quot;)</code> (Composition API) or <code>this.$keen</code> (Options API)
              to send events. With Nuxt, register the plugin in a client-only plugin file (<code>plugins/keen.client.ts</code>).
            </p>
          </Section>

          <Section id="angular" title="Angular" sub>
            <CodeBlock
              lang="ts"
              code={`// main.ts
import { bootstrapApplication } from "@angular/platform-browser";
import { init } from "keen-analytics";
import { AppComponent } from "./app/app.component";
import { appConfig } from "./app/app.config";

init({ site: "${SITE}", host: "${HOST}" });
bootstrapApplication(AppComponent, appConfig);`}
            />
          </Section>

          <Section id="others" title="Svelte, Astro & others" sub>
            <p>Any framework: call <code>init</code> once when the app starts in the browser.</p>
            <CodeBlock
              lang="ts"
              code={`import { init } from "keen-analytics";

init({ site: "${SITE}", host: "${HOST}" });`}
            />
            <p className="text-sm text-muted">
              SvelteKit: call it in <code>+layout.svelte</code> inside <code>onMount</code>. Astro: in a{" "}
              <code>&lt;script&gt;</code> in your base layout.
            </p>
          </Section>

          <Section id="events" title="Custom events">
            <p>Count actions that matter — signups, downloads, button clicks — and use them as goals and funnel steps.</p>
            <CodeBlock
              lang="ts"
              code={`import { track } from "keen-analytics";

track("Signup", { plan: "pro" });`}
            />
            <p>With the script tag, use the global instead, or mark any element without writing JavaScript:</p>
            <CodeBlock
              lang="html"
              code={`<script>keen.track("Signup", { plan: "pro" });</script>

<button data-keen-event="Download">Download the guide</button>`}
            />
            <ul className="list-disc space-y-1 pl-6 text-sm text-muted">
              <li>Event names: up to 64 letters, digits, spaces or <code>- _ : .</code></li>
              <li>Properties: up to 10, with string, number or boolean values.</li>
              <li>Values that look like emails, phone numbers or card numbers are dropped automatically.</li>
              <li>Events sent before the script has loaded are queued, not lost.</li>
            </ul>
          </Section>

          <Section id="revenue" title="Revenue attribution">
            <p>
              Connect Stripe in <b>Settings → Integrations</b> to see which sources, campaigns and pages bring paying customers.
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-6">
              <li>
                <b>Stripe Payment Links</b> (<code>buy.stripe.com</code>) on your pages are credited to the visit automatically —
                nothing to add.
              </li>
              <li>
                For checkouts you create on your server, follow the Stripe guide in <b>Settings → Integrations</b>.
              </li>
            </ul>
            <p className="mt-3">
              <code>ref()</code> returns a short-lived token for the current visit (or <code>null</code> if tracking is blocked).
              It identifies no person.
            </p>
            <CodeBlock
              lang="ts"
              code={`import { ref } from "keen-analytics";

const token = await ref();`}
            />
          </Section>

          <Section id="server" title="Server-side events">
            <p>
              Record conversions that happen on your backend (a completed signup, a trial start) and attribute them to the visit.
              Create a key in <b>Settings → API</b>, send the visit’s <code>ref()</code> to your server, then:
            </p>
            <CodeBlock
              lang="sh"
              code={`curl ${HOST}/api/v1/events \\
  -H "Authorization: Bearer keen_sk_…" \\
  -H "Content-Type: application/json" \\
  -d '{"name": "trial_started", "ref": "<ref>", "props": {"plan": "pro"}}'`}
            />
            <p className="text-sm text-muted">
              Keep the key on your server: requests from a browser are rejected. The <code>ref</code> is valid for 48 hours.
            </p>
          </Section>

          <Section id="options" title="Options">
            <div className="my-4 overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-sm">
                <thead className="bg-surface-2 text-xs text-muted uppercase">
                  <tr>
                    <th className="px-3 py-2">npm option</th>
                    <th className="px-3 py-2">Script attribute</th>
                    <th className="px-3 py-2">What it does</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {OPTIONS.map(([opt, attr, desc]) => (
                    <tr key={opt}>
                      <td className="px-3 py-2 align-top">
                        <code>{opt}</code>
                      </td>
                      <td className="px-3 py-2 align-top">
                        <code>{attr}</code>
                      </td>
                      <td className="px-3 py-2 text-muted">{desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              Exclude your own visits with <code>ignoreThisBrowser()</code> (undo with <code>ignoreThisBrowser(false)</code>). Visits
              from <code>localhost</code> are never counted.
            </p>
          </Section>

          <Section id="csp" title="Content Security Policy">
            <p>If your site sends a CSP header, allow the collector in two directives:</p>
            <CodeBlock lang="text" code={`script-src  'self' ${HOST};\nconnect-src 'self' ${HOST};`} />
            <p className="text-sm text-muted">
              Using nonces? Pass <code>nonce</code> to <code>init</code> / the component and the injected script will carry it.
            </p>
          </Section>

          <Section id="verify" title="Check the installation">
            <ol className="list-decimal space-y-1 pl-6">
              <li>Deploy, then open your site in a normal browser window (not on localhost).</li>
              <li>
                Open <b>Realtime</b> in your dashboard: your visit appears within a few seconds. <b>Settings → Installation</b>{" "}
                also shows when the first event arrives.
              </li>
              <li>
                Nothing? Check the browser’s Network tab for a request to <code>/e</code> on your collector. Ad blockers,
                a CSP that doesn’t allow the collector, or a site domain that isn’t listed in your settings are the usual causes.
              </li>
            </ol>
          </Section>

          <Section id="privacy" title="What is collected">
            <p>
              The tracker sends the page path (no query string except <code>utm_*</code> and <code>ref</code>), the referring
              website’s domain, the screen width, and your custom events. The collector derives the country or region, and a
              coarse device and browser type, then discards the IP address and user agent. There are no cookies and nothing is
              shared across sites. See the <Link href="/#privacy" className="font-medium text-accent hover:underline">privacy principles</Link>{" "}
              for details.
            </p>
          </Section>

    </DocsShell>
  );
}

const OPTIONS: [string, string, string][] = [
  ["site", "data-site", "Your site ID (required)."],
  ["host", "src", "Your collector URL (required for npm; the script’s own origin for the tag)."],
  ["vitals", "load /js/v.js", "Also measure Core Web Vitals (LCP, INP, CLS…)."],
  ["firstParty", "use /js/a.p.js", "First-party storage: a random ID in your site’s localStorage for multi-day attribution. May require consent in some places."],
  ["ttlDays", "data-ttl", "First-party mode only: days before that ID is replaced (default 30)."],
  ["nonce", "nonce", "CSP nonce for the injected script."],
];
