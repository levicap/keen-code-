"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarList } from "@/components/bar-list";
import { RevenueTable } from "@/components/board/revenue-tab";
import { Metric } from "@/components/overview/metric";
import { StatsToolbar } from "@/components/stats-toolbar";
import { TrafficRevenueChart } from "@/components/traffic-revenue-chart";
import { Card, Spinner, cx } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { useOnline } from "@/lib/realtime";
import {
  StatsBaseProvider,
  countryName,
  fmtDuration,
  fmtInt,
  fmtMoney,
  fmtPct,
  useBreakdown,
  useOverview,
  usePages,
  useRevenue,
  useRevenueSeries,
  useStatsParams,
  useTimeseries,
  type Dimension,
} from "@/lib/stats";
import { Flag } from "@/components/flag";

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
      <header className="border-b border-border/60 bg-surface/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-sm font-bold text-accent uppercase">
              {(info.data?.name ?? "·").slice(0, 1)}
            </span>
            <div className="min-w-0">
              <p className="truncate font-bold tracking-tight">{info.data?.name ?? "Public dashboard"}</p>
              {info.data?.domain && <p className="truncate text-xs text-muted">{info.data.domain}</p>}
            </div>
            <span className="hidden rounded-full bg-accent/10 px-2.5 py-0.5 text-[11px] font-semibold text-accent sm:inline">
              Public dashboard
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        {info.isPending ? (
          <Spinner />
        ) : info.error ? (
          <Card className="mx-auto mt-10 max-w-md p-8 text-center">
            <p className="font-semibold">This dashboard isn’t available</p>
            <p className="mt-1 text-sm text-muted">The link may be mistyped, or the site owner may have turned sharing off.</p>
          </Card>
        ) : (
          <StatsBaseProvider value={`/api/v1/share/${token}`}>
            <Dashboard token={token} info={info.data} />
          </StatsBaseProvider>
        )}
      </main>

      <footer className="border-t border-border/60 py-6">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 text-xs text-muted sm:flex-row sm:px-6">
          <p>
            {info.data && info.data.min_group > 1
              ? `No cookies, no tracking across sites. Groups of fewer than ${info.data.min_group} visitors are hidden.`
              : "No cookies, no tracking across sites."}
          </p>
          <Link href="/" className="flex items-center gap-1.5 font-medium hover:text-accent">
            Powered by
            {/* eslint-disable-next-line @next/next/no-img-element -- tiny static brand mark */}
            <img src="/logo.svg" alt="" width={16} height={16} className="size-4" />
            <span className="font-semibold text-text">Keen Analytics</span>
          </Link>
        </div>
      </footer>
    </div>
  );
}

