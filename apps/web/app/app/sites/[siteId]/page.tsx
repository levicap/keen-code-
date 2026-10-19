"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { InstallSnippet } from "@/components/snippet";
import { TrafficRevenueChart } from "@/components/traffic-revenue-chart";
import { Alert, Card, Mascot, Spinner, cx } from "@/components/ui";
import { useInsights } from "@/lib/ai";
import type { Site } from "@/lib/api";
import { useSite } from "@/lib/queries";
import { comparisonLabel } from "@/lib/comparison";
import {
  INTERVALS,
  PERIODS,
  fmtDuration,
  fmtInt,
  fmtMoney,
  fmtPct,
  useBreakdown,
  useGoalStats,
  useInstallStatus,
  useOverview,
  useRevenue,
  useRevenueSeries,
  useStatsParams,
  useRevenueConnected,
  useTimeseries,
  type Interval,
  type Period,
  type ComparisonRange,
} from "@/lib/stats";
import { useOnline } from "@/lib/realtime";
import { Board } from "@/components/board/board";
import { FilterControls } from "@/components/filter-bar";
import { Metric } from "@/components/overview/metric";
import { ChartTitle, ICONS, KeyInsightsCard, KpiCard, KpiGrid, PanelIcon, type InsightPoint } from "@/components/overview/dashboard-parts";

export default function SiteOverviewPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Overview />
    </Suspense>
  );
}

function Overview() {
  const { siteId } = useParams<{ siteId: string }>();
  const site = useSite(siteId).data;
  const install = useInstallStatus(siteId, true);
  const waiting = install.data ? !install.data.has_events : false;
  const [showInstall, setShowInstall] = useState(false);
  const [interval, setInterval] = useState<Interval | null>(null);
  const qc = useQueryClient();
  const sawWaiting = useRef(false);
  const hasEvents = install.data?.has_events;
  // When the first event arrives, refresh everything that was loaded empty.
  useEffect(() => {
    if (hasEvents === false) sawWaiting.current = true;
    if (hasEvents && sawWaiting.current) {
      sawWaiting.current = false;
      qc.invalidateQueries({ queryKey: ["stats", siteId] });
    }
  }, [hasEvents, qc, siteId]);

  if (!site) return <Spinner />;

  return (
    <div className="flex flex-col gap-5">
      <Controls
        site={site}
        waiting={waiting}
        known={!!install.data}
        onInstall={() => setShowInstall((v) => !v)}
        interval={interval}
        setInterval={setInterval}
      />
      {waiting ? (
        <SetupChecklist site={site} />
      ) : (
        showInstall && (
          <Card className="flex flex-col gap-4 p-6">
            <h2 className="font-semibold">Install the script</h2>
            <InstallSnippet site={site} />
            <p className="text-sm text-muted">
              This page updates by itself as soon as the first event arrives.
            </p>
          </Card>
        )
      )}
      {!waiting && <Body site={site} interval={interval} />}
    </div>
  );
}

// Which chart resolutions each range offers (hourly needs 31 days at most).
const INTERVALS_FOR: Record<Period, Interval[]> = {
  today: ["hour"],
  yesterday: ["hour"],
  "7d": ["hour", "day"],
  "30d": ["hour", "day", "week"],
  "90d": ["day", "week", "month"],
  "12m": ["day", "week", "month"],
  custom: ["day", "week", "month"],
};

function intervalsFor(period: Period, range?: ComparisonRange): Interval[] {
  if (period !== "custom" || !range) return INTERVALS_FOR[period];
  const days = (Date.parse(range.to) - Date.parse(range.from)) / 86_400_000 + 1;
  if (days <= 2) return ["hour", "day"];
  return [...(days <= 31 ? ["hour" as const] : []), "day", "week", ...(days >= 60 ? ["month" as const] : [])];
}

