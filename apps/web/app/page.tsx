import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { JsonLd } from "@/components/json-ld";
import { Logo, Mascot } from "@/components/ui";
import { DESCRIPTION, KEYWORDS, SITE_NAME, SITE_URL } from "@/lib/site";
import { LandingHeaderActions, PrimaryCTA } from "./landing-auth";
import { LandingGlobe } from "./landing-globe";
import { LandingPricing } from "./landing-pricing";
import { LandingSteps } from "./landing-steps";
import { LazyLandingDemo } from "./landing-demo-lazy";
import { LandingHeroPreview } from "./landing-hero-preview";
import { LandingIntegrations } from "./landing-integrations";
import { AccountDeletedNotice } from "./landing-notice";
import { SHOW_PRICING } from "@/lib/plans";
import { FAQ } from "@/lib/faq";

const WRAP = "mx-auto w-full max-w-[1160px] px-4 sm:px-6";
const H2 = "mt-2 text-[32px] leading-[1.1] font-extrabold tracking-[-0.03em] text-balance sm:text-[40px]";
const LEAD = "mt-3 text-base leading-relaxed text-muted sm:text-[17px]";
const CTA =
  "inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-accent px-[22px] text-[15px] font-semibold text-on-accent transition-colors hover:bg-accent-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--ring)";
const GHOST =
  "inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-border bg-surface px-5 text-[15px] font-semibold text-text transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--ring)";

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="text-[13px] font-bold tracking-[0.08em] text-accent uppercase">{children}</p>;
}