function Dashboard({ token, info }: { token: string; info: ShareInfo }) {
  const { query } = useStatsParams();
  const overview = useOverview(token, query);
  const series = useTimeseries(token, query);
  const revenue = useRevenue(token, query, info.revenue);
  const revSeries = useRevenueSeries(token, query, info.revenue);
  const online = useOnline(`/api/v1/share/${token}`).data;
  const cur = overview.data?.current;
  const prev = overview.data?.previous;
  const rev = info.revenue ? revenue.data : undefined;
  const currency = rev?.currency ?? revSeries.data?.currency ?? info.currency;
  const fading = overview.isPlaceholderData || series.isPlaceholderData;
  const showRevenueBars = info.revenue && series.data?.interval === "day" && !!revSeries.data;
  const peak = series.data ? Math.max(0, ...series.data.points.map((p) => p.visitors ?? 0)) : 0;
  const loading = <T,>(v: T | undefined, f: (x: T) => string | null) => (v === undefined ? undefined : f(v));

  return (
    <div className="flex flex-col gap-6">
      <StatsToolbar />

      {/* Same layout as the site dashboard: headline numbers, then the chart. */}
      <Card className={cx("rounded-3xl p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)] transition-opacity sm:p-7", fading && "opacity-60")}>
        <div
          className={cx(
            "grid grid-cols-2 gap-x-3 gap-y-5 border-b border-border pb-6 sm:grid-cols-4",
            info.revenue ? "lg:grid-cols-7" : "lg:grid-cols-4",
          )}
        >
          <Metric
            label="Visitors"
            value={loading(cur, (c) => (c.visitors === null ? null : fmtInt(c.visitors)))}
            current={cur?.visitors}
            previous={prev?.visitors}
          />
          {info.revenue && (
            <>
              <Metric
                label="Revenue"
                value={loading(rev, (r) => (r.current.revenue === null ? null : fmtMoney(r.current.revenue, r.currency, true)))}
                current={rev?.current.revenue}
                previous={rev?.previous.revenue}
              />
              <Metric
                label="Conversion rate"
                value={loading(rev, (r) => (r.current.conversion_rate === null ? null : fmtPct(r.current.conversion_rate)))}
                current={rev?.current.conversion_rate}
                previous={rev?.previous.conversion_rate}
              />
              <Metric
                label="Revenue/visitor"
                value={loading(rev, (r) =>
                  r.current.revenue_per_visitor === null ? null : fmtMoney(Math.round(r.current.revenue_per_visitor), r.currency),
                )}
                current={rev?.current.revenue_per_visitor}
                previous={rev?.previous.revenue_per_visitor}
              />
            </>
          )}
          <Metric
            label="Bounce rate"
            value={loading(cur, (c) => (c.bounce_rate === null ? (c.suppressed ? null : "—") : fmtPct(c.bounce_rate)))}
            current={cur?.bounce_rate}
            previous={prev?.bounce_rate}
            upIsGood={false}
          />
          <Metric
            label="Session time"
            value={loading(cur, (c) => (c.avg_duration === null ? (c.suppressed ? null : "—") : fmtDuration(c.avg_duration)))}
            current={cur?.avg_duration}
            previous={prev?.avg_duration}
          />
          <Metric
            label={
              <span className="flex items-center gap-1.5">
                Online
                <span aria-hidden className="size-2 animate-pulse rounded-full bg-good motion-reduce:animate-none" />
              </span>
            }
            value={online === undefined ? undefined : fmtInt(online)}
          />
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pt-4 pb-2 text-xs font-medium text-muted">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="inline-block h-0.5 w-3 rounded-full bg-series-1" />
            Unique visitors{peak > 0 && ` (peak: ${fmtInt(peak)})`}
          </span>
          {showRevenueBars && (
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block size-2.5 rounded-sm bg-series-2" />
              Daily revenue ({currency})
            </span>
          )}
        </div>
        {series.data ? (
          <TrafficRevenueChart
            visitors={series.data.points.map((p) => ({ t: p.t, v: p.visitors }))}
            revenue={showRevenueBars ? revSeries.data!.points.map((p) => ({ t: p.t, v: p.revenue })) : null}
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

      <PublicBoard token={token} query={query} info={info} currency={currency} />
    </div>
  );
}

type Tab = "sources" | "pages" | "countries" | "devices" | "revenue";

// PublicBoard mirrors the site dashboard's board with the reports a public
// link may show: traffic breakdowns, and revenue by source when shared.
// Goals, funnels and single visitors stay private.
function PublicBoard({ token, query, info, currency }: { token: string; query: string; info: ShareInfo; currency: string }) {
  const [tab, setTab] = useState<Tab>("sources");
  const { addFilter } = useStatsParams();
  const tabs: { id: Tab; label: string }[] = [
    { id: "sources", label: "Sources" },
    ...(info.revenue ? [{ id: "revenue" as Tab, label: "Revenue" }] : []),
    { id: "pages", label: "Pages" },
    { id: "countries", label: "Countries" },
    { id: "devices", label: "Devices" },
  ];
  return (
    <Card className="rounded-3xl p-4 shadow-[0_2px_12px_rgba(0,0,0,0.03)] sm:p-5">
      <div
        role="tablist"
        aria-label="Reports"
        className="mb-4 flex w-fit max-w-full overflow-x-auto rounded-xl border border-border bg-surface-2/60 p-1 [scrollbar-width:none] max-sm:w-full [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cx(
              "shrink-0 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors max-sm:flex-1 sm:px-3",
              tab === t.id ? "bg-surface text-text shadow-sm ring-1 ring-border" : "text-muted hover:text-text",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "sources" && <DimList token={token} query={query} dim="source" icon="source" onSelect={(v) => addFilter("source", v)} />}
      {tab === "revenue" && <RevenueTable siteId={token} query={query} search="" currency={currency} />}
      {tab === "pages" && <PagesList token={token} query={query} onSelect={(v) => addFilter("page", v)} />}
      {tab === "countries" && (
        <DimList
          token={token}
          query={query}
          dim="country"
          onSelect={(v) => addFilter("country", v)}
          label={(v) => (
            <span className="inline-flex items-center gap-2">
              <Flag code={v} />
              {countryName(v)}
            </span>
          )}
        />
      )}
      {tab === "devices" && (
        <DimList
          token={token}
          query={query}
          dim="device"
          icon="device"
          onSelect={(v) => addFilter("device", v)}
          label={(v) => v.charAt(0).toUpperCase() + v.slice(1)}
        />
      )}
    </Card>
  );
}

function DimList({
  token,
  query,
  dim,
  icon,
  label,
  onSelect,
}: {
  token: string;
  query: string;
  dim: Dimension;
  icon?: "source" | "device";
  label?: (v: string) => ReactNode;
  onSelect: (v: string) => void;
}) {
  const b = useBreakdown(token, dim, query, 10);
  if (!b.data) return <Spinner />;
  return (
    <div className={cx("transition-opacity", b.isPlaceholderData && "opacity-60")}>
      <BarList
        data={b.data}
        icon={icon}
        renderLabel={label ? (r) => label(r.value) : undefined}
        onSelect={(r) => r.value && onSelect(r.value)}
      />
    </div>
  );
}

function PagesList({ token, query, onSelect }: { token: string; query: string; onSelect: (v: string) => void }) {
  const p = usePages(token, query, 10);
  if (!p.data) return <Spinner />;
  return (
    <div className={cx("transition-opacity", p.isPlaceholderData && "opacity-60")}>
      <BarList data={p.data} onSelect={(r) => r.value && onSelect(r.value)} />
    </div>
  );
}
