import type { Metadata } from "next";
import Link from "next/link";
import { API_URL, COLLECTOR_URL } from "@/lib/api";
import { CodeBlock } from "./code-block";
import { DocsShell, Section, type TocItem } from "./shell";

export const metadata: Metadata = {
  title: "Install guide: script tag & npm package",
  description:
    "Add Keen Analytics to any website: a one-line script tag, or the keen-analytics npm package for React, Next.js, Vue, Angular, Svelte and more. Custom events, Stripe revenue attribution, server-side events and an MCP server for AI assistants.",
  alternates: { canonical: "/docs" },
  openGraph: { type: "article", url: "/docs", title: "Install guide: script tag & npm package · Keen Analytics", images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image", images: ["/opengraph-image"] },
};

const HOST = COLLECTOR_URL;
const SITE = "YOUR_SITE_ID";
const MCP_URL = `${API_URL}/api/v1/mcp`;
const MCP_TOOLS = [
  ["list_sites, get_site", "The sites the connection covers, and one site's settings"],
  ["get_overview", "Visitors, visits, pageviews, bounce rate and visit time, against a comparison period"],
  ["get_timeseries", "Visitors and pageviews per hour, day, week or month, optionally with the comparison period"],
  ["get_breakdown", "Top values of a dimension (source, campaign, page, entry/exit page, country, device, hour, weekday…), with changes"],
  ["get_pages, get_hourly_heatmap", "Top pages with entries, exits and scroll depth; visitors by hour and weekday"],
  ["get_realtime, get_visitors", "Visitors right now; individual visitors when small-group hiding is off"],
  ["get_journeys, get_geo_flows", "Paths through the site, and where visitors come from"],
  ["list_goals, get_goals, get_goal_series", "Goal definitions, conversions and conversions over time"],
  ["list_funnels, get_funnel", "Funnel definitions and step-by-step conversion"],
  ["get_revenue, get_revenue_timeseries, get_revenue_breakdown", "Revenue, customers and MRR, over time and by first-touch source or product (in cents)"],
  ["get_conversion, compare_periods", "Conversion and revenue per visitor by dimension; what changed most since the previous period"],
  ["get_web_vitals, get_web_vitals_breakdown", "Core Web Vitals p75, overall and by page, device or country"],
  ["get_heatmap_pages, get_click_heatmap", "Where visitors click and how far they scroll"],
  ["get_search_queries", "Google Search Console queries and pages"],
  ["get_bot_traffic", "AI crawlers and bots: request counts, IP verification, requested pages and daily activity, separate from human traffic"],
  ["list_insights, detect_anomalies, get_milestones", "Automatic insights, a fresh anomaly check, and milestones"],
  ["list_segments", "Saved segments (named filter sets)"],
  ["create_goal, delete_goal, create_funnel, delete_funnel", "Change goals and funnels (OAuth connections that may make changes)"],
  ["create_segment, update_segment, delete_segment, refresh_insights", "Save segments and recompute insights (same)"],
];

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
  { id: "bots", label: "Bots & AI crawlers" },
  { id: "mcp", label: "AI assistants (MCP)" },
  { id: "options", label: "Options" },
  { id: "csp", label: "Content Security Policy" },
  { id: "verify", label: "Check the installation" },
  { id: "privacy", label: "What is collected" },
];

