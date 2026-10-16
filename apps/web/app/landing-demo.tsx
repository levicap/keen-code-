"use client";

import { useMemo, useState } from "react";
import { PRIVATE_TABS, FunnelPanel, GoalPanel, PeopleList, Picker, searchPlaceholder, type BoardTab } from "@/components/board/board";
import { RevenueRows } from "@/components/board/revenue-tab";
import { BoardShell } from "@/components/board/shell";
import { SearchTable } from "@/components/board/search-tab";
import { TrafficList, type TrafficKind } from "@/components/board/traffic";
import { Metric } from "@/components/overview/metric";
import { ChartTitle, KeyInsightsCard, KpiCard, KpiGrid } from "@/components/overview/dashboard-parts";
import { ToolbarView } from "@/components/stats-toolbar";
import { TrafficRevenueChart } from "@/components/traffic-revenue-chart";
import { Card } from "@/components/ui";
import type { GoalSeries, Person } from "@/lib/people";
import { fmtDuration, fmtInt, fmtMoney, fmtPct, type Breakdown, type FunnelStep, type RevenueRow, type Row } from "@/lib/stats";

// An interactive copy of the site dashboard on the landing page. It uses the
// dashboard's own components (toolbar, numbers, chart, board), fed with
// sample data generated in the browser: a seeded random walk, so it's the
// same on every visit. Nothing here is real traffic.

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

// Fixed shares for the other breakdowns.
const PAGES: [string, number][] = [
  ["/", 0.46],
  ["/pricing", 0.21],
  ["/blog/privacy-first-analytics", 0.12],
  ["/features", 0.08],
  ["/docs/getting-started", 0.07],
  ["/signup", 0.06],
];
const COUNTRIES: [string, number][] = [
  ["US", 0.31],
  ["DE", 0.12],
  ["GB", 0.1],
  ["FR", 0.08],
  ["IN", 0.08],
  ["CA", 0.05],
  ["BR", 0.04],
  ["JP", 0.03],
];
const DEVICES: [string, number][] = [
  ["desktop", 0.58],
  ["mobile", 0.38],
  ["tablet", 0.04],
];
const GOALS: [string, number][] = [
  ["Viewed pricing", 0.21],
  ["Read the blog", 0.12],
  ["Opened signup", 0.06],
  ["Signup", 0.031],
  ["Purchase", 0.019],
];

const PERIODS = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
] as const;
type DemoPeriod = (typeof PERIODS)[number]["value"];
const DAYS: Record<DemoPeriod, number> = { "7d": 7, "30d": 30, "90d": 90 };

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

type Day = { t: number; bySource: { visitors: number; revenue: number; orders: number }[] };

// 180 days of traffic (90 shown, 90 more for the previous-period change):
// growth, a weekly rhythm, noise and a few spikes.
function generate(): Day[] {
  const rand = rng(42);
  const today = new Date();
  const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) / 1000;
  const days: Day[] = [];
  for (let i = 179; i >= 0; i--) {
    const t = end - i * 86400;
    const dow = new Date(t * 1000).getUTCDay();
    const weekly = dow === 0 || dow === 6 ? 0.72 : 1;
    const growth = 1 + (179 - i) * 0.004;
    const spike = rand() < 0.05 ? 1.8 : 1;
    const total = 380 * growth * weekly * spike * (0.85 + rand() * 0.3);
    days.push({
      t,
      bySource: SOURCES.map((s) => {
        const visitors = Math.round(total * s.share * (0.8 + rand() * 0.4));
        // Orders vary in value (plans, add-ons, annual billing).
        const orders = Math.round(visitors * s.conv * (0.5 + rand()));
        let revenue = 0;
        for (let o = 0; o < orders; o++) revenue += Math.round((s.aov * (0.6 + rand() * 1.2)) / 100) * 100;
        return { visitors, revenue, orders };
      }),
    });
  }
  return days;
}

const breakdown = (rows: [string, number][], total: number): Breakdown<Row> => ({
  rows: rows.map(([value, share]) => {
    const visitors = Math.round(total * share);
    return { value, visitors, sessions: visitors, pageviews: visitors };
  }),
  suppressed: false,
});

