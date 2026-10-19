"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BoardShell, TRAFFIC_TABS } from "@/components/board/shell";
import { TrafficTab } from "@/components/board/traffic";
import { RevenueTable } from "@/components/board/revenue-tab";
import { Metric } from "@/components/overview/metric";
import { ChartTitle, KeyInsightsCard, KpiCard, KpiGrid } from "@/components/overview/dashboard-parts";
import { StatsToolbar } from "@/components/stats-toolbar";
import { comparisonLabel } from "@/lib/comparison";
import { TrafficRevenueChart } from "@/components/traffic-revenue-chart";
import { Card, Spinner, cx } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { useOnline } from "@/lib/realtime";
import {
  StatsBaseProvider,
  fmtDuration,
  fmtInt,
  fmtMoney,
  fmtPct,
  useBreakdown,
  useOverview,
  useRevenue,
  useRevenueSeries,
  useStatsParams,
  useTimeseries,
} from "@/lib/stats";

// A site's public dashboard: read-only, no account needed. The API behind
// /api/v1/share/<token> serves traffic reports (revenue if the owner opted
// in), hiding small groups the same way as the site's own dashboard.

type ShareInfo = { name: string; domain: string; timezone: string; currency: string; revenue: boolean; min_group: number };

export default function SharePage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Share />
    </Suspense>
  );
}

function Share() {
  const { token } = useParams<{ token: string }>();
  const info = useQuery({
    queryKey: ["share", token],
    queryFn: () => api<ShareInfo>("GET", `/api/v1/share/${token}`),
    retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 2,
  });

  return (
    <div className="flex min-h-screen flex-col bg-bg text-text">
      {info.isPending ? (
        <main className="flex flex-1 items-center justify-center">
          <Spinner />
        </main>
      ) : info.error ? (
        <main className="flex flex-1 items-center justify-center px-4 py-12">
          <Card className="flex w-full max-w-[460px] flex-col items-center gap-3.5 p-8 text-center sm:p-10">
            <span aria-hidden className="flex size-[52px] items-center justify-center rounded-2xl bg-surface-2 text-muted">
              <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <rect x="5" y="11" width="14" height="10" rx="2" />
                <path d="M8 11V7a4 4 0 018 0v4" />
              </svg>
            </span>
            <h1 className="text-[22px] font-bold tracking-[-0.02em]">This dashboard isn’t available</h1>
            <p className="text-[14.5px] leading-normal text-muted">
              The link may be mistyped, or the site owner may have turned sharing off.
            </p>
            <Link
              href="/"
              className="mt-1.5 inline-flex h-[42px] items-center rounded-[11px] bg-text px-[18px] text-sm font-semibold text-bg transition-opacity hover:opacity-90"
            >
              Go to Keen Analytics
            </Link>
          </Card>
        </main>
      ) : (
        <StatsBaseProvider value={`/api/v1/share/${token}`}>
          <Loaded token={token} info={info.data} />
        </StatsBaseProvider>
      )}
    </div>
  );
}

