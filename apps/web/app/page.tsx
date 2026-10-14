import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Caveat } from "next/font/google";
import Image from "next/image";
import mascot from "@/public/mascot/kee-k.webp";
import { JsonLd } from "@/components/json-ld";
import { Logo } from "@/components/ui";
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
    title: "Funnels & journeys",
    body: "See where people drop off and find what's blocking growth.",
    icon: "M3 4h18l-7 8v6l-4 2v-8L3 4z",
    tone: "bg-accent-soft text-accent",
  },
  {
    title: "Heatmaps & scroll depth",
    body: "See what visitors click and how far they read.",
    icon: "M12 22c4-3 7-6.5 7-11a7 7 0 00-14 0c0 4.5 3 8 7 11zM12 14a3 3 0 100-6 3 3 0 000 6z",
    tone: "bg-good/10 text-good",
  },
  {
    title: "Visit replays",
    body: "Play back a visit from first page to purchase.",
    icon: "M8 5v14l11-7z",
    tone: "bg-accent-soft text-accent",
  },
  {
    title: "Goals",
    body: "Turn sign-ups, clicks and purchases into conversions, no code needed.",
    icon: "M12 21a9 9 0 100-18 9 9 0 000 18zm0-4a5 5 0 100-10 5 5 0 000 10zm0-4a1 1 0 100-2 1 1 0 000 2z",
    tone: "bg-good/10 text-good",
  },
  {
    title: "Real-time insights",
    body: "A live globe and automatic insights that explain what changed.",
    icon: "M13 10V3L4 14h7v7l9-11h-7z",
    tone: "bg-sky-500/10 text-sky-600",
  },
  {
    title: "Privacy by design",
    body: "No cookies, no IPs stored, no cross-site tracking. Just real people.",
    icon: "M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z",
    tone: "bg-accent-soft text-accent",
  },
  {
    title: "Easy setup",
    body: "One script tag. Works with React, Next.js, Vue, Angular, Svelte and more.",
    icon: "M8 9l-4 3 4 3m8-6l4 3-4 3M13 5l-2 14",
    tone: "bg-good/10 text-good",
  },
  {
    title: "Share & export",
    body: "Share a public dashboard by link, and export your data anytime.",
    icon: "M4 12v7a1 1 0 001 1h14a1 1 0 001-1v-7M16 6l-4-4-4 4M12 2v13",
    tone: "bg-sky-500/10 text-sky-600",
  },
];


// Handwritten accent in the features grid.
const hand = Caveat({ subsets: ["latin"], weight: "600", display: "swap" });

