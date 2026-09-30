"use client";

import { useMemo, useState } from "react";
import { FunnelFlow } from "@/components/board/charts";
import { DimIcon } from "@/components/dim-icon";
import { Flag } from "@/components/flag";
import { avatarSvg } from "@/components/globe/avatar";
import { visitName } from "@/components/globe/live-visitors";
import { TrafficRevenueChart } from "@/components/traffic-revenue-chart";
import { cx } from "@/components/ui";
import { countryName, fmtInt, fmtMoney, fmtPct, type FunnelStep } from "@/lib/stats";

// An interactive dashboard on the landing page, driven entirely by sample
// data generated in the browser (a seeded random walk, so it's the same on
// every visit). Nothing here is real traffic.

const CURRENCY = "USD";
const TZ = "UTC";

type Source = { name: string; share: number; conv: number; aov: number; bounce: number };
const SOURCES: Source[] = [
  { name: "Google", share: 0.34, conv: 0.021, aov: 5900, bounce: 0.41 },
  { name: "Direct", share: 0.22, conv: 0.028, aov: 6400, bounce: 0.38 },
  { name: "X", share: 0.14, conv: 0.006, aov: 4900, bounce: 0.62 },
  { name: "Newsletter", share: 0.1, conv: 0.041, aov: 7900, bounce: 0.29 },
  { name: "ChatGPT", share: 0.09, conv: 0.033, aov: 6900, bounce: 0.33 },
  { name: "Reddit", share: 0.07, conv: 0.009, aov: 4900, bounce: 0.57 },
  { name: "YouTube", share: 0.04, conv: 0.014, aov: 5900, bounce: 0.48 },
];

// Whole dollars: amounts are in cents.
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: CURRENCY, maximumFractionDigits: 0 });
const fmtUsd = (cents: number) => usd.format(cents / 100);

const PERIODS = [
  { id: 7, label: "Last 7 days" },
  { id: 30, label: "Last 30 days" },
  { id: 90, label: "Last 90 days" },
] as const;

// mulberry32: tiny seeded PRNG.
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Day = { t: number; bySource: { visitors: number; revenue: number }[] };

// 90 days of traffic: growth, a weekly rhythm, noise and a few spikes.
function generate(): Day[] {
  const rand = rng(42);
  const today = new Date();
  const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) / 1000;
  const days: Day[] = [];
  for (let i = 89; i >= 0; i--) {
    const t = end - i * 86400;
    const dow = new Date(t * 1000).getUTCDay();
    const weekly = dow === 0 || dow === 6 ? 0.72 : 1;
    const growth = 1 + (89 - i) * 0.006;
    const spike = rand() < 0.05 ? 1.8 : 1;
    const total = 420 * growth * weekly * spike * (0.85 + rand() * 0.3);
    days.push({
      t,
      bySource: SOURCES.map((s) => {
        const visitors = Math.round(total * s.share * (0.8 + rand() * 0.4));
        // Orders vary in value (plans, add-ons, annual billing).
        const orders = Math.round(visitors * s.conv * (0.5 + rand()));
        let revenue = 0;
        for (let o = 0; o < orders; o++) revenue += Math.round((s.aov * (0.6 + rand() * 1.2)) / 100) * 100;
        return { visitors, revenue };
      }),
    });
  }
  return days;
}

type Tab = "sources" | "funnel" | "visitors";

