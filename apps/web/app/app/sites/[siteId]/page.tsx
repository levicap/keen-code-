"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { InstallSnippet } from "@/components/snippet";
import { TrafficRevenueChart } from "@/components/traffic-revenue-chart";
import { Alert, Card, Spinner, cx } from "@/components/ui";
import { useInsights } from "@/lib/ai";
import { type Site } from "@/lib/api";
import { useSite } from "@/lib/queries";
import {
  DIMENSIONS,
  PERIODS,
  countryName,
  fmtDuration,
  fmtInt,
  fmtMoney,
  fmtPct,
  useGoalStats,
  useInstallStatus,
  useOverview,
  useRevenue,
  useRevenueSeries,
  useStatsParams,
  useRevenueConnected,
  useTimeseries,
  type Dimension,
  type Period,
} from "@/lib/stats";
import { useOnline } from "@/lib/realtime";
import { Board } from "@/components/board/board";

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
  const [interval, setInterval] = useState<"day" | "hour" | null>(null);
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
        waiting={waiting}
        known={!!install.data}
        onInstall={() => setShowInstall((v) => !v)}
        interval={interval}
        setInterval={setInterval}
      />
      {showInstall && (
        <Card className="flex flex-col gap-4 rounded-3xl p-6">
          <h2 className="font-medium">Install the script</h2>
          <InstallSnippet site={site} />
          <p className="text-sm text-muted">This page updates by itself as soon as the first event arrives.</p>
        </Card>
      )}
      <Body site={site} interval={interval} />
    </div>
  );
}

const HOURLY_OK: Period[] = ["today", "yesterday", "7d", "30d"];

