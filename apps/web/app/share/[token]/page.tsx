"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { DimIcon } from "@/components/dim-icon";
import { StatsToolbar } from "@/components/stats-toolbar";
import { ThemeToggle } from "@/components/theme-toggle";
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
          <div className="hidden sm:block">
            <ThemeToggle />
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
  const { query, addFilter } = useStatsParams();
  const overview = useOverview(token, query);
  const series = useTimeseries(token, query);
  const revenue = useRevenue(token, query, info.revenue);
  const revSeries = useRevenueSeries(token, query, info.revenue);
  const online = useOnline(`/api/v1/share/${token}`).data;
  const cur = overview.data?.current;
  const rev = info.revenue ? revenue.data : undefined;
  const fading = overview.isPlaceholderData || series.isPlaceholderData;
  const select = (dim: Dimension) => (value: string) => addFilter(dim, value);

  const metrics: [string, string | null | undefined][] = [
    ["Visitors", cur && (cur.visitors === null ? null : fmtInt(cur.visitors))],
    ["Visits", cur && (cur.sessions === null ? null : fmtInt(cur.sessions))],
    ["Pageviews", cur && (cur.pageviews === null ? null : fmtInt(cur.pageviews))],
    ["Bounce rate", cur && (cur.bounce_rate === null ? null : fmtPct(cur.bounce_rate))],
    ["Visit duration", cur && (cur.avg_duration === null ? null : fmtDuration(cur.avg_duration))],
    ...(info.revenue
      ? ([
          ["Revenue", rev && (rev.current.revenue === null ? null : fmtMoney(rev.current.revenue, rev.currency, true))],
          ["Conversion rate", rev && (rev.current.conversion_rate === null ? null : fmtPct(rev.current.conversion_rate))],
        ] as [string, string | null | undefined][])
      : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatsToolbar />
        {online !== undefined && (
          <p className="flex items-center gap-2 text-sm text-muted">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-good opacity-60 motion-reduce:hidden" />
              <span className="relative inline-flex size-2 rounded-full bg-good" />
            </span>
            <span className="font-semibold text-text tabular-nums">{fmtInt(online)}</span> online now
          </p>
        )}
      </div>

      <Card className={cx("rounded-3xl p-5 transition-opacity sm:p-7", fading && "opacity-60")}>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-5 border-b border-border pb-6 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-7">
          {metrics.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs font-medium text-muted">{label}</dt>
              <dd className="mt-1 text-2xl font-bold tracking-tight tabular-nums">
                {value === undefined ? "…" : value === null ? <span className="text-base text-muted">Not enough data</span> : value}
              </dd>
            </div>
          ))}
        </dl>
        <div className="pt-5">
          {series.data ? (
            <TrafficRevenueChart
              visitors={series.data.points.map((p) => ({ t: p.t, v: p.visitors }))}
              revenue={
                info.revenue && series.data.interval === "day" && revSeries.data
                  ? revSeries.data.points.map((p) => ({ t: p.t, v: p.revenue }))
                  : null
              }
              currency={revSeries.data?.currency ?? info.currency}
              interval={series.data.interval}
              timezone={info.timezone}
            />
          ) : (
            <div className="flex h-64 items-center justify-center">
              <Spinner />
            </div>
          )}
        </div>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <BreakdownCard
          token={token}
          query={query}
          dim="source"
          title="Sources"
          onSelect={select("source")}
          label={(v) => (
            <span className="inline-flex items-center gap-2">
              <DimIcon dim="source" value={v} />
              {v}
            </span>
          )}
        />
        <PagesCard token={token} query={query} onSelect={select("page")} />
        <BreakdownCard
          token={token}
          query={query}
          dim="country"
          title="Countries"
          onSelect={select("country")}
          label={(v) => (
            <>
              <span aria-hidden className="mr-1.5">
                <Flag code={v} />
              </span>
              {countryName(v)}
            </>
          )}
        />
        <BreakdownCard
          token={token}
          query={query}
          dim="device"
          title="Devices"
          onSelect={select("device")}
          label={(v) => (
            <span className="inline-flex items-center gap-2">
              <DimIcon dim="device" value={v} />
              {v.charAt(0).toUpperCase() + v.slice(1)}
            </span>
          )}
        />
      </div>
    </div>
  );
}

type ListRow = { value: string; visitors: number };

function BarCard({
  title,
  rows,
  other,
  suppressed,
  loading,
  onSelect,
  label = (v) => v,
}: {
  title: string;
  rows: ListRow[];
  other?: ListRow;
  suppressed?: boolean;
  loading: boolean;
  onSelect: (v: string) => void;
  label?: (v: string) => ReactNode;
}) {
  const max = Math.max(1, ...rows.map((r) => r.visitors));
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="font-semibold">{title}</h2>
        <span className="text-xs text-muted">Visitors</span>
      </div>
      {loading ? (
        <Spinner />
      ) : suppressed || rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">{suppressed ? "Not enough data to show safely." : "No data yet."}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {rows.map((r) => (
            <li key={r.value}>
              <button
                onClick={() => r.value && onSelect(r.value)}
                className="relative flex w-full items-center justify-between gap-3 overflow-hidden rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-surface-2"
                title="Filter by this"
              >
                <span aria-hidden className="absolute inset-y-0.5 left-0 rounded-md bg-accent/10" style={{ width: `${(r.visitors / max) * 100}%` }} />
                <span className="relative truncate">{r.value ? label(r.value) : "(none)"}</span>
                <span className="relative shrink-0 font-semibold tabular-nums">{fmtInt(r.visitors)}</span>
              </button>
            </li>
          ))}
          {other && (
            <li className="flex justify-between px-2.5 py-1.5 text-sm text-muted">
              <span>Other</span>
              <span className="tabular-nums">{fmtInt(other.visitors)}</span>
            </li>
          )}
        </ul>
      )}
    </Card>
  );
}

function BreakdownCard({
  token,
  query,
  dim,
  title,
  onSelect,
  label,
}: {
  token: string;
  query: string;
  dim: Dimension;
  title: string;
  onSelect: (v: string) => void;
  label?: (v: string) => ReactNode;
}) {
  const b = useBreakdown(token, dim, query, 8);
  return (
    <BarCard
      title={title}
      rows={b.data?.rows ?? []}
      other={b.data?.other}
      suppressed={b.data?.suppressed}
      loading={!b.data}
      onSelect={onSelect}
      label={label}
    />
  );
}

function PagesCard({ token, query, onSelect }: { token: string; query: string; onSelect: (v: string) => void }) {
  const p = usePages(token, query, 8);
  return (
    <BarCard
      title="Pages"
      rows={p.data?.rows ?? []}
      other={p.data?.other}
      suppressed={p.data?.suppressed}
      loading={!p.data}
      onSelect={onSelect}
    />
  );
}