export default function Home() {
  return (
    <div className="flex flex-1 flex-col overflow-x-hidden">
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

      <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-surface/80 backdrop-blur-md">
        <div className="mx-auto flex h-18 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Logo className="text-xl font-extrabold" />
          <nav aria-label="Main" className="hidden items-center gap-9 md:flex">
            {[
              ["#features", "Features"],
              ["#demo", "Demo"],
              ...(SHOW_PRICING ? [["#pricing", "Pricing"]] : []),
              ["/docs", "Docs"],
            ].map(([href, label]) => (
              <a key={href} href={href} className="text-sm font-semibold text-muted transition-colors hover:text-accent">
                {label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-4">
            <LandingHeaderActions />
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden pt-14 pb-16 sm:pt-20 lg:pt-24 lg:pb-24">
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-14 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
            <div className="space-y-6">
              <h1 className="text-4xl leading-[1.1] font-extrabold tracking-tight text-balance sm:text-5xl lg:text-[3.4rem]">
                Traffic in. Revenue out,{" "}
                <span className="bg-gradient-to-r from-accent to-sky-500 bg-clip-text text-transparent">without tracking anyone</span>
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-muted sm:text-lg">
                Keen Analytics is privacy-first, cookie-free web analytics that turns traffic into revenue insights. See which
                sources, campaigns and pages bring paying customers, without cookies or personal data.
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <PrimaryCTA className="inline-flex items-center gap-2 rounded-full bg-accent px-7 py-3.5 text-sm font-bold text-on-accent shadow-lg shadow-accent/25 transition-all hover:bg-accent-strong hover:shadow-xl" />
                <a
                  href="#demo"
                  className="inline-flex items-center gap-2.5 rounded-full border border-border bg-surface px-6 py-3.5 text-sm font-semibold shadow-sm transition-all hover:bg-surface-2"
                >
                  <span className="flex size-5 items-center justify-center rounded-full bg-accent-soft text-accent">
                    <svg aria-hidden className="ml-0.5 size-3 fill-current" viewBox="0 0 24 24">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </span>
                  Try the live demo
                </a>
              </div>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs font-medium text-muted sm:text-sm">
                <Check>No cookies by default</Check>
                <Check>No IP addresses</Check>
                <Check>No cross-site tracking</Check>
                <Check>One script tag</Check>
              </div>
            </div>
            <LandingHeroPreview />
          </div>
        </section>

        {/* Interactive demo */}
        <section id="demo" className="scroll-mt-20 border-t border-border/60 bg-surface-2/40 py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto mb-8 max-w-xl text-center">
              <Eyebrow>Real-time insights</Eyebrow>
              <h2 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Click around, it&rsquo;s the real dashboard</h2>
              <p className="mt-1.5 text-sm text-muted">
                Your traffic, conversions and revenue in one place. Change the period, hover the chart, or click a source to filter.
                Sample data.
              </p>
            </div>
            <LazyLandingDemo />
          </div>
        </section>

        {/* Live globe */}
        <section id="globe" className="scroll-mt-20 py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="relative grid grid-cols-1 items-center gap-10 overflow-hidden rounded-3xl bg-gradient-to-br from-[#5b50ff] via-[#6d63ff] to-[#8b84ff] p-6 text-white shadow-xl shadow-accent/20 sm:p-10 lg:grid-cols-[1fr_1.3fr]">
              <div aria-hidden className="pointer-events-none absolute -top-24 -left-24 size-80 rounded-full bg-white/10 blur-3xl" />
              <div className="relative space-y-4">
                <span className="text-xs font-bold tracking-wider text-white/80 uppercase">Global reach</span>
                <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Watch visitors arrive</h2>
                <p className="max-w-md text-sm leading-relaxed text-white/85 sm:text-base">
                  A live view of where your visitors come from, on the same 3D globe as your dashboard. Grouped by country or
                  region, never a single person.
                </p>
                <div className="flex flex-wrap gap-3 pt-2">
                  {[
                    ["Countries", "Live by country & region"],
                    ["Real time", "Updates every few seconds"],
                    ["Private", "Small groups hidden"],
                  ].map(([v, l]) => (
                    <div key={v} className="rounded-xl bg-white px-4 py-2.5 text-[#16171d] shadow-md">
                      <div className="text-sm font-extrabold">{v}</div>
                      <div className="text-[11px] text-[#5d6170]">{l}</div>
                    </div>
                  ))}
                </div>
                {/* Kee, pointing the way to the globe (not over it: badges and map controls live there) */}
                <Image src={mascot} alt="" sizes="200px" className="hidden w-44 pt-4 drop-shadow-2xl lg:block" />
              </div>
              <div className="relative">
                <LandingGlobe />
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-20 border-t border-border/60 bg-surface py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto mb-12 max-w-2xl space-y-2 text-center">
              <Eyebrow>Why Keen Analytics</Eyebrow>
              <h2 className="text-3xl font-extrabold tracking-tight">Everything you need, nothing you don&rsquo;t</h2>
              <p className="text-sm text-muted">Powerful, simple and privacy-friendly analytics, from first visit to first payment.</p>
            </div>
            <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[1fr_15rem]">
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              {FEATURES.map((p) => (
                <div
                  key={p.title}
                  className="space-y-2.5 rounded-2xl border border-border/70 bg-surface-2/50 p-4 transition-all hover:border-accent/40 hover:shadow-lg sm:space-y-3 sm:p-5"
                >
                  <div className={`flex size-9 items-center justify-center rounded-xl ${p.tone}`}>
                    <svg aria-hidden className="size-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path d={p.icon} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" />
                    </svg>
                  </div>
                  <h3 className="text-sm font-bold">{p.title}</h3>
                  <p className="text-xs leading-relaxed text-muted">{p.body}</p>
                </div>
              ))}
            </div>
              <div className="flex flex-col items-center gap-2">
                <p className={`${hand.className} -rotate-6 text-center text-3xl leading-tight text-accent`}>
                  Better insights.
                  <br />
                  Happier visitors.
                </p>
                <Image src={mascot} alt="" sizes="240px" className="w-48 drop-shadow-xl lg:w-56" />
              </div>
            </div>
          </div>
        </section>

        {/* Integrations */}
        <section id="integrations" className="scroll-mt-20 bg-surface-2/40 py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <LandingIntegrations />
          </div>
        </section>

        {/* Install + facts */}
        <section id="privacy" className="scroll-mt-20 py-16 sm:py-20">
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 sm:px-6 lg:grid-cols-[1fr_1.3fr_1.1fr] lg:px-8">
            <div className="space-y-4">
              <Eyebrow>Get started fast</Eyebrow>
              <h2 className="text-3xl font-extrabold tracking-tight">Fits your stack</h2>
              <p className="text-sm leading-relaxed text-muted">
                Paste one script tag, or install the <code className="rounded bg-surface-2 px-1.5 py-0.5 text-text">keen-analytics</code>{" "}
                package for React, Vue, Angular and more. No engineering project required.
              </p>
              <div className="flex flex-wrap gap-3">
                <Link
                  href="/docs"
                  className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent shadow-md shadow-accent/20 hover:bg-accent-strong"
                >
                  Install in under 5 min
                </Link>
                <Link
                  href="/docs/guide"
                  className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-5 py-2.5 text-sm font-semibold hover:bg-surface-2"
                >
                  View docs
                </Link>
              </div>
            </div>
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#16171d] font-mono text-xs text-[#eaebf0] shadow-xl">
              <div className="flex items-center gap-4 border-b border-white/10 px-4 py-2.5 text-[11px] text-white/60">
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
                  <span className="text-pink-400">import</span> {"{ "}
                  <span className="text-indigo-300">KeenAnalytics</span>
                  {" }"} <span className="text-pink-400">from</span>{" "}
                  <span className="text-emerald-300">&quot;keen-analytics/react&quot;</span>;
                </div>
                <div>
                  &lt;<span className="text-indigo-300">KeenAnalytics</span> site=
                  <span className="text-emerald-300">&quot;your-site-id&quot;</span> /&gt;
                </div>
                <div className="pt-3 text-[11px] text-white/50">
                  Add once. Data appears within seconds; Web Vitals and heatmaps switch on from your dashboard.
                </div>
              </div>
            </div>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {[
                ["~1.2 KB", "One script"],
                ["Seconds", "From visit to dashboard"],
                ["0 cookies", "By default"],
                ["No IPs", "Never stored"],
                ["Bots out", "Filtered for you"],
                ["Yours", "Export anytime"],
              ].map(([v, l]) => (
                <li key={v} className="rounded-xl border border-border bg-surface p-3 text-center">
                  <div className="text-base font-extrabold">{v}</div>
                  <div className="mt-0.5 text-[11px] text-muted">{l}</div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-20 border-t border-border/60 bg-surface py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto mb-10 max-w-xl text-center">
              <Eyebrow>How it works</Eyebrow>
              <h2 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Find revenue opportunities in 3 steps</h2>
            </div>
            <LandingSteps />
          </div>
        </section>

        {/* Pricing */}
        {SHOW_PRICING && (
          <section id="pricing" className="scroll-mt-20 border-t border-border/60 bg-surface-2/50 py-16 sm:py-20">
            <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
              <div className="mx-auto mb-8 max-w-xl text-center">
                <Eyebrow>Pricing</Eyebrow>
                <h2 className="mt-1 text-3xl font-extrabold tracking-tight">Simple plans that grow with you</h2>
              </div>
              <LandingPricing />
            </div>
          </section>
        )}

        {/* FAQ */}
        <section id="faq" className="scroll-mt-20 border-t border-border/60 bg-surface-2/40 py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto mb-10 max-w-xl text-center">
              <Eyebrow>FAQ</Eyebrow>
              <h2 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Questions, answered</h2>
            </div>
            <div className="grid grid-cols-1 gap-x-8 md:grid-cols-2">
              {[FAQ.slice(0, Math.ceil(FAQ.length / 2)), FAQ.slice(Math.ceil(FAQ.length / 2))].map((col, i) => (
                <div key={i} className="divide-y divide-border border-y border-border md:border-y-0">
                  {col.map((f) => (
                    <details key={f.q} className="group py-4 [&_summary::-webkit-details-marker]:hidden">
                      <summary className="flex cursor-pointer items-center justify-between gap-4 font-semibold select-none">
                        <h3 className="text-sm">{f.q}</h3>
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
                      <p className="mt-2 text-sm leading-relaxed text-muted">{f.a}</p>
                    </details>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Closing CTA + footer */}
      <footer className="bg-gradient-to-r from-[#16171d] via-[#1e1b4b] to-[#16171d] text-white">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-6 px-4 py-12 sm:px-6 md:flex-row lg:px-8">
          <div className="flex flex-col items-center gap-6 text-center md:flex-row md:text-left">
            <Logo className="text-lg [&_span]:text-white" />
            <div>
              <p className="text-lg font-bold tracking-tight sm:text-xl">Ready to see what&rsquo;s working?</p>
              <p className="mt-1 text-xs text-white/70 sm:text-sm">Set up in minutes. No card needed.</p>
            </div>
          </div>
          <PrimaryCTA className="inline-flex shrink-0 items-center gap-2 rounded-full bg-[#5b50ff] px-6 py-3 text-sm font-bold text-white shadow-md transition-all hover:bg-[#4a3ff0]" />
        </div>
        <div className="border-t border-white/10">
          <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 py-6 text-xs text-white/60 sm:flex-row sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-center justify-center gap-6 font-medium">
              <a href="#features" className="hover:text-white">
                Features
              </a>
              {SHOW_PRICING && (
                <a href="#pricing" className="hover:text-white">
                  Pricing
                </a>
              )}
              <Link href="/docs" className="hover:text-white">
                Install guide
              </Link>
              <Link href="/docs/guide" className="hover:text-white">
                Platform guide
              </Link>
              <a href="#faq" className="hover:text-white">
                FAQ
              </a>
              <Link href="/terms" className="hover:text-white">
                Terms
              </Link>
              <Link href="/privacy" className="hover:text-white">
                Privacy
              </Link>
              <Link href="/login" className="hover:text-white">
                Log in
              </Link>
            </div>
            <div>© {new Date().getFullYear()} Keen Analytics. Measure websites, not people.</div>
          </div>
        </div>
      </footer>
    </div>
  );
}
