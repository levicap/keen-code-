import type { ReactNode } from "react";
import { siRevenuecat, siStripe, type SimpleIcon } from "simple-icons";

// "How it works": three steps, each with a small illustration below.
// The figures in the third card are an example, not real data.

function StepCard({ n, title, body, children }: { n: number; title: string; body: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-3.5 rounded-[20px] border border-border bg-surface p-6">
      <span className="text-[13px] font-bold text-accent">Step {n}</span>
      <h3 className="text-xl font-bold tracking-[-0.01em]">{title}</h3>
      <p className="text-[14.5px] leading-relaxed text-muted">{body}</p>
      <div className="mt-auto pt-1">{children}</div>
    </div>
  );
}

function CodeVisual() {
  return (
    <div className="overflow-x-auto rounded-xl bg-[#1a1a19] p-4 font-mono text-[12.5px] leading-relaxed whitespace-nowrap text-[#e9e7e1]">
      <span className="text-pink-300">&lt;script</span>
      <br />
      &nbsp;&nbsp;<span className="text-indigo-300">defer</span>
      <br />
      &nbsp;&nbsp;<span className="text-indigo-300">data-site</span>=<span className="text-emerald-300">&quot;your-site-id&quot;</span>
      <br />
      &nbsp;&nbsp;<span className="text-indigo-300">src</span>=<span className="text-emerald-300">&quot;https://c.getkeen.cc/js/a.js&quot;</span>
      <br />
      <span className="text-pink-300">&gt;&lt;/script&gt;</span>
    </div>
  );
}

// The brand's official mark (Simple Icons), in white on its colour.
function BrandRow({ icon, name, note, bg }: { icon: SimpleIcon; name: string; note: string; bg: string }) {
  return (
    <div className="flex items-center gap-2.5 rounded-xl bg-surface-2/70 p-3">
      <span aria-hidden className="flex size-[30px] shrink-0 items-center justify-center rounded-lg" style={{ background: bg }}>
        <svg viewBox="0 0 24 24" className="size-4" fill="#fff">
          <path d={icon.path} />
        </svg>
      </span>
      <span className="flex-1 text-sm font-semibold">{name}</span>
      <span className="text-right text-xs text-muted">{note}</span>
    </div>
  );
}

function ConnectVisual() {
  return (
    <div className="flex flex-col gap-2">
      <BrandRow icon={siStripe} name="Stripe" note="Read-only key" bg="#635BFF" />
      <BrandRow icon={siRevenuecat} name="RevenueCat" note="App Store · Google Play · Web" bg="#F2545B" />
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
    <div className="relative rounded-xl bg-surface-2/70 px-3 py-3">
      <div className="flex justify-between pb-2 text-[10px] font-semibold tracking-[0.04em] text-muted uppercase">
        <span>Source</span>
        <span>Visitors · Revenue</span>
      </div>
      <ul className="flex flex-col gap-1">
        {SOURCES.map((s) => (
          <li key={s.name} className="relative flex h-6 items-center text-[11.5px] font-medium">
            <span aria-hidden className="absolute inset-y-[3px] left-0 rounded-[6px] bg-series-1-soft" style={{ width: `${s.visitors}%` }} />
            <span aria-hidden className="absolute inset-y-[3px] right-0 rounded-[6px] bg-series-3-soft" style={{ width: `${s.revenue / 2}%` }} />
            <span className="relative pl-2">{s.name}</span>
          </li>
        ))}
      </ul>
      <div className="absolute right-3 bottom-3 w-40 rounded-xl border border-border bg-surface p-3 text-[11px] shadow-[0_12px_30px_-12px_rgba(0,0,0,0.25)]">
        <p className="mb-1.5 font-semibold">Google</p>
        <p className="flex justify-between">
          <span className="flex items-center gap-1.5 text-muted">
            <span aria-hidden className="size-2 rounded-sm bg-series-1" />
            Visitors
          </span>
          <span className="font-semibold tabular-nums">583</span>
        </p>
        <p className="mt-1 flex justify-between">
          <span className="flex items-center gap-1.5 text-muted">
            <span aria-hidden className="size-2 rounded-sm bg-series-3" />
            Revenue
          </span>
          <span className="font-semibold tabular-nums">$398</span>
        </p>
        <div className="my-1.5 h-px bg-border" />
        <p className="flex justify-between text-muted">
          Revenue/visitor <span className="font-semibold text-text tabular-nums">$0.68</span>
        </p>
      </div>
    </div>
  );
}

export function LandingSteps() {
  return (
    <div className="grid grid-cols-1 gap-[18px] lg:grid-cols-3">
      <StepCard
        n={1}
        title="Install Keen Analytics"
        body="Add one script tag to your site in under a minute, or npm install keen-analytics for React, Vue and more. About 1.2 KB, and extras like heatmaps switch on from your dashboard."
      >
        <CodeVisual />
      </StepCard>
      <StepCard
        n={2}
        title="Connect revenue data"
        body="Link Stripe with a read-only key, or RevenueCat for app purchases, so every payment is credited to the traffic that brought it."
      >
        <ConnectVisual />
      </StepCard>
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