// Sample visitors for the User and Journey tabs.
const NAMES_SEED = ["a1f3c9e2b4d60718", "7c2e91ab03f4d5e6", "3b8d4f1e9a2c7064", "e5a7209c1d3b8f46", "9d0c6b2a4e8f1357", "5f4e3d2c1b0a9f8e", "2a9b8c7d6e5f4a3b", "c4d5e6f708192a3b", "8e7f6a5b4c3d2e1f", "1f2e3d4c5b6a7980"];
const PLACES = ["US", "DE", "IN", "GB", "BR", "JP", "CA", "FR", "US", "GB"];
const PLATFORMS: [string, string, string][] = [
  ["desktop", "macOS", "Chrome"],
  ["mobile", "iOS", "Safari"],
  ["desktop", "Windows", "Edge"],
  ["mobile", "Android", "Chrome"],
  ["desktop", "Windows", "Firefox"],
];
function samplePeople(): Person[] {
  const now = Date.now();
  return NAMES_SEED.map((key, i) => {
    const [device, os, browser] = PLATFORMS[i % PLATFORMS.length];
    const source = SOURCES[(i * 3) % SOURCES.length].name;
    const last = now - (i * 7 + 2) * 60_000;
    const customer = i % 3 === 0;
    return {
      key,
      country: PLACES[i],
      region: "",
      device,
      os,
      browser,
      source,
      pageviews: 2 + (i % 5),
      first_seen: new Date(last - (4 + i * 3) * 60_000).toISOString(),
      last_seen: new Date(last).toISOString(),
      spent: customer ? SOURCES[(i * 3) % SOURCES.length].aov : 0,
      customer,
      active: Array.from({ length: 7 }, (_, d) => d === 6 || (i + d) % 4 === 0),
      completed_at: customer ? new Date(last - 60_000).toISOString() : undefined,
    };
  });
}

// Sample Google Search Console data for the demo's Search tab.
const SAMPLE_QUERIES = [
  { key: "acme app", clicks: 412, impressions: 1890, ctr: 0.218, position: 1.2 },
  { key: "project management tool", clicks: 168, impressions: 9420, ctr: 0.018, position: 8.4 },
  { key: "acme pricing", clicks: 121, impressions: 640, ctr: 0.189, position: 1.6 },
  { key: "best kanban app for teams", clicks: 74, impressions: 5210, ctr: 0.014, position: 11.3 },
  { key: "acme vs trello", clicks: 58, impressions: 980, ctr: 0.059, position: 3.9 },
  { key: "free task tracker", clicks: 33, impressions: 7650, ctr: 0.004, position: 17.8 },
];
const SAMPLE_SEARCH_PAGES = [
  { key: "https://acme-app.com/", clicks: 498, impressions: 8320, ctr: 0.06, position: 4.1 },
  { key: "https://acme-app.com/pricing", clicks: 156, impressions: 2210, ctr: 0.071, position: 3.2 },
  { key: "https://acme-app.com/blog/kanban-guide", clicks: 112, impressions: 9870, ctr: 0.011, position: 9.6 },
  { key: "https://acme-app.com/compare/trello", clicks: 63, impressions: 1180, ctr: 0.053, position: 4.4 },
];
const SAMPLE_SEARCH_TOTALS = { key: "", clicks: 866, impressions: 25790, ctr: 0.034, position: 7.8 };

