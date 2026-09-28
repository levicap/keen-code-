import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { JsonLd } from "@/components/json-ld";
import { Logo } from "@/components/ui";
import { DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";
import { LandingHeaderActions, PrimaryCTA } from "./landing-auth";
import { LandingGlobe } from "./landing-globe";
import { AccountDeletedNotice } from "./landing-notice";

function Check({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-1.5">
      <svg aria-hidden className="size-4 shrink-0 text-good" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
        <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{children}</span>
    </div>
  );
}

function Eyebrow({ children }: { children: ReactNode }) {
  return <span className="text-xs font-bold tracking-wider text-accent uppercase">{children}</span>;
}

const FEATURES: { title: string; body: string; icon: string; tone: string }[] = [
  {
    title: "Revenue attribution",
    body: "Connect Stripe and see which sources, campaigns, landing pages and countries bring paying customers — without a tracking cookie.",
    icon: "M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
    tone: "bg-good/10 text-good",
  },
  {
    title: "Funnels & journeys",
    body: "Find where visitors drop off, with conversion windows you choose, and follow the most common paths to — or away from — a conversion.",
    icon: "M3 4h18l-7 8v6l-4 2v-8L3 4z",
    tone: "bg-accent-soft text-accent",
  },
  {
    title: "Live 3D globe",
    body: "Who’s on your site right now, what they’re reading and where they came from — grouped by country or region.",
    icon: "M12 21a9 9 0 100-18 9 9 0 000 18zm-9-9h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18",
    tone: "bg-accent-soft text-accent",
  },
  {
    title: "Geographic flows",
    body: "Map how countries, traffic sources and payment countries connect, sized by visitors, conversions or conversion rate.",
    icon: "M4 17c3-6 7-8 16-9M9 20c2-3 5-5 11-5M4 17a1 1 0 100 .1M20 8a1 1 0 100 .1",
    tone: "bg-series-3/10 text-series-3",
  },
  {
    title: "AI analyst",
    body: "Ask questions in plain language and chat through follow-ups. Every number in an answer is checked against your data.",
    icon: "M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9L12 2z",
    tone: "bg-accent-soft text-accent",
  },
  {
    title: "Automatic insights",
    body: "Unusual changes in visitors, conversions or revenue, and what drove them — a source, a device, a country or a page.",
    icon: "M9 18h6M10 22h4M12 2a7 7 0 00-4 12.7V17h8v-2.3A7 7 0 0012 2z",
    tone: "bg-warning/10 text-warning",
  },
  {
    title: "Speed that converts",
    body: "Optional Core Web Vitals from real visits, compared with conversion — see whether slow pages are costing you customers.",
    icon: "M13 10V3L4 14h7v7l9-11h-7z",
    tone: "bg-series-2/10 text-series-2",
  },
  {
    title: "Private by design",
    body: "IP addresses are used in memory and never stored. Small groups are hidden in every report, so no one can be singled out.",
    icon: "M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z",
    tone: "bg-good/10 text-good",
  },
];

const STACK: { name: string; how: string }[] = [
  { name: "HTML", how: "script tag" },
  { name: "React", how: "component" },
  { name: "Next.js", how: "app/layout.tsx" },
  { name: "Vue & Nuxt", how: "KeenPlugin" },
  { name: "Angular", how: "init()" },
  { name: "Svelte", how: "init()" },
  { name: "Astro", how: "init()" },
  { name: "Your backend", how: "events API" },
];

const STEPS: { n: string; title: string; body: string }[] = [
  {
    n: "1",
    title: "Add Keen Analytics",
    body: "One script tag in your site’s head, or npm install keen-analytics in your React, Vue or Angular app. Under 1 KB either way.",
  },
  { n: "2", title: "Connect Stripe", body: "Paste a restricted, read-only key. Keen Analytics registers the webhook and starts attributing payments." },
  {
    n: "3",
    title: "See what makes money",
    body: "Sources, campaigns and pages ranked by revenue, funnels that show where visitors drop off, and an AI analyst that shows its numbers.",
  },
];

export default function Home() {
  return (
    <div className="flex flex-1 flex-col overflow-x-hidden">
      <JsonLd
        data={{
          "@graph": [
            {
              "@type": "SoftwareApplication",
              name: SITE_NAME,
              url: SITE_URL,
              applicationCategory: "BusinessApplication",
              operatingSystem: "Web",
              description: DESCRIPTION,
              image: `${SITE_URL}/opengraph-image`,
            },
            { "@type": "Organization", name: SITE_NAME, url: SITE_URL, logo: `${SITE_URL}/logo.png` },
            { "@type": "WebSite", name: SITE_NAME, url: SITE_URL },
          ],
        }}
      />
      <Suspense>
        <AccountDeletedNotice />
      </Suspense>

      <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-surface/80 backdrop-blur-md">
        <div className="mx-auto flex h-20 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Logo className="text-xl font-extrabold" />
          <nav aria-label="Main" className="hidden items-center gap-9 md:flex">
            {[
              ["#features", "Features"],
              ["#globe", "Live globe"],
              ["#integrations", "Integrations"],
              ["#how", "How it works"],
              ["#privacy", "Privacy"],
              ["/docs", "Docs"],
            ].map(([href, label]) => (
              <a key={href} href={href} className="text-sm font-semibold text-muted transition-colors hover:text-accent">
                {label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-4">
            <div className="hidden lg:block">
              <ThemeToggle />
            </div>
            <LandingHeaderActions />
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden pt-16 pb-12 text-center sm:pt-20 lg:pt-24">
          <div className="mx-auto max-w-4xl space-y-6 px-4 sm:px-6 lg:px-8">
            <div className="inline-flex items-center gap-2 rounded-full bg-accent-soft px-3.5 py-1.5 text-xs font-bold tracking-wide text-accent uppercase">
              <span aria-hidden className="size-2 animate-pulse rounded-full bg-accent motion-reduce:animate-none" />
              Privacy-first revenue analytics
            </div>
            <h1 className="text-4xl leading-[1.12] font-extrabold tracking-tight text-balance sm:text-5xl lg:text-6xl">
              Know which traffic generates revenue —{" "}
              <span className="bg-gradient-to-r from-accent to-sky-500 bg-clip-text text-transparent">without tracking people</span>
            </h1>
            <p className="mx-auto max-w-2xl text-base leading-relaxed text-muted sm:text-lg">
              Keen Analytics connects your sources, campaigns and landing pages to Stripe revenue, shows where visitors drop off before
              buying, and answers your questions with checked numbers. No tracking cookies, no fingerprinting, no IP addresses stored.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
              <PrimaryCTA className="inline-flex items-center gap-2 rounded-full bg-accent px-7 py-3.5 text-sm font-bold text-on-accent shadow-lg shadow-accent/25 transition-all hover:bg-accent-strong hover:shadow-xl" />
              <a
                href="#how"
                className="inline-flex items-center gap-2.5 rounded-full border border-border bg-surface px-6 py-3.5 text-sm font-semibold shadow-sm transition-all hover:bg-surface-2"
              >
                <span className="flex size-5 items-center justify-center rounded-full bg-accent-soft text-accent">
                  <svg aria-hidden className="ml-0.5 size-3 fill-current" viewBox="0 0 24 24">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </span>
                See how it works
              </a>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-3 pt-6 text-xs font-medium text-muted sm:text-sm">
              <Check>No cookies by default</Check>
              <Check>No cross-site tracking</Check>
              <Check>Script under 1 KB</Check>
              <Check>Works with React, Vue, Angular &amp; more</Check>
            </div>
          </div>
        </section>

        {/* Live globe */}
        <section id="globe" className="relative scroll-mt-20 overflow-hidden py-12 lg:py-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="relative overflow-hidden rounded-3xl border border-border bg-gradient-to-b from-surface-2/70 via-surface to-surface-2/50 p-4 shadow-xl sm:p-8">
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(80,72,229,0.14)_0%,rgba(56,189,248,0.05)_50%,transparent_75%)]"
              />
              <div className="relative z-10 mx-auto mb-6 max-w-xl text-center">
                <Eyebrow>Live traffic</Eyebrow>
                <h2 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">See where visitors are, right now</h2>
                <p className="mt-1.5 text-xs text-muted sm:text-sm">
                  Countries and regions only, computed in memory — never individual points, and nothing that identifies a device.
                </p>
              </div>
              <div className="relative z-10">
                <LandingGlobe />
              </div>
            </div>
          </div>
        </section>

        {/* Pillars */}
        <section id="features" className="scroll-mt-20 border-t border-border/70 bg-surface py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto mb-12 max-w-2xl space-y-2 text-center">
              <Eyebrow>Features</Eyebrow>
              <h2 className="text-3xl font-extrabold tracking-tight">Everything you need. Nothing you don’t.</h2>
              <p className="text-sm text-muted">From first visit to paying customer — every insight aggregated, none about a person.</p>
            </div>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
              {FEATURES.map((p) => (
                <div
                  key={p.title}
                  className="space-y-3 rounded-2xl border border-border/70 bg-surface-2/60 p-6 transition-all hover:border-accent/40 hover:shadow-lg"
                >
                  <div className={`flex size-10 items-center justify-center rounded-xl ${p.tone}`}>
                    <svg aria-hidden className="size-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path d={p.icon} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" />
                    </svg>
                  </div>
                  <h3 className="text-base font-bold">{p.title}</h3>
                  <p className="text-xs leading-relaxed text-muted">{p.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Integrations */}
        <section id="integrations" className="scroll-mt-20 border-t border-border/70 bg-surface-2/50 py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-2">
              <div className="space-y-4">
                <Eyebrow>Integrations</Eyebrow>
                <h2 className="text-3xl font-extrabold tracking-tight">Works with your stack</h2>
                <p className="text-sm leading-relaxed text-muted sm:text-base">
                  Paste one script tag, or install the <code className="rounded bg-surface px-1.5 py-0.5 text-text">keen-analytics</code>{" "}
                  package: a dependency-free npm module with TypeScript types that’s safe to import during server-side rendering.
                  Page changes in single-page apps are counted automatically, and your backend can send conversions through the
                  server-side events API.
                </p>
                <div className="flex flex-wrap gap-3 pt-1">
                  <Link
                    href="/docs"
                    className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent shadow-md shadow-accent/20 hover:bg-accent-strong"
                  >
                    Read the install guide
                  </Link>
                  <Link
                    href="/docs/guide"
                    className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-5 py-2.5 text-sm font-semibold hover:bg-surface-2"
                  >
                    Platform guide
                  </Link>
                </div>
              </div>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {STACK.map((t) => (
                  <li key={t.name} className="rounded-xl border border-border bg-surface p-4">
                    <p className="text-sm font-bold">{t.name}</p>
                    <p className="mt-1 truncate font-mono text-[11px] text-muted">{t.how}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Snippet + facts */}
        <section id="privacy" className="scroll-mt-20 border-t border-border/70 bg-surface-2/50 py-14">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
              <div className="relative space-y-3 overflow-hidden rounded-2xl border border-white/10 bg-[#16171d] p-6 font-mono text-xs text-[#eaebf0] shadow-lg lg:col-span-6">
                <div className="flex items-center justify-between border-b border-white/10 pb-2 text-[11px] text-white/60">
                  <span>index.html</span>
                  <span className="text-emerald-300">&lt; 1 KB · 0 cookies</span>
                </div>
                <div className="overflow-x-auto leading-relaxed whitespace-nowrap">
                  <span className="text-pink-400">&lt;script</span> <span className="text-indigo-300">defer</span>{" "}
                  <span className="text-indigo-300">data-site</span>=<span className="text-emerald-300">&quot;your-site-id&quot;</span>
                  <br />
                  &nbsp;&nbsp;<span className="text-indigo-300">src</span>=
                  <span className="text-emerald-300">&quot;https://c.your-domain.com/js/a.js&quot;</span>
                  <span className="text-pink-400">&gt;&lt;/script&gt;</span>
                </div>
                <div className="border-t border-white/10 pt-3 text-[11px] text-white/60">or, in a JavaScript app</div>
                <div className="overflow-x-auto leading-relaxed whitespace-nowrap">
                  <span className="text-white/50">$</span> npm install <span className="text-emerald-300">keen-analytics</span>
                  <br />
                  <span className="text-pink-400">import</span> {"{ "}
                  <span className="text-indigo-300">KeenAnalytics</span>
                  {" }"} <span className="text-pink-400">from</span>{" "}
                  <span className="text-emerald-300">&quot;keen-analytics/react&quot;</span>
                </div>
                <div className="pt-1 text-[11px] text-white/50">Add once. Data appears within seconds.</div>
              </div>
              <div className="grid grid-cols-3 gap-4 text-center lg:col-span-6">
                {[
                  { v: "< 1 KB", l: "Tracking script", c: "" },
                  { v: "0", l: "Cookies set by default", c: "text-accent" },
                  { v: "0", l: "IP addresses stored", c: "text-good" },
                ].map((s) => (
                  <div key={s.l} className="rounded-xl border border-border bg-surface p-4">
                    <div className={`text-2xl font-extrabold sm:text-3xl ${s.c}`}>{s.v}</div>
                    <div className="mt-1 text-xs font-medium text-muted">{s.l}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-20 border-t border-border/60 bg-surface py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto mb-10 max-w-xl text-center">
              <Eyebrow>How it works</Eyebrow>
              <h2 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Set up in minutes</h2>
            </div>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {STEPS.map((s) => (
                <div key={s.n} className="flex flex-col gap-4 rounded-2xl border border-border/70 bg-surface-2/60 p-6">
                  <span className="flex size-9 items-center justify-center rounded-full bg-accent text-sm font-bold text-on-accent">
                    {s.n}
                  </span>
                  <div>
                    <h3 className="font-bold">{s.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted">{s.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Closing CTA */}
        <section className="relative overflow-hidden bg-gradient-to-r from-[#16171d] via-[#1e1b4b] to-[#16171d] py-14 text-white">
          <div className="relative z-10 mx-auto flex max-w-7xl flex-col items-center justify-between gap-6 px-4 sm:px-6 md:flex-row lg:px-8">
            <div>
              <h3 className="text-xl font-bold tracking-tight sm:text-2xl">Ready for analytics that respect your visitors?</h3>
              <p className="mt-1 text-xs text-white/70 sm:text-sm">Install in minutes. Free to start.</p>
            </div>
            <PrimaryCTA className="inline-flex shrink-0 items-center gap-2 rounded-full bg-[#5b50ff] px-6 py-3 text-sm font-bold text-white shadow-md transition-all hover:bg-[#4a3ff0]" />
          </div>
        </section>
      </main>

      <footer className="border-t border-border/60 bg-surface py-8">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 text-xs text-muted sm:flex-row sm:px-6 lg:px-8">
          <Logo className="text-sm" />
          <div className="flex flex-wrap items-center justify-center gap-6 font-medium">
            <a href="#features" className="transition-colors hover:text-accent">
              Features
            </a>
            <a href="#privacy" className="transition-colors hover:text-accent">
              Privacy principles
            </a>
            <a href="#how" className="transition-colors hover:text-accent">
              How it works
            </a>
            <Link href="/docs" className="transition-colors hover:text-accent">
              Install guide
            </Link>
            <Link href="/docs/guide" className="transition-colors hover:text-accent">
              Platform guide
            </Link>
            <Link href="/login" className="transition-colors hover:text-accent">
              Log in
            </Link>
          </div>
          <div>© {new Date().getFullYear()} Keen Analytics. Measure websites, not people.</div>
        </div>
      </footer>
    </div>
  );
}