// Loaded is the public dashboard once the share link resolved: a compact
// header (site, live visitors, date range, sign-up CTA), the dashboard and a
// footer note.
function Loaded({ token, info }: { token: string; info: ShareInfo }) {
  const online = useOnline(`/api/v1/share/${token}`).data;
  return (
    <>
      <header className="mx-auto flex w-full max-w-[1180px] flex-wrap items-center gap-3.5 px-4 pt-[22px] pb-2 sm:px-6">
        <span
          aria-hidden
          className="flex size-10 shrink-0 items-center justify-center rounded-[11px] bg-accent-soft text-[17px] font-bold uppercase text-accent"
        >
          {info.name.slice(0, 1) || "·"}
        </span>
        <div className="min-w-0 flex-[1_1_220px]">
          <h1 className="truncate text-[22px] font-bold tracking-[-0.02em]">{info.name || "Public dashboard"}</h1>
          <p className="mt-0.5 truncate text-[13.5px] text-muted">
            {info.domain && info.domain !== info.name && <>{info.domain} · </>}
            Public dashboard
            {online !== undefined && (
              <>
                {" "}
                · <span className="font-semibold text-good">{fmtInt(online)} online</span>
              </>
            )}
          </p>
        </div>
        <div className="max-w-full [&>div]:mb-0 [&>div]:pt-0">
          <StatsToolbar compare timezone={info.timezone} />
        </div>
        <Link
          href="/"
          className="inline-flex h-[38px] shrink-0 items-center gap-2 rounded-[11px] bg-accent px-3.5 text-sm font-semibold text-on-accent transition-colors hover:bg-accent-strong"
        >
          Get analytics like this
        </Link>
      </header>

      <main className="mx-auto w-full max-w-[1180px] flex-1 px-4 pt-3 pb-10 sm:px-6">
        <Dashboard token={token} info={info} online={online} />
      </main>

      <footer className="mx-auto w-full max-w-[1180px] px-4 pb-8 sm:px-6">
        <p className="text-center text-[13px] leading-relaxed text-muted">
          Read-only, shared by the site owner.{" "}
          {info.min_group > 1
            ? `No cookies, no tracking across sites. Groups of fewer than ${info.min_group} visitors are hidden.`
            : "No cookies, no tracking across sites."}{" "}
          Privacy-friendly analytics by{" "}
          <Link href="/" className="inline-flex items-center gap-1 align-middle font-semibold text-accent hover:underline">
            {/* eslint-disable-next-line @next/next/no-img-element -- tiny static brand mark */}
            <img src="/logo.svg" alt="" width={16} height={16} className="size-4" />
            Keen Analytics
          </Link>
          .
        </p>
      </footer>
    </>
  );
}