export default function DocsPage() {
  return (
    <DocsShell current="/docs" toc={TOC}>
          <p className="text-[13px] font-semibold text-accent">Integration guide</p>
          <h1 className="mt-1.5 text-[32px] leading-[1.15] font-bold tracking-[-0.03em] sm:text-[36px]">Install Keen Analytics</h1>
          <p className="mt-4 text-[17px] leading-[1.6] text-muted">
            Two minutes, two ways: paste one script tag, or install the <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[0.86em] text-text">keen-analytics</code>{" "}
            package. Either way you get the same tiny tracker, with no cookies and no personal data.
          </p>

          <Section id="before" title="Before you start">
            <p>You need two values from your dashboard:</p>
            <ul className="mt-2 list-disc space-y-1 pl-6">
              <li>
                <b>Site ID</b>: in <b>Settings → Installation</b>. It’s public; it only identifies which site the data belongs to.
              </li>
              <li>
                <b>Collector URL</b>: where the tracker sends data: <code>{HOST}</code>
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
              The easiest option, for WordPress, Webflow, Shopify, static sites or anything with a <code>&lt;head&gt;</code>.
              Paste this on every page:
            </p>
            <CodeBlock lang="html" code={`<script defer data-site="${SITE}" src="${HOST}/js/a.js"></script>`} />
            <p>
              That’s it. Page views are counted, even in single-page apps, and your page won’t slow down.
            </p>
          </Section>

          <Section id="npm" title="Option 2: npm package">
            <p>
              For React, Next.js, Vue, Angular, Svelte and other JavaScript apps. No dependencies, TypeScript included, and safe
              with server-side rendering.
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
            <p>Count actions that matter (signups, downloads, button clicks) and use them as goals and funnel steps.</p>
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
              Connect Stripe in <b>Settings → Integrations</b> to see which traffic brings paying customers.
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-6">
              <li>
                <b>Stripe Payment Links</b> (<code>buy.stripe.com</code>) on your pages work automatically.
              </li>
              <li>
                For checkouts you create on your server, follow the Stripe guide in <b>Settings → Integrations</b>.
              </li>
            </ul>
            <p className="mt-3">
              <code>ref()</code> gives you a short-lived token for the current visit (or <code>null</code> if tracking is blocked).
              It doesn’t identify anyone.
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

          <Section id="bots" title="Bots & AI crawlers">
            <p>For Next.js, use the guided SDK setup in <b>Settings → Installation</b>.
              Create an ingestion-only key and run <code>npx keen setup</code> in your website’s app directory.
              It adds the appropriate proxy/middleware without changing browser tracking. Restart locally,
              or configure the generated server-only environment values on your host and redeploy.</p>
            <CodeBlock lang="ts" code={`import { withKeen } from "keen-analytics/next";

// proxy.ts (Next.js 16+) or middleware.ts (Next.js 13–15)
export default withKeen();
export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)"],
};`} />
            <p>Already have middleware? Use <code>withKeen(existingHandler)</code> and retain its matcher.
              Connection status distinguishes setup checks from live website requests.
              IP verification needs a trusted hosting-specific address resolver; UA claims alone stay unverified.
              Static exports and upstream cache hits need an edge integration.
              Version 0.2.0 is source-ready; use the built checkout until it is published to npm.</p>
            <p>Open <b>More → Bots & AI crawlers</b> for automated requests, separate from human visitors and revenue.
              Most crawlers do not execute browser JavaScript. Forward their page requests from your server or edge:</p>
            <CodeBlock lang="sh" code={`curl -X POST '${HOST}/api/v1/bot-events' \\
  -H 'Authorization: Bearer YOUR_SITE_API_KEY' \\
  -H 'Content-Type: application/json' \\
  -d '{"hostname":"example.com","path":"/pricing","user_agent":"GPTBot/1.0","client_ip":"203.0.113.1"}'`} />
            <p className="mt-3">Create a key in <b>Settings → API keys</b>. It is secret: never embed it in a browser,
              public tracker or client bundle. The key selects the site; the hostname must be one of that site’s allowed domains.
              Send the actual incoming request’s user agent and path, not the example values above. Only detected bots are recorded;
              human requests return <code>202</code> with <code>{'{"recorded":false}'}</code>.</p>
            <p className="mt-3">The optional <code>client_ip</code> is used only in memory to verify supported providers against their
              official published ranges. Use the connection address or a header sanitized by a trusted proxy, never an arbitrary
              caller-supplied forwarding header. A spoofed crawler user agent alone is labelled <b>UA only</b>, not verified.
              Providers without a configured official range feed also remain UA only.</p>
            <p className="mt-3">Forward asynchronously using your server’s supported background-task mechanism; do not delay page
              responses. Respect opt-outs and applicable consent rules before forwarding. Send each page request once and avoid
              also reporting it through the browser tracker. No backfill is possible, rate limits apply, and this report is not
              a complete access log. Stored fields are minute-level time, normalized page path, a fixed crawler name/category,
              verification status and a count — no raw IP, user agent, visitor or session ID.</p>
          </Section>

          <Section id="mcp" title="AI assistants (MCP)">
            <p>
              Ask Claude, ChatGPT, Cursor or any other MCP client about your analytics in plain language: “Which sources brought
              the most visitors this month?”, “How does this week compare with the same week last year?”, “Create a goal for
              the /thanks page”. Keen Analytics runs a remote MCP server at:
            </p>
            <CodeBlock lang="text" code={MCP_URL} />
            <p>
              <b>Sign in with OAuth (recommended).</b> Add the URL as a custom connector (in Claude: Settings → Connectors → Add
              custom connector). The client registers itself, you sign in to Keen Analytics, pick a workspace and approve. The
              connection covers every site of that workspace; admins can also let it create and delete goals, funnels and
              segments. Disconnect it any time under Profile → Connected apps.
            </p>
            <p>Claude Code (then run <code>/mcp</code> to sign in):</p>
            <CodeBlock lang="sh" code={`claude mcp add --transport http keen ${MCP_URL}`} />
            <p>
              <b>Or use a site API key</b> from <b>Settings → API</b>: read-only, for that one site. Cursor, VS Code and other
              clients with a JSON config:
            </p>
            <CodeBlock
              lang="json"
              code={`{
  "mcpServers": {
    "keen": {
      "url": "${MCP_URL}",
      "headers": { "Authorization": "Bearer keen_sk_…" }
    }
  }
}`}
            />
            <div className="my-4 overflow-x-auto rounded-[14px] border border-border bg-surface">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs tracking-[0.04em] text-muted uppercase">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">Tool</th>
                    <th className="px-3.5 py-2.5 font-semibold">What it returns</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {MCP_TOOLS.map(([name, desc]) => (
                    <tr key={name}>
                      <td className="px-3.5 py-2.5 align-top">
                        <code>{name}</code>
                      </td>
                      <td className="px-3.5 py-2.5 text-muted">{desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-sm text-muted">
              Tools take a <code>period</code> (<code>today</code>, <code>yesterday</code>, <code>7d</code>, <code>30d</code>,{" "}
              <code>90d</code>, <code>12m</code>, or <code>custom</code> with <code>from</code> and <code>to</code> dates),{" "}
              <code>filters</code> such as <code>{`[{"dim": "country", "op": "is_not", "values": ["FR"]}]`}</code> (operators{" "}
              <code>is</code>, <code>is_not</code>, <code>contains</code>, <code>not_contains</code>, <code>starts_with</code>) and{" "}
              <code>compare</code> (<code>previous</code>, <code>year</code> or <code>custom</code>). Small groups stay hidden, as on the
              dashboard. Treat an API key like a password: revoke it in Settings at any time. Limited to 120 requests per minute.
            </p>
          </Section>

          <Section id="options" title="Options">
            <div className="my-4 overflow-x-auto rounded-[14px] border border-border bg-surface">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs tracking-[0.04em] text-muted uppercase">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">npm option</th>
                    <th className="px-3.5 py-2.5 font-semibold">Script attribute</th>
                    <th className="px-3.5 py-2.5 font-semibold">What it does</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {OPTIONS.map(([opt, attr, desc]) => (
                    <tr key={opt}>
                      <td className="px-3.5 py-2.5 align-top">
                        <code>{opt}</code>
                      </td>
                      <td className="px-3.5 py-2.5 align-top">
                        <code>{attr}</code>
                      </td>
                      <td className="px-3.5 py-2.5 text-muted">{desc}</td>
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
              Just the page path, the referring site, the screen width, how far down each page was scrolled, and your custom events. From the visit we work out the
              country and device type, then throw away the IP address. No cookies, and nothing shared between sites. See the <Link href="/#privacy" className="font-medium text-accent hover:underline">privacy principles</Link>{" "}
              for details.
            </p>
          </Section>

    </DocsShell>
  );
}

const OPTIONS: [string, string, string][] = [
  ["site", "data-site", "Your site ID (required)."],
  ["host", "src", "Your collector URL (required for npm; the script’s own origin for the tag)."],
  ["firstParty", "use /js/a.p.js", "First-party storage: a random ID in your site’s localStorage for multi-day attribution. May require consent in some places."],
  ["ttlDays", "data-ttl", "First-party mode only: days before that ID is replaced (default 30)."],
  ["nonce", "nonce", "CSP nonce for the injected script."],
];