export function LandingDemo() {
  const days = useMemo(() => generate(), []);
  const people = useMemo(() => samplePeople(), []);
  const [period, setPeriod] = useState<DemoPeriod>("30d");
  const [source, setSource] = useState<number | null>(null);
  const [tab, setTab] = useState<BoardTab>("sources");
  const [searchDim, setSearchDim] = useState<"query" | "page">("query");
  const [search, setSearch] = useState("");

  const n = DAYS[period];
  const slice = days.slice(-n);
  const prev = days.slice(-2 * n, -n);
  const pick = (d: Day) => (source === null ? d.bySource : [d.bySource[source]]);
  const sum = (ds: Day[], k: "visitors" | "revenue" | "orders") => ds.reduce((a, d) => a + pick(d).reduce((b, s) => b + s[k], 0), 0);
  const totalAll = slice.reduce((a, d) => a + d.bySource.reduce((b, s) => b + s.visitors, 0), 0);

  const visitors = sum(slice, "visitors");
  const revenue = sum(slice, "revenue");
  const orders = sum(slice, "orders");
  const pVisitors = sum(prev, "visitors");
  const pRevenue = sum(prev, "revenue");
  const pOrders = sum(prev, "orders");
  const conv = visitors ? orders / visitors : 0;
  const pConv = pVisitors ? pOrders / pVisitors : 0;
  const rpv = visitors ? revenue / visitors : 0;
  const pRpv = pVisitors ? pRevenue / pVisitors : 0;
  const bounce =
    source === null ? SOURCES.reduce((a, s) => a + s.bounce * s.share, 0) / SOURCES.reduce((a, s) => a + s.share, 0) : SOURCES[source].bounce;

  const series = slice.map((d) => ({ t: d.t, v: pick(d).reduce((a, s) => a + s.visitors, 0) }));
  const revSeries = slice.map((d) => ({ t: d.t, v: pick(d).reduce((a, s) => a + s.revenue, 0) }));
  const peak = Math.max(0, ...series.map((p) => p.v));

  // Breakdowns follow the source filter like the real dashboard.
  const sourcesData: Breakdown<Row> = {
    rows: SOURCES.map((s, i) => ({ s, i, v: slice.reduce((a, d) => a + d.bySource[i].visitors, 0) }))
      .filter((x) => source === null || x.i === source)
      .sort((a, b) => b.v - a.v)
      .map((x) => ({ value: x.s.name, visitors: x.v, sessions: x.v, pageviews: x.v })),
    suppressed: false,
  };
  const revenueRows: RevenueRow[] = SOURCES.map((s, i) => ({
    value: s.name,
    visitors: slice.reduce((a, d) => a + d.bySource[i].visitors, 0),
    revenue: slice.reduce((a, d) => a + d.bySource[i].revenue, 0),
    customers: slice.reduce((a, d) => a + d.bySource[i].orders, 0),
    payments: slice.reduce((a, d) => a + d.bySource[i].orders, 0),
  }))
    .filter((r, i) => source === null || i === source)
    .sort((a, b) => b.revenue - a.revenue);
  const traffic: Record<Exclude<TrafficKind, "source">, Breakdown<Row>> = {
    page: breakdown(PAGES, visitors),
    country: breakdown(COUNTRIES, visitors),
    device: breakdown(DEVICES, visitors),
  };
  const goals: GoalSeries[] = GOALS.map(([name, rate], i) => ({
    id: `g${i}`,
    name,
    kind: "event",
    visitors: Math.round(visitors * rate),
    points: series.map((p) => ({ t: p.t, visitors: Math.round(p.v * rate) })),
  }));
  const steps: FunnelStep[] = (() => {
    const counts = [visitors, Math.round(visitors * 0.38), Math.round(visitors * 0.11), orders];
    const names = ["Landing page", "Pricing", "Checkout", "Purchase"];
    return counts.map((v, i) => ({
      name: names[i],
      visitors: v,
      rate: visitors ? v / visitors : null,
      step_rate: i === 0 ? null : counts[i - 1] ? v / counts[i - 1] : null,
    }));
  })();
  const shownPeople = source === null ? people : people.filter((p) => p.source === SOURCES[source].name);

  const filterBy = (name: string) => {
    const i = SOURCES.findIndex((s) => s.name === name);
    if (i >= 0) setSource(i);
  };
  const scaled = totalAll ? visitors / totalAll : 1;

  return (
    <div className="overflow-hidden rounded-[18px] border border-border bg-bg shadow-[0_30px_80px_-30px_rgba(40,30,120,0.25)]">
      {/* Browser window chrome, with the sample site in the address bar. */}
      <div className="flex h-11 items-center gap-3 border-b border-border/70 bg-surface px-4">
        <span aria-hidden className="flex shrink-0 gap-[7px]">
          <span className="size-2.5 rounded-full bg-danger/50" />
          <span className="size-2.5 rounded-full bg-warning/50" />
          <span className="size-2.5 rounded-full bg-good/50" />
        </span>
        <div className="mx-auto flex min-w-0 items-center gap-2 rounded-[7px] bg-surface-2 px-3 py-1 text-xs text-muted">
          {/* eslint-disable-next-line @next/next/no-img-element -- tiny static brand mark */}
          <img src="/logo.svg" alt="" width={14} height={14} className="size-3.5" />
          <span className="truncate font-medium text-text">acme-app.com</span>
        </div>
        <span className="shrink-0 rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-muted">Sample data</span>
      </div>

      <div className="flex flex-col gap-5 p-3 sm:p-6">
        <ToolbarView
          period={period}
          periods={PERIODS}
          onPeriod={setPeriod}
          filters={source === null ? [] : [{ dim: "source", label: "Source", value: SOURCES[source].name }]}
          onRemove={() => setSource(null)}
        />

        <div className="-mt-6">
          <KpiGrid>
            <KpiCard kind="visitors">
              <Metric label="Visitors" value={fmtInt(visitors)} current={visitors} previous={pVisitors} />
            </KpiCard>
            <KpiCard kind="revenue">
              <Metric label="Revenue" value={fmtMoney(revenue, CURRENCY, true)} current={revenue} previous={pRevenue} />
            </KpiCard>
            <KpiCard kind="conversion">
              <Metric label="Conversion rate" value={fmtPct(conv)} current={conv} previous={pConv} />
            </KpiCard>
            <KpiCard kind="rpv">
              <Metric label="Revenue/visitor" value={fmtMoney(Math.round(rpv), CURRENCY)} current={rpv} previous={pRpv} />
            </KpiCard>
            <KpiCard kind="bounce">
              <Metric label="Bounce rate" value={fmtPct(bounce)} current={bounce} previous={bounce * 1.04} upIsGood={false} />
            </KpiCard>
            <KpiCard kind="session">
              <Metric label="Session time" value={fmtDuration(102 + (source ?? 0) * 7)} />
            </KpiCard>
            <KpiCard kind="online">
              <Metric
                label={
                  <span className="flex items-center gap-1.5">
                    Online
                    <span aria-hidden className="size-2 animate-pulse rounded-full bg-good motion-reduce:animate-none" />
                  </span>
                }
                value={fmtInt(Math.max(1, Math.round(23 * scaled)))}
              />
            </KpiCard>
          </KpiGrid>
        </div>

        <Card className="rounded-[18px] p-5 sm:p-7">
          <ChartTitle />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pt-3 pb-2 text-xs font-medium text-muted">
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-0.5 w-3 rounded-full bg-series-1" />
              Unique visitors{peak > 0 && ` (peak: ${fmtInt(peak)})`}
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block size-2.5 rounded-sm bg-series-3" />
              Daily revenue ({CURRENCY})
            </span>
          </div>
          <TrafficRevenueChart visitors={series} revenue={revSeries} currency={CURRENCY} interval="day" timezone={TZ} />
        </Card>

        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
          <div className="min-w-0 xl:col-span-8">
            <BoardShell
              label="Demo board"
              tabs={[...PRIVATE_TABS]}
              tab={tab}
              onTab={setTab}
              search={search}
              onSearch={setSearch}
              searchPlaceholder={searchPlaceholder(tab)}
            >
              {tab === "sources" && <TrafficList kind="source" data={sourcesData} search={search} onSelect={filterBy} />}
              {tab === "revenue" && <RevenueRows rows={revenueRows} currency={CURRENCY} search={search} onSelect={filterBy} />}
              {tab === "pages" && <TrafficList kind="page" data={traffic.page} search={search} onSelect={() => {}} />}
              {tab === "countries" && <TrafficList kind="country" data={traffic.country} search={search} onSelect={() => {}} />}
              {tab === "devices" && <TrafficList kind="device" data={traffic.device} search={search} onSelect={() => {}} />}
              {tab === "goal" && <GoalPanel goals={goals} timezone={TZ} search={search} />}
              {tab === "funnel" && (
                <FunnelPanel
                  steps={steps}
                  picker={<Picker label="Funnel" value="checkout" options={[{ value: "checkout", label: "Visit to purchase" }]} onChange={() => {}} />}
                />
              )}
              {tab === "user" && <PeopleList kind="user" people={shownPeople} search={search} currency={CURRENCY} timezone={TZ} />}
              {tab === "journey" && (
                <div className="flex flex-col gap-3">
                  <Picker label="Goal" value="purchase" options={[{ value: "purchase", label: "Purchase" }]} onChange={() => {}} />
                  <PeopleList kind="journey" people={shownPeople.filter((p) => p.customer)} search={search} currency={CURRENCY} timezone={TZ} />
                </div>
              )}
              {tab === "search" && (
                <SearchTable
                  rows={searchDim === "query" ? SAMPLE_QUERIES : SAMPLE_SEARCH_PAGES}
                  totals={SAMPLE_SEARCH_TOTALS}
                  dim={searchDim}
                  onDim={setSearchDim}
                  search={search}
                />
              )}
            </BoardShell>
          </div>
          <KeyInsightsCard
            input={{
              visitors,
              previous: pVisitors,
              bounce,
              points: series.map((p) => ({ t: p.t, visitors: p.v })),
              interval: "day",
              timezone: TZ,
              topSource: sourcesData.rows[0] ?? null,
            }}
          />
        </div>
      </div>
    </div>
  );
}
