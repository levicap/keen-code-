import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { JsonLd } from "@/components/json-ld";
import { DocsShell, Section, Tip, type TocItem } from "../shell";

export const metadata: Metadata = {
  title: "Platform guide: using the dashboard",
  description:
    "How to use Keen Analytics: traffic, pages, revenue, goals, funnels, journeys, geography, performance, the AI analyst, the privacy center and site settings.",
  alternates: { canonical: "/docs/guide" },
  openGraph: { type: "article", url: "/docs/guide", title: "Platform guide: using the dashboard · Keen Analytics", images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image", images: ["/opengraph-image"] },
};

const TOC: TocItem[] = [
  { id: "start", label: "Getting started" },
  { id: "navigate", label: "Finding your way" },
  { id: "filters", label: "Date range & filters", sub: true },
  { id: "overview", label: "Overview" },
  { id: "realtime", label: "Realtime globe" },
  { id: "traffic", label: "Traffic" },
  { id: "pages", label: "Pages" },
  { id: "revenue", label: "Revenue" },
  { id: "goals", label: "Goals" },
  { id: "funnels", label: "Funnels" },
  { id: "journeys", label: "Journeys" },
  { id: "geography", label: "Geography" },
  { id: "performance", label: "Performance" },
  { id: "ai", label: "AI analyst" },
  { id: "insights", label: "Insights" },
  { id: "privacy", label: "Privacy center" },
  { id: "settings", label: "Site settings" },
  { id: "account", label: "Your account" },
  { id: "not-enough", label: "“Not enough data”" },
  { id: "faq", label: "Common questions" },
];

// Plain-text copy of the "Common questions" section for search engines
// (FAQPage structured data). Keep it in sync with the section below.
const FAQ_LD: [string, string][] = [
  [
    "How are visitors counted without cookies?",
    "In cookieless mode, the collector turns each visit's address and browser into an anonymous code using a secret that changes every day and is then deleted. The same person is recognised within a day but not across days, and never across different websites. Nothing is stored in the visitor's browser.",
  ],
  [
    "Why are my numbers different from other analytics tools?",
    "Ad blockers, the one-day visitor window, bot filtering and not counting localhost all play a part. Trends and comparisons are what matter most, and they stay consistent over time.",
  ],
  ["How do I stop counting my own visits?", "Call ignoreThisBrowser() once in your browser (see the install guide). Visits from localhost are never counted."],
  [
    "Can I see what one visitor did?",
    "No. Keen Analytics never stores or shows individual timelines, recordings or paths — only patterns shared by enough visitors.",
  ],
  ["Where do I get help installing?", "The install guide covers the script tag, the npm package and every major framework."],
];

export default function GuidePage() {
  return (
    <DocsShell current="/docs/guide" toc={TOC}>
      <JsonLd
        data={{
          "@type": "FAQPage",
          mainEntity: FAQ_LD.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
        }}
      />
      <p className="text-sm font-semibold tracking-wide text-accent uppercase">Platform guide</p>
      <h1 className="mt-2 text-4xl font-extrabold tracking-tight">Using Keen Analytics</h1>
      <p className="mt-4 text-lg text-muted">
        A tour of the dashboard: what each page shows, how to read it, and the settings that control what is collected. Every
        number you see is an aggregate — Keen Analytics measures websites, not people.
      </p>

      <Section id="start" title="Getting started">
        <Steps
          items={[
            <>
              <b>Create an account</b> with your email, or with <b>Continue with Google</b> if your server has it enabled.
            </>,
            <>
              <b>Add a site</b> from the projects page: its name and domain (for example <code>example.com</code>).
            </>,
            <>
              <b>Install the tracker</b> — one script tag or the <code>keen-analytics</code> npm package. See the{" "}
              <Link href="/docs" className="font-medium text-accent hover:underline">
                install guide
              </Link>
              .
            </>,
            <>
              <b>Check it works</b>: visit your site, then open <b>Realtime</b>. Your visit shows up within seconds.
            </>,
          ]}
        />
        <Tip>Visits from localhost are never counted. Test on your real domain, or a staging domain you’ve added to the site.</Tip>
      </Section>

      <Section id="navigate" title="Finding your way">
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <b>Projects page</b> — all your sites, each with a quick summary. Click one to open its dashboard.
          </li>
          <li>
            <b>Site switcher</b> — in the top bar, next to the logo. Jump between sites without going back.
          </li>
          <li>
            <b>Dock</b> — the floating bar at the bottom of every site page. It holds the AI analyst (the sparkle button) and every
            report: Overview, Realtime, Traffic, Pages, Revenue, Funnels, Geography, Performance, Insights, Privacy and Settings.
          </li>
          <li>
            <b>Theme</b> — switch between light, dark or your system setting from the top bar.
          </li>
          <li>
            <b>Account menu</b> — your initial in the top-right corner: account settings and sign out.
          </li>
        </ul>
      </Section>

      <Section id="filters" title="Date range & filters" sub>
        <p>
          Every report shares the same controls at the top: a <b>date range</b> (today, yesterday, the last 7, 30 or 90 days, or the last 12 months) and{" "}
          <b>filters</b>. Click a row in almost any list — a source, a country, a device — to filter the whole dashboard by it. Active
          filters appear as chips next to the date range; click × to remove one. The date range and filters travel with you as you
          move between reports, and they’re part of the URL, so you can bookmark or share a view with a teammate.
        </p>
      </Section>

      <Section id="overview" title="Overview">
        <p>The summary of your site for the chosen period, compared with the period just before it.</p>
        <Terms
          items={[
            ["Visitors", "Unique visitors in the period (see “Common questions” for how they are counted without cookies)."],
            ["Revenue", "Net revenue from Stripe, after refunds (once Stripe is connected)."],
            ["Conversion rate", "Share of visitors who became paying customers."],
            ["Revenue/visitor", "Revenue divided by visitors: what an average visit is worth."],
            ["Bounce rate", "Share of visits that viewed only one page. A visit ends after 30 minutes without activity."],
            ["Session time", "Average time between the first and last page of a visit."],
          ]}
        />
        <p>
          The chart combines visitors (the line) with revenue (the bars, on the right-hand axis) once Stripe is connected, so you can
          see whether busy days are also profitable ones. Hover any day for its exact numbers. Below the chart, top sources, pages,
          locations and devices each open the full report.
        </p>
      </Section>

      <Section id="realtime" title="Realtime globe">
        <p>
          Visitors active in the last five minutes, on a full-page 3D globe. Each marker is a <b>group</b> of visitors in a country or
          region — never one person — sized by how many there are. The panel on the right lists every location; the panel on the left
          shows the pages being read and the sources visitors came from.
        </p>
        <p className="mt-3">
          Click a marker (or a location in the list) to open its card: the most common device, operating system and source in that area today,
          top page and referrer, and — with Stripe connected — how the area converts compared with your site average.
        </p>
      </Section>

      <Section id="traffic" title="Traffic">
        <p>Where your visitors come from, broken down by:</p>
        <Terms
          items={[
            ["Source", "Google, a newsletter, Reddit… Visits without a referrer are “Direct”."],
            ["Medium & campaign", "From utm_medium and utm_campaign in your links: tag your campaigns to compare them here."],
            ["Referrer", "The website that linked to you (its domain only)."],
            ["Location", "Country and region. Never a city or anything more precise."],
            ["Device, browser, OS", "Broad families only (mobile, Chrome, iOS…)."],
          ]}
        />
      </Section>

      <Section id="pages" title="Pages">
        <p>
          Your most visited pages, with <b>entries</b> (visits that started on the page — your landing pages) and <b>exits</b> (visits
          that ended there). A page with many exits and few conversions is often worth improving first.
        </p>
      </Section>

      <Section id="revenue" title="Revenue">
        <p>
          Connect Stripe in <b>Settings → Integrations</b> with a restricted API key. Keen Analytics then records payments and refunds
          and credits each customer to the visit that first brought them.
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-6">
          <li>
            Revenue, customers, new customers, revenue per visitor and conversion rate, compared with the previous period.
          </li>
          <li>Revenue by source, medium, campaign, landing page, country, device and product.</li>
          <li>
            <b>Unattributed</b> is revenue whose customer couldn’t be linked to a visit (for example a payment made without visiting
            your site). It’s shown separately, never counted as “Direct”.
          </li>
        </ul>
        <Tip>
          Stripe Payment Links on your pages are linked to the visit automatically. For checkouts you create on your server, follow
          the Stripe guide in Settings → Integrations.
        </Tip>
      </Section>

      <Section id="goals" title="Goals">
        <p>
          A goal is a conversion you care about. Create goals in <b>Settings → Goals</b>. There are three kinds:
        </p>
        <Terms
          items={[
            ["Page", "Reaching a page, such as /thank-you, or a whole section with /docs/*."],
            ["Event", "A custom event you send, such as Signup (see the install guide)."],
            ["Purchase", "A Stripe payment."],
          ]}
        />
        <p>Goals are used across the dashboard: conversion rates, funnels, journeys and geography.</p>
      </Section>

      <Section id="funnels" title="Funnels">
        <p>
          Open <b>Funnels</b> from the dock. A funnel is a sequence of steps — for example Pricing → Sign up → Purchase — and shows how
          many visitors complete each step in order.
        </p>
        <Steps
          items={[
            <>
              Click <b>New funnel</b>, name it, and add 2 to 8 steps. Each step is a page, an event or a purchase.
            </>,
            <>
              Choose a <b>conversion window</b>: 30 minutes, 1 hour, 24 hours or 7 days. Visitors must complete every step within that
              time of the first one.
            </>,
            <>
              Read the result: the key metrics at the top (entered, converted, overall conversion, largest drop-off), then each step with
              the share that continued and the share that dropped off. The biggest drop is highlighted.
            </>,
            <>
              Click a step for details, then <b>See journeys after this step</b> to find out where the visitors who stopped went instead.
            </>,
          ]}
        />
      </Section>

      <Section id="journeys" title="Journeys">
        <p>
          The <b>Journeys</b> tab, next to Funnels, shows the most common paths through your site as a flow chart: each column is a
          step, and each band is the number of visits that went from one page or event to the next.
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-6">
          <li>
            <b>Start from</b> the entry page, a specific page, an event or a purchase, and show <b>what happens next</b> or{" "}
            <b>what led here</b>.
          </li>
          <li>
            Pick a <b>conversion goal</b>, then switch between all, converting and non-converting visits to compare the paths that lead
            to a conversion with the ones that don’t.
          </li>
          <li>Click any page or event in the chart to follow visitors from there.</li>
          <li>
            Below the chart: the <b>most common paths</b> with their conversion rate, and <b>where visitors leave</b> — the steps most
            often followed by leaving the site.
          </li>
        </ul>
      </Section>

      <Section id="geography" title="Geography">
        <p>A flat world map of aggregate traffic, with three layers you can turn on and off:</p>
        <Terms
          items={[
            ["Visitors → your site (indigo)", "How many visitors each country or region sends."],
            ["Visit country → payment country (teal)", "Paying customers grouped by where they visited from and where they paid (needs Stripe)."],
            ["Traffic source → country (orange)", "Which sources bring visitors from which countries."],
          ]}
        />
        <p>
          Switch the metric between visitors, conversions and conversion rate, choose country or region level, and limit the map to the
          top flows or a higher minimum group size. Click a country to focus it and see its incoming and outgoing routes; use the view
          menu to zoom to a continent, and <b>Reset map</b> to return to the world.
        </p>
      </Section>

      <Section id="performance" title="Performance">
        <p>
          Core Web Vitals from real visits — how fast pages load (LCP, FCP, TTFB), how quickly they respond (INP) and how stable they
          are (CLS) — at the 75th percentile, per page. The report also compares conversion for fast, average and slow visits, so you
          can tell whether speed is costing you customers. Turn it on in <b>Settings → General → Privacy</b> (Core Web Vitals), then
          load the vitals script as described in the install guide.
        </p>
      </Section>

      <Section id="ai" title="AI analyst">
        <p>
          Click the sparkle button at the start of the dock to chat with the analyst. Ask questions in plain language — “Which source
          brings the most revenue this month?”, “Why did conversions drop this week?” — and follow up in the same chat.
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-6">
          <li>
            Answers use only the aggregated numbers in your dashboard, and every number is checked against the data it came from.
            Anything that couldn’t be checked is marked.
          </li>
          <li>
            <b>Show the numbers behind this</b> under each answer lists the calculations, assumptions and data used.
          </li>
          <li>Your chats are listed on the left and are visible only to you.</li>
          <li>
            The analyst must be enabled by the server administrator, and can be turned off per site in{" "}
            <b>Settings → General → Privacy</b>. A daily question limit applies.
          </li>
        </ul>
      </Section>

      <Section id="insights" title="Insights">
        <p>
          Automatic findings about your site: unusual changes in visitors, conversions or revenue, and what drove the week-over-week
          change (a source, a device, a country or a landing page). Each insight comes with the numbers behind it.
        </p>
      </Section>

      <Section id="privacy" title="Privacy center">
        <p>
          Everything about what your site collects and doesn’t: the identity mode in use, how long data is kept, the threshold that
          protects small groups, and ready-to-adapt text for your own privacy policy. Useful when a customer or your legal team asks how
          your analytics work.
        </p>
      </Section>

      <Section id="settings" title="Site settings">
        <p>Open <b>Settings</b> from the dock. The tabs on the left:</p>
        <Terms
          items={[
            ["General", "Site name and reporting options; Domains (which domains may send data to this site); Privacy (below); and the danger zone to delete the site."],
            ["Installation", "Your site ID, the ready-to-paste snippet, and a live check that shows when the first event arrives."],
            ["Goals", "Create and remove conversion goals."],
            ["API", "Keys for sending server-side events from your backend. A key is shown once; revoke it here."],
            ["Import & Export", "Download your site’s data as a file you can open in a spreadsheet."],
            ["Integrations", "Connect or disconnect Stripe."],
            ["Team", "Invite teammates and manage their access."],
          ]}
        />
        <h3 className="mt-6 mb-2 font-bold">Privacy settings</h3>
        <Terms
          items={[
            ["Identity mode", "Cookieless (recommended): no storage in the browser; a visitor is recognised for one day only. First-party storage: a random ID in your site’s own storage, for multi-day attribution — this may require consent in some places."],
            ["Minimum group size", "The smallest number of visitors any shown group may contain (see “Not enough data”)."],
            ["Data retention", "How long detailed events and daily summaries are kept before they’re deleted automatically."],
            ["Respect Global Privacy Control", "Don’t count visits from browsers that send the GPC signal."],
            ["Core Web Vitals", "Collect page-speed measurements for the Performance report."],
            ["AI analyst", "Allow the AI analyst to answer questions about this site."],
          ]}
        />
      </Section>

      <Section id="account" title="Your account">
        <p>
          Open <b>Account settings</b> from the account menu. To change your password — or to add one if you signed up with Google — use{" "}
          <b>Forgot password</b> on the sign-in page. Account settings is also where you delete your account: your login, sessions and AI
          analyst chats are removed, and so are your websites and their data unless your team has other members (make someone else an
          owner first).
        </p>
      </Section>

      <Section id="not-enough" title="“Not enough data”">
        <p>
          When a number would describe too few visitors, Keen Analytics hides it and shows “Not enough data”, groups small rows as
          “Other”, or leaves them off a chart. The limit is the site’s <b>minimum group size</b> (5 by default). This is what keeps a
          filter like “Firefox users from Luxembourg on the pricing page” from pointing at one real person. Choosing a longer date range
          or removing a filter usually brings the numbers back.
        </p>
      </Section>

      <Section id="faq" title="Common questions">
        <Faq q="How are visitors counted without cookies?">
          In cookieless mode, the collector turns each visit’s address and browser into an anonymous code using a secret that changes
          every day and is then deleted. The same person is recognised within a day but not across days, and never across different
          websites. Nothing is stored in the visitor’s browser.
        </Faq>
        <Faq q="Why are my numbers different from other analytics tools?">
          Ad blockers, the one-day visitor window, bot filtering and not counting localhost all play a part. Trends and comparisons are
          what matter most, and they stay consistent over time.
        </Faq>
        <Faq q="How do I stop counting my own visits?">
          Call <code>ignoreThisBrowser()</code> once in your browser (see the install guide). Visits from localhost are never counted.
        </Faq>
        <Faq q="Can I see what one visitor did?">
          No. Keen Analytics never stores or shows individual timelines, recordings or paths — only patterns shared by enough visitors.
        </Faq>
        <Faq q="Where do I get help installing?">
          The{" "}
          <Link href="/docs" className="font-medium text-accent hover:underline">
            install guide
          </Link>{" "}
          covers the script tag, the npm package and every major framework.
        </Faq>
      </Section>
    </DocsShell>
  );
}

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="my-4 flex flex-col gap-3">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3">
          <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-accent/10 text-xs font-bold text-accent">
            {i + 1}
          </span>
          <span>{item}</span>
        </li>
      ))}
    </ol>
  );
}

function Terms({ items }: { items: [string, string][] }) {
  return (
    <dl className="my-4 divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
      {items.map(([term, desc]) => (
        <div key={term} className="grid gap-1 px-4 py-3 sm:grid-cols-[12rem_1fr] sm:gap-4">
          <dt className="text-sm font-semibold">{term}</dt>
          <dd className="text-sm text-muted">{desc}</dd>
        </div>
      ))}
    </dl>
  );
}

function Faq({ q, children }: { q: string; children: ReactNode }) {
  return (
    <details className="group border-b border-border py-3">
      <summary className="cursor-pointer list-none font-semibold marker:hidden">
        <span className="mr-2 inline-block text-accent transition-transform group-open:rotate-90">›</span>
        {q}
      </summary>
      <p className="mt-2 pl-5 text-muted">{children}</p>
    </details>
  );
}
