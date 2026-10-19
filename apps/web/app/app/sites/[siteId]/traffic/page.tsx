"use client";

import { useParams, useRouter, useSearchParams, usePathname } from "next/navigation";
import { Suspense, useState, type ReactNode } from "react";
import { AreaChart } from "@/components/area-chart";
import { NotEnoughData } from "@/components/bar-list";
import { DimIcon, ICON_DIMS, type IconDim } from "@/components/dim-icon";
import { StatsToolbar } from "@/components/stats-toolbar";
import { Alert, Card, Spinner, cx } from "@/components/ui";
import { HourlyHeatmap } from "@/components/hourly-heatmap";
import { useSite } from "@/lib/queries";
import {
  countryName,
  FILTER_DIMENSIONS,
  fmtInt,
  fmtPct,
  useBreakdown,
  useOverview,
  useStatsParams,
  useTimeseries,
  WEEKDAYS,
  type FilterDim,
  type Row,
} from "@/lib/stats";
import { Flag } from "@/components/flag";
import { comparisonLabel } from "@/lib/comparison";

type TrafficDim = Exclude<FilterDim, "event" | "goal">;
const TRAFFIC_DIMS: TrafficDim[] = [
  "source", "medium", "campaign", "referrer", "landing_page", "entry_page", "exit_page",
  "country", "region", "device", "browser", "os", "hour_of_day", "weekday",
];

export default function TrafficPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Traffic />
    </Suspense>
  );
}

