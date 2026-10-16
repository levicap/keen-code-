import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { JsonLd } from "@/components/json-ld";
import { DocsShell, Section, Tip, type TocItem } from "../shell";

export const metadata: Metadata = {
  title: "Platform guide: using the dashboard",
  description:
    "How to use Keen Analytics: traffic sources, pages, revenue attribution, goals, funnels, journeys, heatmaps, visit replays, Core Web Vitals, privacy and settings.",
  alternates: { canonical: "/docs/guide" },
  openGraph: { type: "article", url: "/docs/guide", title: "Platform guide: using the dashboard · Keen Analytics", images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image", images: ["/opengraph-image"] },
};

const TOC: TocItem[] = [
  { id: "start", label: "Getting started" },
  { id: "navigate", label: "Finding your way" },
  { id: "filters", label: "Dates & filters", sub: true },
  { id: "overview", label: "Overview" },
  { id: "realtime", label: "Realtime globe" },
  { id: "traffic", label: "Traffic" },
  { id: "pages", label: "Pages" },
  { id: "revenue", label: "Revenue" },
  { id: "goals", label: "Goals" },
  { id: "funnels", label: "Funnels" },
  { id: "journeys", label: "Journeys" },
  { id: "heatmaps", label: "Heatmaps" },
  { id: "performance", label: "Performance" },
  { id: "insights", label: "Insights" },
  { id: "privacy", label: "Privacy center" },
  { id: "sharing", label: "Public dashboard" },
  { id: "settings", label: "Site settings" },
  { id: "account", label: "Your account" },
  { id: "not-enough", label: "“Not enough data”" },
  { id: "faq", label: "Common questions" },
];

// Plain-text copy of "Common questions" for search engines (FAQPage
// structured data). Keep it in sync with the section below.
const FAQ_LD: [string, string][] = [
  [
    "How are visitors counted without cookies?",
    "Each visit gets an anonymous code made with a secret that changes every day and is then deleted. Someone is recognised within a day, never across days or across websites, and nothing is stored in their browser.",
  ],
  [
    "Why are my numbers different from other tools?",
    "Ad blockers, the one-day visitor window, bot filtering and not counting localhost all play a part. Trends are what matter, and they stay consistent.",
  ],
  ["How do I stop counting my own visits?", "In Settings, under Your own visits, click Stop counting my visits (or open your site with #keen-ignore at the end of the address). Do it once per browser. Visits from localhost are never counted."],
  ["Can I see what one visitor did?", "No. Keen Analytics never stores or shows individual paths, only patterns shared by enough visitors."],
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
      <p className="text-[13px] font-semibold text-accent">Platform guide</p>
      <h1 className="mt-1.5 text-[32px] leading-[1.15] font-bold tracking-[-0.03em] sm:text-[36px]">Using Keen Analytics</h1>
      <p className="mt-4 text-[17px] leading-[1.6] text-muted">
        A quick tour of the dashboard: what each page shows and how to read it. Everything you see is a total or a trend, never one
        person.
      </p>

      <Section id="start" title="Getting started">
        <Steps
          items={[
            <>
              <b>Sign up</b> with your email, or with Google if it’s enabled.
            </>,
            <>
              <b>Add your site</b>: its name and domain, like <code>example.com</code>.
            </>,
            <>
              <b>Install the script</b> or the <code>keen-analytics</code> package. See the{" "}
              <Link href="/docs" className="font-medium text-accent hover:underline">
                install guide
              </Link>
              .
            </>,
            <>
              <b>Check it works</b>: visit your site and open <b>Realtime</b>. You’ll show up within seconds.
            </>,
          ]}
        />
        <Tip>Visits from localhost don’t count. Test on your real domain.</Tip>
      </Section>

      <Section id="navigate" title="Finding your way">
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <b>Projects</b>: all your sites. Click one to open it.
          </li>
          <li>
            <b>Site switcher</b>: next to the logo, to jump between sites.
          </li>
          <li>
            <b>Dock</b>: the bar at the bottom of every site page, with every report.
          </li>
          <li>
            <b>Theme</b>: light or dark, following your device&rsquo;s setting.
          </li>
          <li>
            <b>Account menu</b>: your initial in the top-right corner.
          </li>
        </ul>
      </Section>

      <Section id="filters" title="Dates & filters" sub>
        <p>
          Every report has a <b>date range</b> at the top (today, yesterday, 7, 30 or 90 days, or 12 months). Click a row in most lists
          to filter everything by it, and click × on the chip to remove it. Your view is saved in the URL, so you can bookmark or share
          it.
        </p>
      </Section>

      <Section id="overview" title="Overview">
        <p>Your site at a glance, compared with the period before.</p>
        <Terms
          items={[
            ["Visitors", "People who visited (counted without cookies, see below)."],
            ["Revenue", "Stripe revenue after refunds, once connected."],
            ["Conversion rate", "Share of visitors who became paying customers."],
            ["Revenue/visitor", "What an average visit is worth."],
            ["Bounce rate", "Visits that saw only one page."],
            ["Session time", "How long a visit lasts on average."],
          ]}
        />
        <p>The chart shows visitors as a line and revenue as bars, so you can see if busy days are also good days.</p>
      </Section>

      <Section id="realtime" title="Realtime globe">
        <p>
          Who’s on your site in the last five minutes, on a 3D globe. Each marker is a group of visitors in a country or region, and
          its size shows how many. Click one to see what that group is reading, where they came from and how the area converts.
        </p>
      </Section>

      <Section id="traffic" title="Traffic">
        <p>Where your visitors come from:</p>
        <Terms
          items={[
            ["Source", "Google, a newsletter, Reddit… No referrer means “Direct”."],
            ["Medium & campaign", "From utm_medium and utm_campaign in your links."],
            ["Referrer", "The site that linked to you."],
            ["Location", "Country and region, never a city."],
            ["Device, browser, OS", "Broad types only."],
          ]}
        />
      </Section>

      <Section id="pages" title="Pages">
        <p>
          Your most visited pages, with <b>entries</b> (where visits start), <b>exits</b> (where they end) and <b>scroll</b> (how far
          down people read, tracked automatically). Pages with lots of exits
          and few sales are a good place to start improving.
        </p>
      </Section>

      <Section id="revenue" title="Revenue">
        <p>
          Connect Stripe in <b>Settings → Integrations</b> with a read-only key. Each customer is then credited to the visit that
          first brought them, so you can see revenue by source, campaign, landing page, country, device and product.
        </p>
        <Tip>
          Payments that can’t be linked to a visit show as <b>Unattributed</b>, never as “Direct”. Stripe Payment Links on your pages
          are linked automatically.
        </Tip>
      </Section>

      <Section id="goals" title="Goals">
        <p>
          Goals are the actions you care about. Add them in <b>Settings → Goals</b>: a <b>page</b> (like <code>/thank-you</code>),
          an <b>event</b> you send (like Signup), a Stripe <b>purchase</b>, or a <b>scroll depth</b> (like 75% of /pricing). They power conversion rates, funnels and journeys.
        </p>
      </Section>

      <Section id="funnels" title="Funnels">
        <p>A funnel shows how many visitors get through a series of steps, like Pricing → Sign up → Purchase.</p>
        <Steps
          items={[
            <>
              Click <b>New funnel</b> and add 2 to 8 steps (pages, events or a purchase).
            </>,
            <>
              Pick a <b>time limit</b>: 30 minutes, 1 hour, 24 hours or 7 days.
            </>,
            <>See how many continue at each step. The biggest drop is highlighted.</>,
            <>
              Click a step, then <b>See journeys after this step</b> to find out where people went instead.
            </>,
          ]}
        />
      </Section>

      <Section id="journeys" title="Journeys">
        <p>
          The most common paths through your site, as a flow chart. Start from the entry page, a page, an event or a purchase, and look
          forward (<b>what happens next</b>) or back (<b>what led here</b>). Pick a goal to compare paths that convert with ones that
          don’t, and click any step to follow people from there.
        </p>
      </Section>

      <Section id="heatmaps" title="Heatmaps">
        <p>
          Where people click on a page, drawn over the live page, and how far down they scroll it. Pick a page and a device type.
          Turn it on in <b>Settings → General → Privacy</b>: your tracking script loads it by itself, so there&rsquo;s nothing to
          add to your site. Only click positions are recorded, never what was clicked or typed.
        </p>
      </Section>

      <Section id="performance" title="Performance">
        <p>
          How fast your pages feel to real visitors (Core Web Vitals), and whether slow visits convert less. Turn it on in{" "}
          <b>Settings → General → Privacy</b>; like heatmaps, it needs no change to your site.
        </p>
      </Section>

      <Section id="insights" title="Insights">
        <p>Automatic heads-ups when visitors, conversions or revenue change unusually, and what caused it.</p>
      </Section>

      <Section id="privacy" title="Privacy center">
        <p>
          What your site collects and doesn’t, how long data is kept, and ready-made text for your own privacy policy. Handy when
          someone asks how your analytics work.
        </p>
      </Section>

      <Section id="sharing" title="Public dashboard">
        <p>
          Share a read-only link to your traffic stats from <b>Settings → General → Public dashboard</b>. Anyone with the link can see
          it without an account. Revenue is only included if you choose, and you can replace or turn off the link at any time.
        </p>
      </Section>

      <Section id="settings" title="Site settings">
        <p>
          Open <b>Settings</b> from the dock:
        </p>
        <Terms
          items={[
            ["General", "Name, domains, privacy options, public dashboard, and deleting the site."],
            ["Installation", "Your site ID, the snippet, and a live check."],
            ["Goals", "Add and remove goals."],
            ["API", "Keys for sending events from your server."],
            ["Import & Export", "Download your data as a file."],
            ["Integrations", "Connect Stripe."],
            ["Team", "Invite teammates."],
          ]}
        />
        <h3 className="mt-6 mb-2 font-bold">Privacy options</h3>
        <Terms
          items={[
            ["Identity mode", "Cookieless (recommended) recognises a visitor for one day. First-party storage remembers them longer, which may need consent in some places."],
            ["Minimum group size", "Smaller groups are hidden (default 5). Set 1 to turn this off; you’ll be warned first."],
            ["Data retention", "How long data is kept before it’s deleted."],
            ["Global Privacy Control", "Skip visitors whose browser asks not to be tracked."],
            ["Core Web Vitals", "Collect page-speed data."],
            ["Heatmaps", "Record where on a page clicks land."],
          ]}
        />
      </Section>

      <Section id="account" title="Your account">
        <p>
          Open <b>Account settings</b> from the account menu. To change your password (or add one after signing up with Google), use{" "}
          <b>Forgot password</b> on the sign-in page. You can also delete your account there.
        </p>
      </Section>

      <Section id="not-enough" title="“Not enough data”">
        <p>
          When a number would describe too few people, it’s hidden or grouped as “Other”, so no one can be singled out. A longer date
          range or fewer filters usually brings it back.
        </p>
      </Section>

      <Section id="faq" title="Common questions">
        <Faq q="How are visitors counted without cookies?">
          Each visit gets an anonymous code made with a secret that changes every day and is then deleted. Someone is recognised within
          a day, never across days or across websites, and nothing is stored in their browser.
        </Faq>
        <Faq q="Why are my numbers different from other tools?">
          Ad blockers, the one-day visitor window, bot filtering and not counting localhost all play a part. Trends are what matter,
          and they stay consistent.
        </Faq>
        <Faq q="How do I stop counting my own visits?">
          In <b>Settings → Your own visits</b>, click <b>Stop counting my visits</b>, or open your site with <code>#keen-ignore</code> at
          the end of the address (<code>#keen-count</code> undoes it). Do it once per browser. Visits from localhost are never counted.
        </Faq>
        <Faq q="Can I see what one visitor did?">
          No. Keen Analytics never stores or shows individual paths, only patterns shared by enough visitors.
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
          <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-bold text-accent">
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
    <dl className="my-4 divide-y divide-border/60 overflow-hidden rounded-[14px] border border-border bg-surface">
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