function Controls({
  site,
  waiting,
  known,
  onInstall,
  interval,
  setInterval,
}: {
  site: Site;
  waiting: boolean;
  known: boolean;
  onInstall: () => void;
  interval: Interval | null;
  setInterval: (i: Interval | null) => void;
}) {
  const { period, setPeriod, primaryRange } = useStatsParams();
  const allowed = intervalsFor(period, primaryRange);
  const defaultInterval = allowed.includes("hour") && (period === "today" || period === "yesterday" || (period === "custom" && allowed.length === 2)) ? "hour" : "day";
  const current = interval && allowed.includes(interval) ? interval : defaultInterval;
  return (
    <div className="flex flex-wrap items-center gap-2.5 pt-1">
      <h1 className="sr-only">{site.name} overview</h1>
      <div className="order-last ml-auto flex min-h-8 items-center gap-2 text-sm">
        {known && (
          <>
            {waiting ? (
              <span
                aria-hidden
                className="size-3.5 animate-spin rounded-full border-2 border-accent/25 border-t-accent motion-reduce:animate-none"
              />
            ) : (
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-good opacity-60 motion-reduce:hidden" />
                <span className="relative inline-flex size-2 rounded-full bg-good" />
              </span>
            )}
            <span className="font-medium">{waiting ? "Waiting for first events" : "Live"}</span>
            {!waiting && (
              <button
                type="button"
                onClick={onInstall}
                className="ml-1 text-[13px] font-medium text-muted underline underline-offset-2 hover:text-text"
              >
                Installation
              </button>
            )}
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <FilterControls siteId={site.id} timezone={site.timezone} />
        <label className="relative inline-flex h-[38px] items-center rounded-[11px] border border-border bg-surface pl-3 text-sm font-semibold">
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="size-4 text-muted"
          >
            <path
              d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
              strokeLinecap="round"
            />
          </svg>
          <span className="sr-only">Date range</span>
          <select
            value={period}
            onChange={(e) => {
              const p = e.target.value as Period;
              if (interval && !intervalsFor(p, primaryRange).includes(interval)) setInterval(null);
              setPeriod(p);
            }}
            className="h-full appearance-none bg-transparent pr-7 pl-2 font-medium outline-none"
          >
            {primaryRange && <option value="custom">A: {primaryRange.from} – {primaryRange.to}</option>}
            {PERIODS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="pointer-events-none absolute right-2.5 size-3 text-muted"
          >
            <path
              d="M19 9l-7 7-7-7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </label>
        <div
          role="radiogroup"
          aria-label="Resolution"
          className="inline-flex rounded-[10px] bg-surface-2 p-[3px] text-[13px] font-medium"
        >
          {INTERVALS.map(({ value: i, label }) => {
            const disabled = !allowed.includes(i);
            return (
              <button
                key={i}
                role="radio"
                aria-checked={current === i}
                disabled={disabled}
                title={
                  disabled
                    ? i === "hour"
                      ? "Hourly data is available for up to 31 days"
                      : "Pick a longer range for this resolution"
                    : undefined
                }
                onClick={() => setInterval(i)}
                className={cx(
                  "h-8 rounded-lg px-2.5 disabled:cursor-not-allowed disabled:opacity-40",
                  current === i
                    ? "bg-surface text-text shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                    : "text-muted hover:text-text",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Body({
  site,
  interval,
}: {
  site: Site;
  interval: Interval | null;
}) {
  const siteId = site.id;
  const { query, compare, period, primaryRange } = useStatsParams();
  const selectedInterval = interval && intervalsFor(period, primaryRange).includes(interval) ? interval : null;
  const overview = useOverview(siteId, query);
  const series = useTimeseries(
    siteId,
    selectedInterval ? `${query}&interval=${selectedInterval}` : query,
  );
  const { connected } = useRevenueConnected(siteId);
  const revenue = useRevenue(siteId, query, connected);
  const revSeries = useRevenueSeries(siteId, query);
  const online = useOnline(`/api/v1/sites/${siteId}`);

  if (overview.error) return <Alert>{overview.error.message}</Alert>;
  const cur = overview.data?.current;
  // Without comparison data (too old for these filters) no change is shown.
  const prev = !compare || overview.data?.compare?.available === false ? undefined : overview.data?.previous;
  const comparePoints = compare && series.data?.compare?.available ? series.data.compare_points : null;
  const rev = connected ? revenue.data : undefined;
  const currency = rev?.currency ?? revSeries.data?.currency ?? site.currency;
  const fading = overview.isPlaceholderData || series.isPlaceholderData;
  const loading = <T,>(v: T | undefined, f: (x: T) => string | null) =>
    v === undefined ? undefined : f(v);
  const showRevenueBars =
    connected && series.data?.interval === "day" && !!revSeries.data;
  const peak = series.data
    ? Math.max(0, ...series.data.points.map((p) => p.visitors ?? 0))
    : 0;

  return (
    <>
      <Card className="p-1.5">
      <KpiGrid fading={fading} inCard>
          <KpiCard kind="visitors">
            <Metric
              label="Visitors"
              value={loading(cur, (c) =>
                c.visitors === null ? null : fmtInt(c.visitors),
              )}
              current={cur?.visitors}
              previous={prev?.visitors}
            />
          </KpiCard>
          <KpiCard kind="revenue">
            <Metric
              label="Revenue"
              value={
                connected
                  ? loading(rev, (r) =>
                      r.current.revenue === null
                        ? null
                        : fmtMoney(r.current.revenue, r.currency, true),
                    )
                  : "connect"
              }
              current={rev?.current.revenue}
              previous={compare ? rev?.previous.revenue : undefined}
              connectHref={`/app/sites/${siteId}/settings?tab=integrations`}
            />
          </KpiCard>
          <KpiCard kind="conversion">
            <Metric
              label="Conversion rate"
              value={
                connected
                  ? loading(rev, (r) =>
                      r.current.conversion_rate === null
                        ? null
                        : fmtPct(r.current.conversion_rate),
                    )
                  : "—"
              }
              current={rev?.current.conversion_rate}
              previous={compare ? rev?.previous.conversion_rate : undefined}
            />
          </KpiCard>
          <KpiCard kind="rpv">
            <Metric
              label="Revenue/visitor"
              value={
                connected
                  ? loading(rev, (r) =>
                      r.current.revenue_per_visitor === null
                        ? null
                        : fmtMoney(
                            Math.round(r.current.revenue_per_visitor),
                            r.currency,
                          ),
                    )
                  : "—"
              }
              current={rev?.current.revenue_per_visitor}
              previous={compare ? rev?.previous.revenue_per_visitor : undefined}
            />
          </KpiCard>
          <KpiCard kind="bounce">
            <Metric
              label="Bounce rate"
              value={loading(cur, (c) =>
                c.bounce_rate === null
                  ? c.suppressed
                    ? null
                    : "—"
                  : fmtPct(c.bounce_rate),
              )}
              current={cur?.bounce_rate}
              previous={prev?.bounce_rate}
              upIsGood={false}
            />
          </KpiCard>
          <KpiCard kind="session">
            <Metric
              label="Session time"
              value={loading(cur, (c) =>
                c.avg_duration === null
                  ? c.suppressed
                    ? null
                    : "—"
                  : fmtDuration(c.avg_duration),
              )}
              current={cur?.avg_duration}
              previous={prev?.avg_duration}
            />
          </KpiCard>
          <KpiCard kind="online">
            <Metric
              label={
                <span className="flex items-center gap-1.5">
                  Online
                  <span
                    aria-hidden
                    className="size-2 animate-pulse rounded-full bg-good motion-reduce:animate-none"
                  />
                </span>
              }
              value={online.data === undefined ? undefined : fmtInt(online.data)}
              href={`/app/sites/${siteId}/realtime`}
            />
          </KpiCard>
      </KpiGrid>

      <div
        className={cx(
          "mx-3 mt-1.5 mb-2 border-t border-border px-2 pt-5 pb-2 transition-opacity sm:mx-4",
          fading && "opacity-60",
        )}
      >
        <ChartTitle />
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pt-3 pb-2 text-xs font-medium text-muted">
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="inline-block h-0.5 w-3 rounded-full bg-series-1"
            />
            Unique visitors{peak > 0 && ` (peak: ${fmtInt(peak)})`}
          </span>
          {comparePoints && (
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-0 w-3 border-t-2 border-dashed border-series-2" />
              {comparisonLabel(series.data?.compare)}
            </span>
          )}
          {series.data?.compare?.available === false && (
            <span title={series.data.compare.note}>Comparison unavailable for these filters</span>
          )}
          {cur?.aggregated && <span title="Older than the raw data retention: bounce rate and session time aren't kept.">From long-term aggregates</span>}
          {showRevenueBars && (
            <span className="flex items-center gap-1.5">
              <span
                aria-hidden
                className="inline-block size-2.5 rounded-sm bg-series-3"
              />
              Daily revenue ({currency})
            </span>
          )}
        </div>
        {series.data ? (
          <TrafficRevenueChart
            visitors={series.data.points.map((p) => ({
              t: p.t,
              v: p.visitors,
            }))}
            revenue={
              showRevenueBars
                ? revSeries.data!.points.map((p) => ({ t: p.t, v: p.revenue }))
                : null
            }
            compare={comparePoints?.map((p) => ({ t: p.t, v: p.visitors })) ?? null}
            compareLabel={comparisonLabel(series.data.compare)}
            primaryLabel={primaryRange ? `${primaryRange.from} – ${primaryRange.to}` : "Selected period"}
            currency={currency}
            interval={series.data.interval}
            timezone={site.timezone}
          />
        ) : (
          <div className="flex h-72 items-center justify-center">
            <Spinner />
          </div>
        )}
      </div>
      </Card>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-8">
          <Board site={site} query={query} />
        </div>
        <KeyInsights
          site={site}
          query={query}
          visitors={cur?.visitors ?? null}
          previous={prev?.visitors ?? null}
          bounce={cur?.bounce_rate ?? null}
          points={series.data?.points ?? []}
          interval={series.data?.interval === "hour" ? "hour" : "day"}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <GoalsCard siteId={siteId} query={query} />
        <InsightsCard siteId={siteId} timezone={site.timezone} />
      </div>
    </>
  );
}

function Panel({
  title,
  icon,
  tint = "",
  href,
  action,
  footer,
  children,
}: {
  title: ReactNode;
  icon?: ReactNode;
  tint?: string;
  href?: string;
  action?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className={cx("flex min-h-[240px] flex-col p-5", tint)}>
      <div className="mb-3 flex items-center justify-between gap-2 pb-1">
        <h2 className="flex items-center gap-2.5 text-[15px] font-semibold">
          {icon}
          {title}
        </h2>
        {action ??
          (href && (
            <Link
              href={href}
              className="text-xs font-medium text-muted hover:text-text"
            >
              See all
            </Link>
          ))}
      </div>
      <div className="flex flex-1 flex-col">{children}</div>
      {footer && (
        <div className="mt-3 flex items-center justify-between border-t border-border pt-3 text-xs text-muted">
          {footer}
        </div>
      )}
    </Card>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center py-8 text-center text-xs font-medium text-muted">
      {children}
    </div>
  );
}

function GoalsCard({ siteId, query }: { siteId: string; query: string }) {
  const stats = useGoalStats(siteId, query);
  const goals = stats.data?.goals ?? [];
  return (
    <Panel
      title="Goals & events"
      icon={<PanelIcon d={ICONS.target} tone="bg-accent-soft text-accent" />}
            href={
        goals.length ? `/app/sites/${siteId}/settings?tab=goals` : undefined
      }
    >
      {!stats.data ? (
        <Spinner />
      ) : goals.length === 0 ? (
        <Empty>
          <span className="font-semibold text-text">No goals yet</span>
          <span className="mt-1 max-w-56 text-[11px] leading-relaxed font-normal">
            Track clicks, signups or purchases with <code>keen.track()</code>{" "}
            and turn them into goals.
          </span>
          <Link
            href={`/app/sites/${siteId}/settings?tab=goals`}
            className="mt-3.5 rounded-xl bg-accent px-4 py-1.5 text-xs font-semibold text-on-accent shadow-sm hover:bg-accent-strong"
          >
            Set up goals
          </Link>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {goals.slice(0, 6).map((g) => (
            <li
              key={g.id}
              className="flex items-center justify-between gap-2 border-b border-border/60 py-1.5 last:border-0"
            >
              <span className="truncate">{g.name}</span>
              <span className="shrink-0 tabular-nums">
                {g.visitors === null ? (
                  <span className="text-xs text-muted">Not enough data</span>
                ) : (
                  <>
                    <span className="font-medium">{fmtInt(g.visitors)}</span>
                    <span className="ml-2 text-xs text-muted">
                      {g.rate === null ? "—" : fmtPct(g.rate)}
                    </span>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function InsightsCard({
  siteId,
  timezone,
}: {
  siteId: string;
  timezone: string;
}) {
  const insights = useInsights(siteId, 2);
  const list = insights.data ?? [];
  return (
    <Panel
      title="Insights"
      icon={<PanelIcon d={ICONS.spark} tone="bg-good/10 text-good" />}
            href={`/app/sites/${siteId}/insights`}
    >
      {!insights.data ? (
        <Spinner />
      ) : list.length === 0 ? (
        <Empty>
          <span className="font-semibold text-text">Nothing unusual yet</span>
          <span className="mt-1 max-w-56 text-[11px] leading-relaxed font-normal">
            Significant changes in traffic, conversion and revenue appear here
            once there’s a full week of data.
          </span>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((i) => (
            <li key={i.id} className="text-sm">
              <p className="flex items-center gap-1.5 text-[11px] font-medium">
                <span
                  aria-hidden
                  className={cx(
                    "size-1.5 rounded-full",
                    i.severity === "warning"
                      ? "bg-warning"
                      : i.severity === "positive"
                        ? "bg-good"
                        : "bg-accent",
                  )}
                />
                <span className="text-muted">
                  {new Intl.DateTimeFormat("en", {
                    month: "short",
                    day: "numeric",
                    timeZone: timezone,
                  }).format(new Date(i.period_end))}
                </span>
              </p>
              <p className="mt-0.5 font-medium">{i.title}</p>
              <p className="mt-0.5 line-clamp-2 text-xs text-muted">{i.body}</p>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

// KeyInsights: takeaways from this page's numbers; the top source comes from
// the sources breakdown. The stored, statistically tested insights are in
// the Insights card below.
function KeyInsights({
  site,
  query,
  ...input
}: {
  site: Site;
  query: string;
  visitors: number | null;
  previous: number | null;
  bounce: number | null;
  points: InsightPoint[];
  interval: "day" | "hour";
}) {
  const top = useBreakdown(site.id, "source", query, 1);
  return (
    <KeyInsightsCard
      input={{ ...input, timezone: site.timezone, topSource: top.data?.rows[0] ?? null }}
      seeAll={`/app/sites/${site.id}/insights`}
    />
  );
}

// SetupChecklist replaces the empty dashboard until the first event arrives:
// three steps, the install snippet inline, and a live "listening" state (the
// page switches to the dashboard by itself once an event lands).
function SetupChecklist({ site }: { site: Site }) {
  const domain = site.domains[0];
  const step = "flex gap-3.5 rounded-[14px] px-4";
  const num = "flex size-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold";
  return (
    <div className="flex flex-wrap items-start gap-6">
      <section aria-labelledby="setup-title" className="min-w-0 flex-[999_1_640px] rounded-[18px] border border-border bg-surface p-6 sm:p-7">
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-[1_1_320px]">
            <p className="text-[13px] font-semibold text-accent">Setup · 1 of 3 done</p>
            <h2 id="setup-title" className="mt-1 text-[26px] font-bold tracking-[-0.02em]">
              Let&rsquo;s get your first visitor in
            </h2>
            <p className="mt-1.5 text-[14.5px] text-muted">
              Install one line of code. This page switches to your live dashboard the moment an event arrives.
            </p>
          </div>
          <div aria-hidden className="flex gap-1.5 pt-2">
            <span className="h-1.5 w-11 rounded-full bg-accent" />
            <span className="h-1.5 w-11 rounded-full bg-accent/35" />
            <span className="h-1.5 w-11 rounded-full bg-border" />
          </div>
        </div>
        <ol className="mt-6 flex flex-col gap-3">
          <li className={cx(step, "items-center bg-surface-2/60 py-3.5")}>
            <span className={cx(num, "bg-good text-white")} aria-hidden>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" className="size-3.5">
                <path d="M5 12l5 5L20 7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="flex-1 text-[15px] font-semibold">Add your website</span>
            <span className="text-[13px] text-muted max-sm:hidden">
              {[domain, site.timezone, site.currency].filter(Boolean).join(" · ")}
            </span>
          </li>
          <li className={cx(step, "items-start border-[1.5px] border-accent py-4")}>
            <span className={cx(num, "bg-accent text-on-accent")}>2</span>
            <div className="flex min-w-0 flex-1 flex-col gap-3.5">
              <p className="text-[15px] font-semibold">Install the tracking script</p>
              <InstallSnippet site={site} />
              <div className="flex flex-wrap items-center gap-3 rounded-xl bg-accent-soft px-3.5 py-3">
                <span
                  aria-hidden
                  className="size-4 animate-spin rounded-full border-2 border-accent/25 border-t-accent motion-reduce:animate-none"
                />
                <span className="flex-[1_1_220px] text-sm" role="status">
                  <strong className="font-semibold">Listening for events</strong>
                  {domain && <span className="text-muted"> on {domain}…</span>}
                </span>
                {domain && (
                  <a
                    href={`https://${domain}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-[34px] items-center gap-1.5 rounded-[10px] border border-border bg-surface px-3 text-[13px] font-semibold hover:bg-surface-2"
                  >
                    Open site to test
                    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5">
                      <path d="M7 17L17 7M8 7h9v9" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </a>
                )}
              </div>
              <p className="text-[13px] text-muted">
                Need help?{" "}
                <Link href="/docs" className="font-medium text-accent hover:underline">
                  Read the install guide
                </Link>
              </p>
            </div>
          </li>
          <li className={cx(step, "flex-wrap items-center border border-border py-3.5")}>
            <span className={cx(num, "border-[1.5px] border-muted/40 text-muted")}>3</span>
            <div className="min-w-0 flex-[1_1_240px]">
              <p className="text-[15px] font-semibold">
                Attribute revenue <span className="font-normal text-muted">(optional)</span>
              </p>
              <p className="mt-0.5 text-[13.5px] text-muted">See which channels and pages bring paying customers.</p>
            </div>
            <Link
              href={`/app/sites/${site.id}/settings?tab=integrations`}
              className="inline-flex h-[34px] items-center rounded-[10px] border border-border bg-surface px-3 text-[13px] font-semibold hover:bg-surface-2"
            >
              Connect Stripe or RevenueCat
            </Link>
          </li>
        </ol>
      </section>
      <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
        <div className="flex items-end gap-3 px-2">
          <Mascot className="w-32 shrink-0" />
          <p className="mb-5 rounded-[14px] rounded-bl-[4px] border border-border bg-surface px-3.5 py-3 text-[13.5px] font-medium">
            I&rsquo;m watching for your first visitor. It usually takes about a minute.
          </p>
        </div>
        <div className="rounded-[18px] border border-border bg-surface p-5">
          <p className="text-sm font-semibold">What you&rsquo;ll see here</p>
          <ul className="mt-3 flex flex-col gap-2 text-[13.5px] text-muted">
            <li>Visitors, revenue and conversion in one chart</li>
            <li>Where customers come from, down to the campaign</li>
            <li>Live visitors on a globe, heatmaps and replays</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}