function Icon({ d, className = "size-[18px]" }: { d: string; className?: string }) {
  return (
    <svg aria-hidden className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
      <path d={d} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const FEATURES: { title: string; body: string; icon: string }[] = [
  {
    title: "Funnels & journeys",
    body: "See where people drop off and find what's blocking growth.",
    icon: "M3 4h18l-7 8v6l-4 2v-8L3 4z",
  },
  {
    title: "Heatmaps & scroll depth",
    body: "See what visitors click and how far they read.",
    icon: "M12 22c4-3 7-6.5 7-11a7 7 0 00-14 0c0 4.5 3 8 7 11zM12 14a3 3 0 100-6 3 3 0 000 6z",
  },
  {
    title: "Visit replays",
    body: "Play back a visit from first page to purchase.",
    icon: "M8 5v14l11-7z",
  },
  {
    title: "Goals",
    body: "Turn sign-ups, clicks and purchases into conversions, no code needed.",
    icon: "M12 21a9 9 0 100-18 9 9 0 000 18zm0-4a5 5 0 100-10 5 5 0 000 10zm0-4a1 1 0 100-2 1 1 0 000 2z",
  },
  {
    title: "Real-time insights",
    body: "A live globe and automatic insights that explain what changed.",
    icon: "M13 10V3L4 14h7v7l9-11h-7z",
  },
  {
    title: "Privacy by design",
    body: "No cookies, no IPs stored, no cross-site tracking. Just real people.",
    icon: "M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z",
  },
  {
    title: "Easy setup",
    body: "One script tag. Works with React, Next.js, Vue, Angular, Svelte and more.",
    icon: "M8 9l-4 3 4 3m8-6l4 3-4 3M13 5l-2 14",
  },
  {
    title: "Share & export",
    body: "Share a public dashboard by link, and export your data anytime.",
    icon: "M4 12v7a1 1 0 001 1h14a1 1 0 001-1v-7M16 6l-4-4-4 4M12 2v13",
  },
];

// Small illustrations for the four large feature cards. Labels only, no figures.
function FunnelVisual() {
  return (
    <div className="flex flex-col gap-2">
      {[
        ["Landing page", 100],
        ["Pricing", 62],
        ["Checkout", 34],
        ["Purchase", 18],
      ].map(([label, w]) => (
        <div key={label} className="flex items-center gap-3 text-[12.5px]">
          <span className="w-24 shrink-0 truncate text-muted">{label}</span>
          <span className="relative h-[18px] flex-1 overflow-hidden rounded-[5px] bg-surface">
            <span className="absolute inset-y-0 left-0 rounded-[5px] bg-series-1-soft" style={{ width: `${w}%` }} />
          </span>
        </div>
      ))}
    </div>
  );
}

function HeatmapVisual() {
  return (
    <div className="relative mx-auto h-full w-full max-w-[280px] rounded-t-xl border border-b-0 border-border bg-surface p-3">
      <div className="h-2.5 w-1/3 rounded bg-surface-2" />
      <div className="mt-3 h-2 w-4/5 rounded bg-surface-2" />
      <div className="mt-1.5 h-2 w-3/5 rounded bg-surface-2" />
      <div className="mt-3 h-7 w-24 rounded-lg bg-accent-soft" />
      <span className="absolute top-[54%] left-[22%] size-9 rounded-full bg-series-3/25 blur-[2px]" />
      <span className="absolute top-[58%] left-[25%] size-4 rounded-full bg-series-3/50" />
      <span className="absolute top-[18%] right-[18%] size-6 rounded-full bg-series-3/20 blur-[2px]" />
    </div>
  );
}

function ReplayVisual() {
  return (
    <ol className="flex flex-col gap-2 text-[12.5px]">
      {["/", "/pricing", "/signup", "Purchase"].map((p, i, all) => (
        <li key={p} className="flex items-center gap-3">
          <span
            className={`flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
              i === all.length - 1 ? "bg-good-soft text-good" : "bg-surface text-muted"
            }`}
          >
            {i + 1}
          </span>
          <span className="truncate rounded-lg bg-surface px-2.5 py-1 font-mono text-[12px]">{p}</span>
        </li>
      ))}
    </ol>
  );
}

function GoalsVisual() {
  return (
    <div className="flex flex-wrap content-end gap-2">
      {["Viewed pricing", "Read the blog", "Opened signup", "Signup", "Purchase"].map((g) => (
        <span key={g} className="inline-flex h-8 items-center gap-2 rounded-[9px] border border-border bg-surface px-3 text-[12.5px] font-medium">
          <span aria-hidden className="size-1.5 rounded-full bg-good" />
          {g}
        </span>
      ))}
    </div>
  );
}

const BIG: { feature: (typeof FEATURES)[number]; kicker: string; tone: string; visual: ReactNode; flush?: boolean }[] = [
  { feature: FEATURES[0], kicker: "Conversion", tone: "text-series-1", visual: <FunnelVisual /> },
  { feature: FEATURES[1], kicker: "Behaviour", tone: "text-series-3", visual: <HeatmapVisual />, flush: true },
  { feature: FEATURES[2], kicker: "Journeys", tone: "text-accent", visual: <ReplayVisual /> },
  { feature: FEATURES[3], kicker: "No code", tone: "text-good", visual: <GoalsVisual /> },
];

const PRIVACY: { label: string; icon: string }[] = [
  { label: "No cookies by default", icon: "M9 12l2 2 4-4M12 3l8 3v6c0 5-3.4 8.3-8 9.5C7.4 20.3 4 17 4 12V6z" },
  { label: "No IP addresses", icon: "M12 21a9 9 0 100-18 9 9 0 000 18zM5.6 5.6l12.8 12.8" },
  { label: "No cross-site tracking", icon: "M8 7h11l-3-3M16 17H5l3 3" },
  { label: "Bots filtered for you", icon: "M3 4h18l-7 8v6l-4 2v-8z" },
  { label: "One script tag", icon: "M13 2L4 14h7l-1 8 9-12h-7z" },
];

export default function Home() {
  return (
    <div className="flex flex-1 flex-col overflow-x-hidden bg-bg">
      <JsonLd
        data={{
          "@graph": [
            {
              "@type": "SoftwareApplication",
              name: SITE_NAME,
              alternateName: "Keen",
              keywords: KEYWORDS.join(", "),
              url: SITE_URL,
              applicationCategory: "BusinessApplication",
              operatingSystem: "Web",
              description: DESCRIPTION,
              image: `${SITE_URL}/opengraph-image`,
              featureList: FEATURES.map((f) => `${f.title}: ${f.body}`),
              publisher: { "@id": `${SITE_URL}/#organization` },
            },
            { "@type": "Organization", "@id": `${SITE_URL}/#organization`, name: SITE_NAME, alternateName: "Keen", url: SITE_URL, logo: `${SITE_URL}/logo.png` },
            { "@type": "WebSite", name: SITE_NAME, url: SITE_URL, description: DESCRIPTION },
            {
              "@type": "FAQPage",
              mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
            },
          ],
        }}
      />
      <Suspense>
        <AccountDeletedNotice />
      </Suspense>

      <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-bg/85 backdrop-blur-md">
        <div className={`${WRAP} flex h-[72px] items-center gap-6`}>
          <Logo className="text-[19px] font-extrabold tracking-[-0.02em]" />
          <nav aria-label="Main" className="hidden flex-1 items-center justify-center gap-1 text-[14.5px] font-medium md:flex">
            {[
              ["#features", "Features"],
              ["#how", "How it works"],
              ["#demo", "Demo"],
              ...(SHOW_PRICING ? [["#pricing", "Pricing"]] : []),
              ["#faq", "FAQ"],
              ["/docs", "Docs"],
            ].map(([href, label]) => (
              <a key={href} href={href} className="rounded-lg px-3 py-2.5 text-muted transition-colors hover:text-text">
                {label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 md:ml-0">
            <LandingHeaderActions />
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className={`${WRAP} pt-8 pb-10 sm:pt-12`}>
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[1.05fr_1fr]">
            <div className="flex min-w-0 flex-col items-start">
              <span className="inline-flex h-8 items-center gap-2 rounded-full border border-border bg-surface px-3.5 text-[13px] font-semibold text-muted">
                <span aria-hidden className="size-[7px] rounded-full bg-good" />
                Measure websites, not people
              </span>
              <h1 className="mt-5 max-w-[620px] text-[40px] leading-[1.04] font-extrabold tracking-[-0.04em] text-balance sm:text-[52px] lg:text-[58px]">
                Traffic in. Revenue out, <span className="text-accent">without tracking anyone</span>
              </h1>
              <p className="mt-4 max-w-[540px] text-base leading-relaxed text-muted sm:text-[18.5px]">
                Keen Analytics is privacy-first, cookie-free web analytics that turns traffic into revenue insights. See which
                sources, campaigns and pages bring paying customers, without cookies or personal data.
              </p>
              <div className="mt-7 flex w-full flex-wrap items-center gap-2.5">
                <PrimaryCTA label="Start free trial" className={`${CTA} h-[52px]`} />
                <a href="#demo" className={`${GHOST} h-[52px]`}>
                  <Icon d="M8 5v14l11-7z" className="size-3.5 fill-current" />
                  Try the live demo
                </a>
              </div>
              <p className="mt-3.5 flex flex-wrap gap-x-3 gap-y-1 text-[13.5px] text-muted">
                <span>Set up in minutes</span>
                <span aria-hidden>·</span>
                <span>No card needed</span>
                <span aria-hidden>·</span>
                <span>~1.2 KB · 0 cookies</span>
              </p>
            </div>
            <LandingHeroPreview />
          </div>
        </section>

        {/* Interactive demo */}
        <section id="demo" className={`${WRAP} scroll-mt-24 pt-10`}>
          <div className="mx-auto mb-8 max-w-xl text-center">
            <Eyebrow>Real-time insights</Eyebrow>
            <h2 className="mt-2 text-2xl font-extrabold tracking-[-0.02em] sm:text-[28px]">Click around, it&rsquo;s the real dashboard</h2>
            <p className="mt-2 text-sm text-muted">
              Your traffic, conversions and revenue in one place. Change the period, hover the chart, or click a source to filter.
              Sample data.
            </p>
          </div>
          <div className="relative mx-auto max-w-[1100px]">
            <LazyLandingDemo />
          </div>
        </section>

        {/* Privacy promises */}
        <section aria-label="Privacy" className={`${WRAP} pt-12 pb-4`}>
          <ul className="flex flex-wrap justify-center gap-3">
            {PRIVACY.map((p) => (
              <li
                key={p.label}
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-border bg-surface px-4 text-[14.5px] font-semibold"
              >
                <span className="text-accent">
                  <Icon d={p.icon} className="size-[17px]" />
                </span>
                {p.label}
              </li>
            ))}
          </ul>
        </section>

        {/* How it works */}
        <section id="how" className={`${WRAP} scroll-mt-24 pt-20 sm:pt-24`}>
          <div className="mx-auto mb-10 max-w-[640px] text-center">
            <Eyebrow>How it works</Eyebrow>
            <h2 className={H2}>Find revenue opportunities in 3 steps</h2>
          </div>
          <LandingSteps />
        </section>

        {/* Features */}
        <section id="features" className={`${WRAP} scroll-mt-24 pt-20 sm:pt-28`}>
          <div className="mx-auto mb-10 max-w-[680px] text-center">
            <Eyebrow>Why Keen Analytics</Eyebrow>
            <h2 className={H2}>Everything you need, nothing you don&rsquo;t</h2>
            <p className={LEAD}>Powerful, simple and privacy-friendly analytics, from first visit to first payment.</p>
          </div>
          <div className="grid grid-cols-1 gap-[18px] md:grid-cols-2">
            {BIG.map(({ feature: f, kicker, tone, visual, flush }) => (
              <article key={f.title} className="flex flex-col gap-2.5 overflow-hidden rounded-[20px] border border-border bg-surface px-6 pt-6 sm:px-[26px] sm:pt-[26px]">
                <p className={`text-[13px] font-bold ${tone}`}>{kicker}</p>
                <h3 className="text-[22px] font-bold tracking-[-0.02em]">{f.title}</h3>
                <p className="text-[14.5px] leading-relaxed text-muted">{f.body}</p>
                <a href="#demo" className="text-sm font-semibold text-accent hover:text-accent-strong">
                  See it in the demo <span aria-hidden>→</span>
                </a>
                <div
                  aria-hidden
                  className={`mt-3 flex h-[170px] flex-col justify-end rounded-t-[14px] border border-b-0 border-border/70 bg-surface-2/60 px-[18px] pt-[18px] ${flush ? "" : "pb-[18px]"}`}
                >
                  {visual}
                </div>
              </article>
            ))}
          </div>
          <div className="mt-[18px] grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.slice(4).map((f) => (
              <div key={f.title} className="flex flex-col gap-2.5 rounded-2xl border border-border bg-surface p-5">
                <span className="flex size-10 items-center justify-center rounded-[11px] bg-accent-soft text-accent">
                  <Icon d={f.icon} className="size-[19px]" />
                </span>
                <h3 className="text-base font-bold">{f.title}</h3>
                <p className="text-sm leading-relaxed text-muted">{f.body}</p>
              </div>
            ))}
          </div>
          <div className="mt-8 flex items-center justify-center gap-3">
            <Mascot className="w-16" />
            <p className="text-lg font-bold tracking-[-0.01em]">
              Better insights. <span className="text-accent">Happier visitors.</span>
            </p>
          </div>
        </section>

        {/* Live globe */}
        <section id="globe" className={`${WRAP} scroll-mt-24 pt-20 sm:pt-28`}>
          <div className="grid grid-cols-1 items-center gap-10 rounded-[20px] border border-border bg-surface p-6 sm:p-10 lg:grid-cols-[1fr_1.3fr]">
            <div className="flex flex-col items-start">
              <Eyebrow>Global reach</Eyebrow>
              <h2 className={H2}>Watch visitors arrive</h2>
              <p className={`${LEAD} max-w-md`}>
                A live view of where your visitors come from, on the same 3D globe as your dashboard. Grouped by country or
                region, never a single person.
              </p>
              <ul className="mt-6 flex flex-wrap gap-2.5">
                {[
                  ["Countries", "Live by country & region"],
                  ["Real time", "Updates every few seconds"],
                  ["Private", "Small groups hidden"],
                ].map(([v, l]) => (
                  <li key={v} className="rounded-[14px] bg-surface-2 px-4 py-2.5">
                    <div className="text-sm font-bold">{v}</div>
                    <div className="text-xs text-muted">{l}</div>
                  </li>
                ))}
              </ul>
              {/* Kee, pointing the way to the globe (not over it: badges and map controls live there) */}
              <Mascot className="mt-6 hidden w-40 lg:block" />
            </div>
            <div className="relative min-w-0">
              <LandingGlobe />
            </div>
          </div>
        </section>

        {/* Integrations */}
        <section id="integrations" className={`${WRAP} scroll-mt-24 pt-20 sm:pt-28`}>
          <LandingIntegrations />
        </section>

        {/* Install + facts */}
        <section id="privacy" className={`${WRAP} scroll-mt-24 pt-20 sm:pt-28`}>
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[1fr_1.15fr]">
            <div className="flex flex-col items-start">
              <Eyebrow>Get started fast</Eyebrow>
              <h2 className={H2}>Fits your stack</h2>
              <p className={`${LEAD} max-w-md`}>
                Paste one script tag, or install the{" "}
                <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[0.9em] text-text">keen-analytics</code> package
                for React, Vue, Angular and more. No engineering project required.
              </p>
              <div className="mt-6 flex flex-wrap gap-2.5">
                <Link href="/docs" className={CTA}>
                  Install in under 5 min
                </Link>
                <Link href="/docs/guide" className={GHOST}>
                  View docs
                </Link>
              </div>
              <ul className="mt-8 grid w-full grid-cols-2 gap-2.5 sm:grid-cols-3">
                {[
                  ["~1.2 KB", "One script"],
                  ["Seconds", "From visit to dashboard"],
                  ["0 cookies", "By default"],
                  ["No IPs", "Never stored"],
                  ["Bots out", "Filtered for you"],
                  ["Yours", "Export anytime"],
                ].map(([v, l]) => (
                  <li key={v} className="rounded-[14px] border border-border bg-surface px-3.5 py-3">
                    <div className="text-[15px] font-bold">{v}</div>
                    <div className="mt-0.5 text-xs text-muted">{l}</div>
                  </li>
                ))}
              </ul>
            </div>
            <div className="min-w-0 overflow-hidden rounded-[18px] bg-[#1a1a19] font-mono text-[12.5px] text-[#e9e7e1]">
              <div className="flex items-center gap-4 border-b border-white/10 px-5 py-3 text-[11.5px] text-white/60">
                <span className="text-white">npm</span>
                <span>script tag</span>
                <span className="ml-auto text-emerald-300">~1.2 KB · 0 cookies</span>
              </div>
              <div className="space-y-1 overflow-x-auto p-5 leading-relaxed whitespace-nowrap">
                <div>
                  <span className="text-white/50">$</span> npm install <span className="text-emerald-300">keen-analytics</span>
                </div>
                <div className="pt-3 text-white/50">{"// app/layout.tsx"}</div>
                <div>
                  <span className="text-pink-300">import</span> {"{ "}
                  <span className="text-indigo-300">KeenAnalytics</span>
                  {" }"} <span className="text-pink-300">from</span>{" "}
                  <span className="text-emerald-300">&quot;keen-analytics/react&quot;</span>;
                </div>
                <div>
                  &lt;<span className="text-indigo-300">KeenAnalytics</span> site=
                  <span className="text-emerald-300">&quot;your-site-id&quot;</span> /&gt;
                </div>
                <div className="pt-3 text-[11.5px] whitespace-normal text-white/50">
                  Add once. Data appears within seconds; Web Vitals and heatmaps switch on from your dashboard.
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Pricing */}
        {SHOW_PRICING && (
          <section id="pricing" className={`${WRAP} scroll-mt-24 pt-20 sm:pt-28`}>
            <div className="mx-auto mb-8 max-w-[640px] text-center">
              <Eyebrow>Pricing</Eyebrow>
              <h2 className={H2}>Simple plans that grow with you</h2>
            </div>
            <LandingPricing />
          </section>
        )}

        {/* FAQ */}
        <section id="faq" className="mx-auto w-full max-w-[820px] scroll-mt-24 px-4 pt-20 sm:px-6 sm:pt-28">
          <div className="mb-8 text-center">
            <Eyebrow>FAQ</Eyebrow>
            <h2 className={H2}>Questions, answered</h2>
          </div>
          <div className="flex flex-col gap-2">
            {FAQ.map((f) => (
              <details key={f.q} className="group rounded-[14px] border border-border bg-surface [&_summary::-webkit-details-marker]:hidden">
                <summary className="flex min-h-11 cursor-pointer items-center gap-3 rounded-[14px] px-[18px] py-4 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--ring)">
                  <h3 className="flex-1 text-[15px] font-semibold">{f.q}</h3>
                  <svg
                    aria-hidden
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className="size-4 shrink-0 text-muted transition-transform group-open:rotate-45"
                  >
                    <path d="M12 5v14M5 12h14" strokeLinecap="round" />
                  </svg>
                </summary>
                <p className="px-[18px] pb-[18px] text-[14.5px] leading-relaxed text-muted">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Closing CTA */}
        <section className={`${WRAP} pt-36 pb-20 sm:pb-24`}>
          <div className="mx-auto max-w-[760px] rounded-[20px] border border-border bg-surface px-6 pt-0 pb-12 text-center sm:px-8 sm:pb-14">
            <Mascot className="mx-auto -mt-[100px] mb-3 w-[150px]" />
            <h2 className="text-[32px] leading-[1.1] font-extrabold tracking-[-0.03em] text-balance sm:text-[40px]">
              Ready to see what&rsquo;s working?
            </h2>
            <p className={LEAD}>Set up in minutes. No card needed.</p>
            <div className="mt-7 flex flex-wrap justify-center gap-2.5">
              <PrimaryCTA label="Start free trial" className={CTA} />
              <a href="#demo" className={GHOST}>
                View live demo
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-surface">
        <div className={`${WRAP} flex flex-wrap gap-10 py-11`}>
          <div className="min-w-[240px] flex-[2_1_260px]">
            <Logo className="text-lg font-extrabold tracking-[-0.02em]" />
            <p className="mt-2 max-w-[300px] text-sm leading-relaxed text-muted">
              Privacy-first revenue analytics. Measure websites, not people.
            </p>
          </div>
          {[
            {
              title: "Product",
              links: [
                ["#features", "Features"],
                ...(SHOW_PRICING ? [["#pricing", "Pricing"]] : []),
                ["#demo", "Live demo"],
                ["/login", "Log in"],
              ],
            },
            {
              title: "Resources",
              links: [
                ["/docs", "Install guide"],
                ["/docs/guide", "Platform guide"],
                ["#faq", "FAQ"],
              ],
            },
            {
              title: "Legal",
              links: [
                ["/terms", "Terms"],
                ["/privacy", "Privacy"],
              ],
            },
          ].map((col) => (
            <nav key={col.title} aria-label={col.title} className="flex flex-[1_1_140px] flex-col gap-2.5">
              <p className="text-xs font-bold tracking-[0.06em] text-muted uppercase">{col.title}</p>
              {col.links.map(([href, label]) =>
                href.startsWith("#") ? (
                  <a key={href} href={href} className="text-sm text-muted transition-colors hover:text-text">
                    {label}
                  </a>
                ) : (
                  <Link key={href} href={href} className="text-sm text-muted transition-colors hover:text-text">
                    {label}
                  </Link>
                ),
              )}
            </nav>
          ))}
        </div>
        <div className="border-t border-border/60">
          <div className={`${WRAP} py-5 text-xs text-muted`}>© {new Date().getFullYear()} Keen Analytics. Measure websites, not people.</div>
        </div>
      </footer>
    </div>
  );
}