export function LandingDemo() {
  const days = useMemo(() => generate(), []);
  const [period, setPeriod] = useState<number>(30);
  const [source, setSource] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>("sources");

  const slice = days.slice(-period);
  const prev = days.slice(-period * 2, -period);
  const pick = (d: Day) => (source === null ? d.bySource : [d.bySource[source]]);
  const sum = (ds: Day[], k: "visitors" | "revenue") => ds.reduce((a, d) => a + pick(d).reduce((b, s) => b + s[k], 0), 0);

  const visitors = sum(slice, "visitors");
  const revenue = sum(slice, "revenue");
  const prevVisitors = prev.length ? sum(prev, "visitors") : null;
  const prevRevenue = prev.length ? sum(prev, "revenue") : null;
  const orders = Math.round(
    slice.reduce((a, d) => a + pick(d).reduce((b, s, i) => b + s.revenue / (source === null ? SOURCES[i].aov : SOURCES[source].aov), 0), 0),
  );
  const conv = visitors ? orders / visitors : 0;
  const bounce =
    source === null
      ? SOURCES.reduce((a, s) => a + s.bounce * s.share, 0) / SOURCES.reduce((a, s) => a + s.share, 0)
      : SOURCES[source].bounce;

  const perSource = SOURCES.map((s, i) => {
    const v = slice.reduce((a, d) => a + d.bySource[i].visitors, 0);
    const r = slice.reduce((a, d) => a + d.bySource[i].revenue, 0);
    return { name: s.name, index: i, visitors: v, revenue: r, rpv: v ? r / v : 0 };
  }).sort((a, b) => b.revenue - a.revenue);
  const maxRevenue = Math.max(1, ...perSource.map((s) => s.revenue));

  return (
    <div className="overflow-hidden rounded-3xl border border-border bg-surface shadow-2xl">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2.5">
          <span className="flex size-7 items-center justify-center rounded-lg bg-accent/15 text-xs font-bold text-accent">A</span>
          <span className="text-sm font-semibold">acme-app.com</span>
          <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted">Sample data</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {source !== null && (
            <button
              onClick={() => setSource(null)}
              className="flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-xs font-medium text-accent"
            >
              Source <b>{SOURCES[source].name}</b>
              <span aria-hidden>✕</span>
              <span className="sr-only">Remove filter</span>
            </button>
          )}
          <div role="radiogroup" aria-label="Period" className="flex rounded-xl border border-border bg-surface-2/60 p-0.5">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                role="radio"
                aria-checked={period === p.id}
                onClick={() => setPeriod(p.id)}
                className={cx(
                  "rounded-lg px-2.5 py-1 text-xs font-medium",
                  period === p.id ? "bg-surface text-text shadow-sm ring-1 ring-border" : "text-muted hover:text-text",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Metrics + chart */}
      <div className="px-4 pt-5 sm:px-6">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-4 border-b border-border pb-5 sm:grid-cols-5">
          <Stat label="Visitors" value={fmtInt(visitors)} delta={prevVisitors ? visitors / prevVisitors - 1 : null} />
          <Stat label="Revenue" value={fmtMoney(revenue, CURRENCY, true)} delta={prevRevenue ? revenue / prevRevenue - 1 : null} />
          <Stat label="Conversion rate" value={fmtPct(conv)} />
          <Stat label="Revenue/visitor" value={fmtMoney(Math.round(visitors ? revenue / visitors : 0), CURRENCY)} />
          <Stat label="Bounce rate" value={fmtPct(bounce)} />
        </dl>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pt-4 pb-2 text-xs font-medium text-muted">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="inline-block h-0.5 w-3 rounded-full bg-series-1" />
            Unique visitors
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="inline-block size-2.5 rounded-sm bg-series-2" />
            Daily revenue ({CURRENCY})
          </span>
          <span className="ml-auto hidden sm:inline">Hover the chart · click a source to filter</span>
        </div>
        <TrafficRevenueChart
          visitors={slice.map((d) => ({ t: d.t, v: pick(d).reduce((a, s) => a + s.visitors, 0) }))}
          revenue={slice.map((d) => ({ t: d.t, v: pick(d).reduce((a, s) => a + s.revenue, 0) }))}
          currency={CURRENCY}
          interval="day"
          timezone={TZ}
        />
      </div>

      {/* Panels */}
      <div className="border-t border-border px-4 py-5 sm:px-6">
        <div role="tablist" aria-label="Demo reports" className="mb-4 flex w-fit rounded-xl border border-border bg-surface-2/60 p-1">
          {(
            [
              ["sources", "Revenue by source"],
              ["funnel", "Funnel"],
              ["visitors", "Visitors"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cx(
                "rounded-lg px-3 py-1.5 text-sm font-medium",
                tab === id ? "bg-surface text-text shadow-sm ring-1 ring-border" : "text-muted hover:text-text",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "sources" && (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1.5 font-semibold">Source</th>
                <th className="py-1.5 text-right font-semibold">Visitors</th>
                <th className="py-1.5 text-right font-semibold">Revenue</th>
                <th className="hidden py-1.5 text-right font-semibold sm:table-cell">Revenue/visitor</th>
              </tr>
            </thead>
            <tbody>
              {perSource.map((s) => (
                <tr
                  key={s.name}
                  onClick={() => setSource(source === s.index ? null : s.index)}
                  className={cx("cursor-pointer border-t border-border/60 hover:bg-surface-2/60", source === s.index && "bg-accent/5")}
                  title="Filter by this source"
                >
                  <td className="relative py-2">
                    <span
                      aria-hidden
                      className="absolute inset-y-1 left-0 rounded-md bg-series-2/15"
                      style={{ width: `${(s.revenue / maxRevenue) * 60}%` }}
                    />
                    <span className="relative flex items-center gap-2 pl-2 font-medium">
                      <DimIcon dim="source" value={s.name} />
                      {s.name}
                    </span>
                  </td>
                  <td className="py-2 text-right tabular-nums">{fmtInt(s.visitors)}</td>
                  <td className="py-2 text-right font-semibold tabular-nums">{fmtUsd(s.revenue)}</td>
                  <td className="hidden py-2 text-right tabular-nums sm:table-cell">{fmtMoney(Math.round(s.rpv), CURRENCY)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === "funnel" && <FunnelFlow steps={funnel(visitors, conv)} />}

        {tab === "visitors" && <SampleVisitors sourceFilter={source === null ? null : SOURCES[source].name} />}
      </div>
    </div>
  );
}

function Stat({ label, value, delta }: { label: string; value: string; delta?: number | null }) {
  return (
    <div>
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className="mt-1 flex items-baseline gap-2">
        <span className="text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{value}</span>
        {delta != null && Number.isFinite(delta) && (
          <span className={cx("text-xs font-semibold", delta >= 0 ? "text-good" : "text-danger")}>
            {delta >= 0 ? "↑" : "↓"} {fmtPct(Math.abs(delta))}
          </span>
        )}
      </dd>
    </div>
  );
}

// A 4-step funnel ending at the purchases implied by the conversion rate.
function funnel(visitors: number, conv: number): FunnelStep[] {
  const counts = [visitors, Math.round(visitors * 0.38), Math.round(visitors * 0.11), Math.round(visitors * conv)];
  const names = ["Landing page", "Pricing", "Checkout", "Purchase"];
  return counts.map((v, i) => ({
    name: names[i],
    visitors: v,
    rate: visitors ? v / visitors : null,
    step_rate: i === 0 ? null : counts[i - 1] ? v / counts[i - 1] : null,
  }));
}

const PEOPLE: { key: string; country: string; device: string; os: string; browser: string; source: string; spent: number; ago: string }[] = [
  { key: "a1f3c9e2b4d60718", country: "US", device: "desktop", os: "macOS", browser: "Chrome", source: "Google", spent: 5900, ago: "2 min ago" },
  { key: "7c2e91ab03f4d5e6", country: "DE", device: "mobile", os: "iOS", browser: "Safari", source: "Newsletter", spent: 7900, ago: "6 min ago" },
  { key: "3b8d4f1e9a2c7064", country: "IN", device: "desktop", os: "Windows", browser: "Edge", source: "ChatGPT", spent: 0, ago: "11 min ago" },
  { key: "e5a7209c1d3b8f46", country: "GB", device: "mobile", os: "Android", browser: "Chrome", source: "X", spent: 0, ago: "18 min ago" },
  { key: "9d0c6b2a4e8f1357", country: "BR", device: "desktop", os: "Windows", browser: "Firefox", source: "Direct", spent: 6400, ago: "25 min ago" },
  { key: "5f4e3d2c1b0a9f8e", country: "JP", device: "mobile", os: "iOS", browser: "Safari", source: "Reddit", spent: 0, ago: "31 min ago" },
  { key: "2a9b8c7d6e5f4a3b", country: "CA", device: "desktop", os: "macOS", browser: "Safari", source: "Google", spent: 0, ago: "40 min ago" },
];

function SampleVisitors({ sourceFilter }: { sourceFilter: string | null }) {
  const list = PEOPLE.filter((p) => !sourceFilter || p.source === sourceFilter);
  if (list.length === 0) return <p className="py-8 text-center text-sm text-muted">No recent visitors from {sourceFilter} in this sample.</p>;
  return (
    <ul className="divide-y divide-border/60">
      {list.map((p) => (
        <li key={p.key} className="flex items-center gap-3 py-2.5">
          <span
            aria-hidden
            className="block size-9 shrink-0 overflow-hidden rounded-full [&>svg]:size-full"
            dangerouslySetInnerHTML={{ __html: avatarSvg(p.key) }}
          />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-sm font-semibold lowercase">
              {visitName(p.key)}
              {p.spent > 0 && (
                <span className="rounded border border-series-3/50 px-1.5 text-[10px] font-medium text-series-3 normal-case">Customer</span>
              )}
            </p>
            <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5">
                <Flag code={p.country} />
                {countryName(p.country)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <DimIcon dim="os" value={p.os} />
                {p.os}
              </span>
              <span className="hidden items-center gap-1.5 sm:inline-flex">
                <DimIcon dim="browser" value={p.browser} />
                {p.browser}
              </span>
            </p>
          </div>
          <span className="hidden items-center gap-1.5 text-sm sm:inline-flex">
            <DimIcon dim="source" value={p.source} />
            {p.source}
          </span>
          <span className="w-16 text-right text-sm tabular-nums">{p.spent ? fmtMoney(p.spent, CURRENCY) : "–"}</span>
          <span className="hidden w-20 text-right text-xs text-muted sm:block">{p.ago}</span>
        </li>
      ))}
    </ul>
  );
}