function Controls({
  waiting,
  known,
  onInstall,
  interval,
  setInterval,
}: {
  waiting: boolean;
  known: boolean;
  onInstall: () => void;
  interval: "day" | "hour" | null;
  setInterval: (i: "day" | "hour" | null) => void;
}) {
  const { period, filters, setPeriod, removeFilter } = useStatsParams();
  const singleDay = period === "today" || period === "yesterday";
  const current = interval ?? (singleDay ? "hour" : "day");
  return (
    <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-h-8 items-center gap-2.5 text-sm">
        {known && (
          <>
            {waiting ? (
              <span
                aria-hidden
                className="size-4 animate-spin rounded-full border-2 border-accent/25 border-t-accent motion-reduce:animate-none"
              />
            ) : (
              <span className="relative flex size-2.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-good opacity-60 motion-reduce:hidden" />
                <span className="relative inline-flex size-2.5 rounded-full bg-good" />
              </span>
            )}
            <span className="font-semibold tracking-tight">{waiting ? "Waiting for first events" : "Live events active"}</span>
            <span className="text-xs text-muted">·</span>
            <button
              type="button"
              onClick={onInstall}
              className="text-xs font-medium text-accent underline underline-offset-2 hover:text-accent-strong"
            >
              See installation
            </button>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
        {(Object.entries(filters) as [Dimension, string][]).map(([dim, value]) => (
          <span
            key={dim}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-accent/50 bg-accent-soft pr-1 pl-2.5 text-xs"
          >
            <span className="text-muted">{DIMENSIONS[dim]}</span>
            <span className="max-w-40 truncate font-semibold">{dim === "country" ? countryName(value) : value || "(none)"}</span>
            <button
              onClick={() => removeFilter(dim)}
              className="rounded px-1 text-muted hover:bg-surface hover:text-text"
              aria-label={`Remove ${DIMENSIONS[dim]} filter`}
            >
              ✕
            </button>
          </span>
        ))}
        <label className="relative inline-flex h-8 items-center rounded-xl border border-border bg-surface pl-3 text-xs font-medium shadow-sm">
          <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5 text-muted">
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
              if (!HOURLY_OK.includes(p)) setInterval(null);
              setPeriod(p);
            }}
            className="h-full appearance-none bg-transparent pr-7 pl-2 font-medium outline-none"
          >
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
            <path d="M19 9l-7 7-7-7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </label>
        <div
          role="radiogroup"
          aria-label="Resolution"
          className="inline-flex rounded-lg border border-border bg-surface-2 p-0.5 text-xs font-medium"
        >
          {(["day", "hour"] as const).map((i) => {
            const disabled = i === "hour" ? !HOURLY_OK.includes(period) : singleDay;
            return (
              <button
                key={i}
                role="radio"
                aria-checked={current === i}
                disabled={disabled}
                title={
                  disabled
                    ? i === "hour"
                      ? "Hourly data is available for up to 30 days"
                      : "Pick a longer range for daily data"
                    : undefined
                }
                onClick={() => setInterval(i)}
                className={cx(
                  "rounded-md px-2.5 py-1 disabled:cursor-not-allowed disabled:opacity-40",
                  current === i ? "bg-surface font-semibold text-text shadow-sm" : "text-muted hover:text-text",
                )}
              >
                {i === "day" ? "Daily" : "Hourly"}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Body({ site, interval }: { site: Site; interval: "day" | "hour" | null }) {
  const siteId = site.id;
  const { query } = useStatsParams();
  const overview = useOverview(siteId, query);
  const series = useTimeseries(siteId, interval ? `${query}&interval=${interval}` : query);
  const { connected } = useRevenueConnected(siteId);
  const revenue = useRevenue(siteId, query, connected);
  const revSeries = useRevenueSeries(siteId, query);
  const online = useOnline(`/api/v1/sites/${siteId}`);

  if (overview.error) return <Alert>{overview.error.message}</Alert>;
  const cur = overview.data?.current;
  const prev = overview.data?.previous;
  const rev = connected ? revenue.data : undefined;
  const currency = rev?.currency ?? revSeries.data?.currency ?? site.currency;
  const fading = overview.isPlaceholderData || series.isPlaceholderData;
  const loading = <T,>(v: T | undefined, f: (x: T) => string | null) => (v === undefined ? undefined : f(v));
  const showRevenueBars = connected && series.data?.interval === "day" && !!revSeries.data;
  const peak = series.data ? Math.max(0, ...series.data.points.map((p) => p.visitors ?? 0)) : 0;

  return (
    <>
      <Card
        className={cx("rounded-3xl p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)] transition-opacity sm:p-7", fading && "opacity-60")}
      >
        <div className="grid grid-cols-2 gap-x-3 gap-y-5 border-b border-border pb-6 sm:grid-cols-4 lg:grid-cols-7">
          <Metric
            label="Visitors"
            value={loading(cur, (c) => (c.visitors === null ? null : fmtInt(c.visitors)))}
            current={cur?.visitors}
            previous={prev?.visitors}
          />
          <Metric
            label="Revenue"
            value={
              connected
                ? loading(rev, (r) => (r.current.revenue === null ? null : fmtMoney(r.current.revenue, r.currency, true)))
                : "connect"
            }
            current={rev?.current.revenue}
            previous={rev?.previous.revenue}
            connectHref={`/app/sites/${siteId}/settings?tab=integrations`}
          />
          <Metric
            label="Conversion rate"
            value={
              connected
                ? loading(rev, (r) => (r.current.conversion_rate === null ? null : fmtPct(r.current.conversion_rate)))
                : "—"
            }
            current={rev?.current.conversion_rate}
            previous={rev?.previous.conversion_rate}
          />
          <Metric
            label="Revenue/visitor"
            value={
              connected
                ? loading(rev, (r) =>
                    r.current.revenue_per_visitor === null
                      ? null
                      : fmtMoney(Math.round(r.current.revenue_per_visitor), r.currency),
                  )
                : "—"
            }
            current={rev?.current.revenue_per_visitor}
            previous={rev?.previous.revenue_per_visitor}
          />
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
            value={online.data === undefined ? undefined : fmtInt(online.data)}
            href={`/app/sites/${siteId}/realtime`}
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
            timezone={site.timezone}
          />
        ) : (
          <div className="flex h-72 items-center justify-center">
            <Spinner />
          </div>
        )}
      </Card>

      <Board site={site} query={query} />

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <GoalsCard siteId={siteId} query={query} />
        <InsightsCard siteId={siteId} timezone={site.timezone} />
      </div>
    </>
  );
}

function Arrow({ up }: { up: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="ml-0.5 size-3">
      <path d={up ? "M5 10l7-7 7 7M12 3v18" : "M19 14l-7 7-7-7M12 21V3"} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Metric({
  label,
  value,
  current,
  previous,
  upIsGood = true,
  connectHref,
  href,
}: {
  label: ReactNode;
  value: string | null | undefined; // undefined: loading; null: not enough data; "connect": Stripe not connected
  current?: number | null;
  previous?: number | null;
  upIsGood?: boolean;
  connectHref?: string;
  href?: string;
}) {
  let delta: number | null = null;
  if (current != null && previous != null && previous > 0) delta = (current - previous) / previous;
  const good = delta !== null && delta > 0 === upIsGood;
  const body = (
    <>
      <div className="text-xs font-medium text-muted">{label}</div>
      <div
        className={cx(
          "mt-1 text-2xl font-bold tracking-tight tabular-nums lg:text-[1.7rem]",
          (value === null || value === "—") && "text-muted",
        )}
      >
        {value === undefined ? (
          <span className="inline-block h-7 w-16 animate-pulse rounded bg-border/60" />
        ) : value === "connect" ? (
          <Link
            href={connectHref!}
            className="text-base font-semibold text-accent underline underline-offset-2 hover:text-accent-strong"
          >
            Connect Stripe
          </Link>
        ) : (
          (value ?? "—")
        )}
      </div>
      {delta !== null && Math.abs(delta) >= 0.005 ? (
        <div className={cx("mt-0.5 flex items-center text-xs font-medium", good ? "text-good" : "text-danger")}>
          {fmtPct(Math.abs(delta))}
          <Arrow up={delta > 0} />
        </div>
      ) : value === null ? (
        <div className="mt-0.5 text-xs text-muted">Not enough data</div>
      ) : null}
    </>
  );
  return href ? (
    <Link href={href} className="rounded-lg transition-colors hover:text-accent">
      {body}
    </Link>
  ) : (
    <div>{body}</div>
  );
}

function Panel({
  title,
  href,
  action,
  footer,
  children,
}: {
  title: ReactNode;
  href?: string;
  action?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="flex min-h-[240px] flex-col rounded-2xl p-5 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-border pb-3">
        {typeof title === "string" ? <h2 className="text-sm font-semibold tracking-tight">{title}</h2> : title}
        {action ??
          (href && (
            <Link href={href} className="text-xs font-medium text-muted hover:text-text">
              See all
            </Link>
          ))}
      </div>
      <div className="flex flex-1 flex-col">{children}</div>
      {footer && (
        <div className="mt-3 flex items-center justify-between border-t border-border pt-3 text-xs text-muted">{footer}</div>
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
    <Panel title="Goals & events" href={goals.length ? `/app/sites/${siteId}/settings?tab=goals` : undefined}>
      {!stats.data ? (
        <Spinner />
      ) : goals.length === 0 ? (
        <Empty>
          <span className="font-semibold text-text">No goals yet</span>
          <span className="mt-1 max-w-56 text-[11px] leading-relaxed font-normal">
            Track clicks, signups or purchases with <code>keen.track()</code> and turn them into goals.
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
            <li key={g.id} className="flex items-center justify-between gap-2 border-b border-border/60 py-1.5 last:border-0">
              <span className="truncate">{g.name}</span>
              <span className="shrink-0 tabular-nums">
                {g.visitors === null ? (
                  <span className="text-xs text-muted">Not enough data</span>
                ) : (
                  <>
                    <span className="font-medium">{fmtInt(g.visitors)}</span>
                    <span className="ml-2 text-xs text-muted">{g.rate === null ? "—" : fmtPct(g.rate)}</span>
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

function InsightsCard({ siteId, timezone }: { siteId: string; timezone: string }) {
  const insights = useInsights(siteId, 2);
  const list = insights.data ?? [];
  return (
    <Panel title="Insights" href={`/app/sites/${siteId}/insights`}>
      {!insights.data ? (
        <Spinner />
      ) : list.length === 0 ? (
        <Empty>
          <span className="font-semibold text-text">Nothing unusual yet</span>
          <span className="mt-1 max-w-56 text-[11px] leading-relaxed font-normal">
            Significant changes in traffic, conversion and revenue appear here once there’s a full week of data.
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
                    i.severity === "warning" ? "bg-warning" : i.severity === "positive" ? "bg-good" : "bg-accent",
                  )}
                />
                <span className="text-muted">
                  {new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: timezone }).format(
                    new Date(i.period_end),
                  )}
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
