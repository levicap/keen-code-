import type { ReactNode } from "react";
import { siRevenuecat, siStripe, type SimpleIcon } from "simple-icons";

// "How it works": three steps, each with a small illustration on top.
// The figures in the third card are an example, not real data.

function Arrow() {
  return (
    <div aria-hidden className="hidden items-center justify-center text-muted lg:flex">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-5">
        <path d="M5 12h14m-5-5 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

function StepCard({ n, title, body, children }: { n: number; title: string; body: string; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-3xl border border-border bg-surface-2/60 p-1.5 shadow-sm">
      <div className="h-48 overflow-hidden rounded-[1.1rem] border border-border/70">{children}</div>
      <div className="px-5 pt-5 pb-6">
        <h3 className="text-lg font-bold tracking-tight">
          {n}. {title}
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
      </div>
    </div>
  );
}

function CodeVisual() {
  return (
    <div className="flex h-full items-center bg-[#16171d] px-6 font-mono text-[13px] leading-7 whitespace-nowrap text-[#eaebf0]">
      <div>
        <span className="text-pink-400">&lt;script</span>
        <br />
        &nbsp;&nbsp;<span className="text-indigo-300">defer</span>
        <br />
        &nbsp;&nbsp;<span className="text-indigo-300">data-site</span>=<span className="text-emerald-300">&quot;your-site-id&quot;</span>
        <br />
        &nbsp;&nbsp;<span className="text-indigo-300">src</span>=<span className="text-emerald-300">&quot;https://c.getkeen.cc/js/a.js&quot;</span>
        <br />
        <span className="text-pink-400">&gt;&lt;/script&gt;</span>
      </div>
    </div>
  );
}

function Tile({ label, className, children }: { label: string; className: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <div className={`flex size-20 items-center justify-center rounded-2xl text-3xl font-extrabold text-white shadow-lg ${className}`}>
        {children}
      </div>
      <span className="text-xs font-semibold text-muted">{label}</span>
    </div>
  );
}

// The brand's official mark (Simple Icons), in white on its colour.
function BrandMark({ icon }: { icon: SimpleIcon }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-10" fill="#fff">
      <path d={icon.path} />
    </svg>
  );
}

function ConnectVisual() {
  return (
    <div className="flex h-full items-center justify-center gap-6 bg-gradient-to-b from-surface to-surface-2">
      <Tile label="Stripe" className="bg-[#635BFF]">
        <BrandMark icon={siStripe} />
      </Tile>
      <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-5 text-muted">
        <path d="M8 7h11m0 0-3-3m3 3-3 3M16 17H5m0 0 3 3m-3-3 3-3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <Tile label="RevenueCat" className="bg-[#F2545B]">
        <BrandMark icon={siRevenuecat} />
      </Tile>
    </div>
  );
}

// Example rows: visitors (bar length) and revenue share per source.
const SOURCES: { name: string; visitors: number; revenue: number }[] = [
  { name: "Direct", visitors: 92, revenue: 55 },
  { name: "Google", visitors: 64, revenue: 78 },
  { name: "X", visitors: 40, revenue: 12 },
  { name: "Newsletter", visitors: 26, revenue: 34 },
  { name: "YouTube", visitors: 18, revenue: 20 },
];

function GrowVisual() {
  return (
    <div className="relative h-full bg-surface px-4 py-3">
      <div className="flex justify-between pb-2 text-[10px] font-semibold tracking-wide text-muted uppercase">
        <span>Source</span>
        <span>Visitors · Revenue</span>
      </div>
      <ul className="flex flex-col gap-1.5">
        {SOURCES.map((s) => (
          <li key={s.name} className="relative flex h-5 items-center text-[11px] font-medium">
            <span aria-hidden className="absolute inset-y-0 left-0 rounded bg-series-1/15" style={{ width: `${s.visitors}%` }} />
            <span aria-hidden className="absolute inset-y-0 right-0 rounded bg-series-2/20" style={{ width: `${s.revenue / 2}%` }} />
            <span className="relative pl-1.5">{s.name}</span>
          </li>
        ))}
      </ul>
      <div className="absolute right-4 bottom-3 w-44 rounded-xl border border-border bg-surface p-3 text-[11px] shadow-xl">
        <p className="mb-2 font-semibold">Google</p>
        <p className="flex justify-between">
          <span className="flex items-center gap-1.5 text-muted">
            <span aria-hidden className="size-2 rounded-sm bg-series-1" />
            Visitors
          </span>
          <span className="font-semibold tabular-nums">583</span>
        </p>
        <p className="mt-1 flex justify-between">
          <span className="flex items-center gap-1.5 text-muted">
            <span aria-hidden className="size-2 rounded-sm bg-series-2" />
            Revenue
          </span>
          <span className="font-semibold tabular-nums">$398</span>
        </p>
        <div className="my-2 h-px bg-border" />
        <p className="flex justify-between text-muted">
          Revenue/visitor <span className="font-semibold text-text tabular-nums">$0.68</span>
        </p>
      </div>
    </div>
  );
}

export function LandingSteps() {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_auto_1fr_auto_1fr] lg:gap-4">
      <StepCard
        n={1}
        title="Install Keen Analytics"
        body="Add one script tag to your site in under a minute, or npm install keen-analytics for React, Vue and more. About 1.2 KB, and extras like heatmaps switch on from your dashboard."
      >
        <CodeVisual />
      </StepCard>
      <Arrow />
      <StepCard
        n={2}
        title="Connect revenue data"
        body="Link Stripe with a read-only key, or RevenueCat for app purchases, so every payment is credited to the traffic that brought it."
      >
        <ConnectVisual />
      </StepCard>
      <Arrow />
      <StepCard
        n={3}
        title="Grow your business"
        body="See which sources, campaigns and pages bring paying customers, where people drop off, and put your effort where it pays."
      >
        <GrowVisual />
      </StepCard>
    </div>
  );
}