function Dashboard({ token, info, online }: { token: string; info: ShareInfo; online: number | undefined }) {
  const { query, compare, primaryRange } = useStatsParams();
  const overview = useOverview(token, query);
  const series = useTimeseries(token, query);
  const revenue = useRevenue(token, query, info.revenue);
  const revSeries = useRevenueSeries(token, query, info.revenue);
  const top = useBreakdown(token, "source", query, 1);
  const cur = overview.data?.current;
  const prev = !compare || overview.data?.compare?.available === false ? undefined : overview.data?.previous;
  const comparePoints = compare && series.data?.compare?.available ? series.data.compare_points : null;
  const rev = info.revenue ? revenue.data : undefined;
  const currency = rev?.currency ?? revSeries.data?.currency ?? info.currency;
  const fading = overview.isPlaceholderData || series.isPlaceholderData;
  const showRevenueBars = info.revenue && series.data?.interval === "day" && !!revSeries.data;
  const peak = series.data ? Math.max(0, ...series.data.points.map((p) => p.visitors ?? 0)) : 0;
  const loading = <T,>(v: T | undefined, f: (x: T) => string | null) => (v === undefined ? undefined : f(v));

  return (
    <div className="flex flex-col gap-[18px]">
      {/* Same layout as the site dashboard: headline numbers, the chart, then the board and key insights. */}
      <KpiGrid wide={info.revenue} fading={fading}>
          <KpiCard kind="visitors">
            <Metric
              label="Visitors"
              value={loading(cur, (c) => (c.visitors === null ? null : fmtInt(c.visitors)))}
              current={cur?.visitors}
              previous={prev?.visitors}
            />
          </KpiCard>
          {info.revenue && (
            <>
              <KpiCard kind="revenue">
                <Metric
                  label="Revenue"
                  value={loading(rev, (r) => (r.current.revenue === null ? null : fmtMoney(r.current.revenue, r.currency, true)))}
                  current={rev?.current.revenue}
                  previous={rev?.previous.revenue}
                />
              </KpiCard>
              <KpiCard kind="conversion">
                <Metric
                  label="Conversion rate"
                  value={loading(rev, (r) => (r.current.conversion_rate === null ? null : fmtPct(r.current.conversion_rate)))}
                  current={rev?.current.conversion_rate}
                  previous={rev?.previous.conversion_rate}
                />
              </KpiCard>
              <KpiCard kind="rpv">
                <Metric
                  label="Revenue/visitor"
                  value={loading(rev, (r) =>
                    r.current.revenue_per_visitor === null ? null : fmtMoney(Math.round(r.current.revenue_per_visitor), r.currency),
                  )}
                  current={rev?.current.revenue_per_visitor}
                  previous={rev?.previous.revenue_per_visitor}
                />
              </KpiCard>
            </>
          )}
          <KpiCard kind="bounce">
            <Metric
              label="Bounce rate"
              value={loading(cur, (c) => (c.bounce_rate === null ? (c.suppressed ? null : "—") : fmtPct(c.bounce_rate)))}
              current={cur?.bounce_rate}
              previous={prev?.bounce_rate}
              upIsGood={false}
            />
          </KpiCard>
          <KpiCard kind="session">
            <Metric
              label="Session time"
              value={loading(cur, (c) => (c.avg_duration === null ? (c.suppressed ? null : "—") : fmtDuration(c.avg_duration)))}
              current={cur?.avg_duration}
              previous={prev?.avg_duration}
            />
          </KpiCard>
          <KpiCard kind="online">
            <Metric
              label={
                <span className="flex items-center gap-1.5">
                  Online
                  <span aria-hidden className="size-2 animate-pulse rounded-full bg-good motion-reduce:animate-none" />
                </span>
              }
              value={online === undefined ? undefined : fmtInt(online)}
            />
          </KpiCard>
      </KpiGrid>

      <Card className={cx("rounded-[18px] p-5 transition-opacity sm:p-7", fading && "opacity-60")}>
        <ChartTitle />
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pt-3 pb-2 text-xs font-medium text-muted">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="inline-block h-0.5 w-3 rounded-full bg-series-1" />
            Unique visitors{peak > 0 && ` (peak: ${fmtInt(peak)})`}
          </span>
          {showRevenueBars && (
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block size-2.5 rounded-sm bg-series-3" />
              Daily revenue ({currency})
            </span>
          )}
        </div>
        {series.data ? (
          <TrafficRevenueChart
            visitors={series.data.points.map((p) => ({ t: p.t, v: p.visitors }))}
            revenue={showRevenueBars ? revSeries.data!.points.map((p) => ({ t: p.t, v: p.revenue })) : null}
            compare={comparePoints?.map((p) => ({ t: p.t, v: p.visitors })) ?? null}
            compareLabel={comparisonLabel(series.data.compare)}
            primaryLabel={primaryRange ? `${primaryRange.from} – ${primaryRange.to}` : "Selected period"}
            currency={currency}
            interval={series.data.interval}
            timezone={info.timezone}
          />
        ) : (
          <div className="flex h-72 items-center justify-center">
            <Spinner />
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-8">
          <PublicBoard token={token} query={query} info={info} currency={currency} />
        </div>
        <KeyInsightsCard
          input={{
            visitors: cur?.visitors ?? null,
            previous: prev?.visitors ?? null,
            bounce: cur?.bounce_rate ?? null,
            points: series.data?.points ?? [],
            interval: series.data?.interval === "hour" ? "hour" : "day",
            timezone: info.timezone,
            topSource: top.data?.rows[0] ?? null,
          }}
        />
      </div>
    </div>
  );
}

// PublicBoard is the site dashboard's board with only the shared tabs:
// traffic, and revenue by source when the owner shares revenue. Goals,
// funnels and single visitors stay private.
function PublicBoard({ token, query, info, currency }: { token: string; query: string; info: ShareInfo; currency: string }) {
  const [tab, setTab] = useState<(typeof TRAFFIC_TABS)[number]["id"]>("sources");
  const [search, setSearch] = useState("");
  const { addFilter } = useStatsParams();
  const tabs = TRAFFIC_TABS.filter((t) => t.id !== "revenue" || info.revenue);
  return (
    <BoardShell label="Reports" tabs={[...tabs]} tab={tab} onTab={setTab} search={search} onSearch={setSearch} searchPlaceholder="Search">
      {tab === "sources" && <TrafficTab siteId={token} query={query} kind="source" search={search} onSelect={(v) => addFilter("source", v)} />}
      {tab === "revenue" && <RevenueTable siteId={token} query={query} search={search} currency={currency} />}
      {tab === "pages" && <TrafficTab siteId={token} query={query} kind="page" search={search} onSelect={(v) => addFilter("page", v)} />}
      {tab === "countries" && <TrafficTab siteId={token} query={query} kind="country" search={search} onSelect={(v) => addFilter("country", v)} />}
      {tab === "devices" && <TrafficTab siteId={token} query={query} kind="device" search={search} onSelect={(v) => addFilter("device", v)} />}
    </BoardShell>
  );
}