function Traffic() {
  const { siteId } = useParams<{ siteId: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const dim = (TRAFFIC_DIMS.includes(params.get("dim") as TrafficDim) ? params.get("dim") : "source") as TrafficDim;
  const { query, addFilter, compare } = useStatsParams();
  const data = useBreakdown(siteId, dim, query, 100);

  const comparing = !!compare && data.data?.compare?.available !== false;
  const setDim = (d: TrafficDim) => {
    const next = new URLSearchParams(params.toString());
    next.set("dim", d);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };
  const label = (v: string) =>
    dim === "country" ? (
      <span className="inline-flex items-center gap-2.5">
        <span aria-hidden className="flex">
          <Flag code={v} />
        </span>
        {countryName(v)}
      </span>
    ) : dim === "weekday" ? (
      WEEKDAYS[Number(v) - 1] ?? v
    ) : dim === "hour_of_day" ? (
      `${v.padStart(2, "0")}:00–${v.padStart(2, "0")}:59`
    ) : ICON_DIMS.has(dim) ? (
      <span className="inline-flex items-center gap-2.5">
        <DimIcon dim={dim as IconDim} value={v} />
        {v || "(none)"}
      </span>
    ) : (
      v || "(none)"
    );

  const labelText = (v: string) =>
    dim === "country"
      ? countryName(v)
      : dim === "weekday"
        ? (WEEKDAYS[Number(v) - 1] ?? v)
        : dim === "hour_of_day"
          ? `${v.padStart(2, "0")}:00–${v.padStart(2, "0")}:59`
          : v || "(none)";
  const rows = data.data?.rows ?? [];
  const top = Math.max(1, ...rows.map((r) => r.visitors));
  const cols = comparing ? 6 : 5;
  const th = "px-3 py-2.5 text-right text-xs font-medium tracking-[0.04em] whitespace-nowrap text-muted uppercase";
  const td = "h-11 px-3 text-right whitespace-nowrap";

  return (
    <div className="flex flex-col gap-[18px] pb-16">
      <StatsToolbar compare />
      <TrafficChart siteId={siteId} />

      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-[15px] font-semibold">Group by</h2>
          <div role="tablist" aria-label="Group traffic by" className="flex flex-1 flex-wrap gap-1.5">
            {TRAFFIC_DIMS.map((d) => (
              <button
                key={d}
                role="tab"
                aria-selected={d === dim}
                onClick={() => setDim(d)}
                className={cx(
                  "h-[34px] rounded-[9px] border px-3 text-[13px] font-medium transition-colors",
                  d === dim ? "border-text bg-text text-bg" : "border-border bg-surface text-muted hover:bg-surface-2 hover:text-text",
                )}
              >
                {FILTER_DIMENSIONS[d]}
              </button>
            ))}
          </div>
        </div>

        <div className={cx("overflow-x-auto transition-opacity", data.isPlaceholderData && "opacity-60")}>
          {data.error && <Alert>{data.error.message}</Alert>}
          {!data.data && (
            <div className="py-4">
              <Spinner />
            </div>
          )}
          {data.data?.suppressed && <NotEnoughData />}
          {data.data && !data.data.suppressed && (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border/60">
                  <th className={cx(th, "text-left")}>{FILTER_DIMENSIONS[dim]}</th>
                  <th className={th}>Visitors</th>
                  {comparing && <th className={th}>Change</th>}
                  <th className={th}>Sessions</th>
                  <th className={th}>Pageviews</th>
                  <th className="w-12 px-3 py-2.5">
                    <span className="sr-only">Filter</span>
                  </th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {rows.map((r) => (
                  <tr key={r.value} className="border-b border-border/60 last:border-0 hover:bg-surface-2/50">
                    <td className="h-11 max-w-md px-3">
                      <span className="relative flex min-w-[220px] items-center py-2.5">
                        <span
                          aria-hidden
                          className="absolute inset-y-[3px] -left-2 rounded-[7px] bg-series-1-soft"
                          style={{ width: `calc(${(r.visitors / top) * 100}% + 0.5rem)` }}
                        />
                        <span className="relative truncate font-medium">{label(r.value)}</span>
                      </span>
                    </td>
                    <td className={cx(td, "font-semibold")}>{fmtInt(r.visitors)}</td>
                    {comparing && (
                      <td className={td}>
                        <Change row={r} />
                      </td>
                    )}
                    <td className={td}>{fmtInt(r.sessions)}</td>
                    <td className={td}>{fmtInt(r.pageviews)}</td>
                    <td className="h-11 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => addFilter(dim, r.value)}
                        aria-label={`Filter by ${labelText(r.value)}`}
                        title="Filter by this value"
                        className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-surface text-muted hover:bg-surface-2 hover:text-text"
                      >
                        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-[13px]">
                          <path d="M3 4h18l-7 8v6l-4 2v-8z" />
                        </svg>
                      </button>
                    </td>
                  </tr>
                ))}
                {data.data.other && (
                  <tr className="text-muted">
                    <td className="h-11 px-3">
                      Other · {data.data.other_groups} smaller {data.data.other_groups === 1 ? "group" : "groups"}
                    </td>
                    <td className={td}>{fmtInt(data.data.other.visitors)}</td>
                    {comparing && <td />}
                    <td className={td}>{fmtInt(data.data.other.sessions)}</td>
                    <td className={td}>{fmtInt(data.data.other.pageviews)}</td>
                    <td />
                  </tr>
                )}
                {rows.length === 0 && !data.data.other && (
                  <tr>
                    <td colSpan={cols} className="px-3 py-6 text-center text-muted">
                      No data for this period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
        <p className="text-[13px] text-muted">
          Use the filter button to narrow the whole dashboard to that value. Groups with fewer visitors than this site&rsquo;s
          minimum group size are combined into &ldquo;Other&rdquo;.
          {compare && data.data?.compare?.available === false && ` ${data.data.compare.note}`}
        </p>
      </Card>
      <HourlyHeatmap siteId={siteId} />
    </div>
  );
}

type ChartMetric = "visitors" | "pageviews";

// TrafficChart: headline totals for the period, two of which pick the series drawn below.
function TrafficChart({ siteId }: { siteId: string }) {
  const { query, compare, primaryRange } = useStatsParams();
  const site = useSite(siteId).data;
  const overview = useOverview(siteId, query);
  const series = useTimeseries(siteId, query);
  const [metric, setMetric] = useState<ChartMetric>("visitors");
  const cur = overview.data?.current;
  // Without comparison data (too old for these filters) no change is shown.
  const prev = !compare || overview.data?.compare?.available === false ? undefined : overview.data?.previous;
  const fading = overview.isPlaceholderData || series.isPlaceholderData;
  const show = (v: number | null | undefined, f: (n: number) => string) =>
    cur === undefined ? undefined : v === null || v === undefined ? null : f(v);

  const tiles: { key: string; label: string; value: string | null | undefined; current?: number | null; previous?: number | null; metric?: ChartMetric }[] = [
    { key: "visitors", label: "Visitors", value: show(cur?.visitors, fmtInt), current: cur?.visitors, previous: prev?.visitors, metric: "visitors" },
    { key: "pageviews", label: "Pageviews", value: show(cur?.pageviews, fmtInt), current: cur?.pageviews, previous: prev?.pageviews, metric: "pageviews" },
    { key: "sessions", label: "Sessions", value: show(cur?.sessions, fmtInt), current: cur?.sessions, previous: prev?.sessions },
    {
      key: "vps",
      label: "Pages / session",
      value: show(cur?.views_per_session, (n) => n.toFixed(2)),
      current: cur?.views_per_session,
      previous: prev?.views_per_session,
    },
  ];

  if (overview.error) return <Alert>{overview.error.message}</Alert>;
  return (
    <Card className={cx("p-2 transition-opacity", fading && "opacity-60")}>
      {compare && <p className="px-4 pt-3 text-xs text-muted">Period A totals below · Period B: {comparisonLabel(overview.data?.compare)}</p>}
      {fading && <p role="status" className="px-4 pt-3 text-xs text-muted">Updating filtered report…</p>}
      <div className="grid grid-cols-2 gap-0.5 lg:grid-cols-4">
        {tiles.map((t) => {
          const comparisonValue = prev === undefined ? undefined : t.previous == null ? null : t.key === "vps" ? t.previous.toFixed(2) : fmtInt(t.previous);
          const body = <TileBody label={t.label} value={t.value} current={t.current} previous={t.previous} comparisonValue={comparisonValue} />;
          const active = t.metric === metric;
          return t.metric ? (
            <button
              key={t.key}
              type="button"
              aria-pressed={active}
              onClick={() => setMetric(t.metric!)}
              className={cx(
                "flex flex-col gap-1 rounded-[14px] px-[18px] py-4 text-left transition-colors",
                active ? "bg-surface-2/70 shadow-[inset_0_-2px_0_var(--accent)]" : "hover:bg-surface-2/40",
              )}
            >
              {body}
            </button>
          ) : (
            <div key={t.key} className="flex flex-col gap-1 rounded-[14px] px-[18px] py-4">
              {body}
            </div>
          );
        })}
      </div>
      <div className="px-3 pt-3.5 pb-2">
        {series.data ? (
          <AreaChart
            label={metric === "visitors" ? "Visitors" : "Pageviews"}
            interval={series.data.interval === "hour" ? "hour" : "day"}
            timezone={site?.timezone ?? "UTC"}
            points={series.data.points.map((p) => ({ t: p.t, v: p[metric] }))}
            comparison={compare && series.data.compare?.available ? (series.data.compare_points ?? []).map((p) => ({ t: p.t, v: p[metric] })) : null}
            primaryLabel={primaryRange ? `${primaryRange.from} – ${primaryRange.to}` : "Selected period"}
            comparisonLabel={comparisonLabel(series.data.compare)}
          />
        ) : (
          <div className="flex h-60 items-center justify-center">
            <Spinner />
          </div>
        )}
        {compare && series.error && <Alert>{series.error.message}</Alert>}
        {compare && series.data?.compare?.available === false && <p className="mt-2 text-xs text-muted">{series.data.compare.note ?? "Comparison unavailable for these filters."}</p>}
      </div>
    </Card>
  );
}

function TileBody({
  label,
  value,
  current,
  previous,
  comparisonValue,
}: {
  label: ReactNode;
  value: string | null | undefined;
  current?: number | null;
  previous?: number | null;
  comparisonValue?: string | null;
}) {
  let delta: number | null = null;
  if (current != null && previous != null && previous > 0) delta = (current - previous) / previous;
  return (
    <>
      <span className="text-[13px] text-muted">{label}</span>
      <span className={cx("text-[26px] leading-tight font-semibold tracking-[-0.02em] tabular-nums", value === null && "text-muted")}>
        {value === undefined ? <span className="inline-block h-7 w-16 animate-pulse rounded bg-border/60" /> : (value ?? "—")}
      </span>
      {comparisonValue !== undefined && <span className="text-xs text-muted">Period B: {comparisonValue ?? "Not enough data"}</span>}
      {delta !== null && Math.abs(delta) >= 0.005 ? (
        <span className={cx("text-[12.5px] font-semibold tabular-nums", delta > 0 ? "text-good" : "text-danger")}>
          {delta > 0 ? "+" : "−"}
          {fmtPct(Math.abs(delta))}
        </span>
      ) : value === null ? (
        <span className="text-xs text-muted">Not enough data</span>
      ) : null}
    </>
  );
}

// Change is a row's visitors against the comparison period.
function Change({ row }: { row: Row }) {
  const prev = row.previous;
  if (!prev) return <span className="text-xs text-muted" title="New, or too few visitors to compare">new</span>;
  if (prev.visitors === 0) return <span className="text-xs text-muted">—</span>;
  const d = (row.visitors - prev.visitors) / prev.visitors;
  return (
    <span className={cx("text-xs font-medium tabular-nums", d >= 0 ? "text-good" : "text-danger")} title={`${fmtInt(prev.visitors)} before`}>
      {d >= 0 ? "+" : "−"}
      {fmtPct(Math.abs(d))}
    </span>
  );
}
