"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useState } from "react";
import { NotEnoughData } from "@/components/bar-list";
import { StatsToolbar } from "@/components/stats-toolbar";
import { Alert, Card, Select, Spinner, cx } from "@/components/ui";
import { useSite } from "@/lib/queries";
import {
  VITALS,
  fmtInt,
  fmtPct,
  fmtVital,
  rate,
  useGoals,
  useStatsParams,
  useVitals,
  useVitalsBreakdown,
  useVitalsConversion,
  type Rating,
  type VitalKey,
  type VitalsResponse,
  type VitalsRow,
} from "@/lib/stats";

const RATING: Record<Rating, { label: string; bar: string; text: string; soft: string }> = {
  good: { label: "Good", bar: "bg-rating-good", text: "text-good", soft: "bg-good-soft" },
  needs_improvement: { label: "Needs improvement", bar: "bg-rating-ni", text: "text-warning", soft: "bg-warning-soft" },
  poor: { label: "Poor", bar: "bg-rating-poor", text: "text-danger", soft: "bg-danger-soft" },
};

function RatingBadge({ rating }: { rating: Rating }) {
  const r = RATING[rating];
  return (
    <span className={cx("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", r.soft, r.text)}>
      {r.label}
    </span>
  );
}

function Dot({ rating }: { rating: Rating }) {
  return <span aria-hidden className={cx("inline-block size-2 shrink-0 rounded-full", RATING[rating].bar)} />;
}

export default function PerformancePage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Performance />
    </Suspense>
  );
}

function Performance() {
  const { siteId } = useParams<{ siteId: string }>();
  const site = useSite(siteId).data;
  const { query } = useStatsParams();
  const vitals = useVitals(siteId, query);

  if (vitals.isPending || !site) return <Spinner />;
  if (vitals.error) return <Alert>{vitals.error.message}</Alert>;
  const { summary, thresholds } = vitals.data;

  return (
    <>
      <StatsToolbar />
      {!site.vitals_enabled && (
        <div className="mb-4">
          <Alert kind="info">
            Core Web Vitals collection is off for this site. Turn it on in{" "}
            <Link className="underline" href={`/app/sites/${siteId}/settings`}>
              Settings
            </Link>
            . Your tracking script picks it up on the next page load: no change to your site is needed.
          </Alert>
        </div>
      )}
      {summary.suppressed ? (
        <Card className="p-6">
          <NotEnoughData />
        </Card>
      ) : summary.page_loads === 0 ? (
        <Card className="p-6 text-sm leading-relaxed text-muted">
          No performance data for this period. Measurements come from real visitors&rsquo; browsers through the{" "}
          <code className="font-mono text-text">v.js</code> add-on (under 1 KB), which your tracking script loads when this is
          on. It reports five timings per page load and
          nothing else.
        </Card>
      ) : (
        <div className={cx("flex flex-col gap-[18px] transition-opacity", vitals.isPlaceholderData && "opacity-60")}>
          <p className="text-sm text-muted">
            Core Web Vitals from real visitors, 75th percentile of{" "}
            <strong className="font-semibold text-text tabular-nums">{fmtInt(summary.page_loads)} page loads</strong> from{" "}
            {fmtInt(summary.sessions)} sessions: the value three quarters of visits were at or better than.
          </p>
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {VITALS.map((v) => (
              <MetricCard key={v.key} vital={v} data={vitals.data} />
            ))}
          </div>
          <ConversionByRating siteId={siteId} query={query} thresholds={thresholds} />
          <VitalsTable siteId={siteId} query={query} dim="page" title="Pages" thresholds={thresholds} />
          <VitalsTable siteId={siteId} query={query} dim="device" title="Devices" thresholds={thresholds} />
        </div>
      )}
    </>
  );
}

function MetricCard({ vital, data }: { vital: (typeof VITALS)[number]; data: VitalsResponse }) {
  const m = data.summary.metrics[vital.key];
  const [good, poor] = data.thresholds[vital.key];
  if (!m || m.p75 === null || m.samples === 0) {
    return (
      <Card className="flex flex-col gap-2.5 p-[18px]">
        <p className="text-[13px] font-bold">{vital.name}</p>
        <p className="text-[12.5px] text-muted">{vital.label}</p>
        <p className="mt-1 text-sm text-muted">No samples</p>
      </Card>
    );
  }
  const rating = rate(vital.key, m.p75, data.thresholds);
  const parts: [Rating, number][] = [
    ["good", m.good ?? 0],
    ["needs_improvement", m.needs_improvement ?? 0],
    ["poor", m.poor ?? 0],
  ];
  return (
    <Card className="flex flex-col gap-2.5 p-[18px]">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-bold">{vital.name}</p>
        <RatingBadge rating={rating} />
      </div>
      <p className="-mt-1 text-[12.5px] text-muted">{vital.label}</p>
      <p className="text-[30px] leading-tight font-bold tracking-[-0.02em] tabular-nums">{fmtVital(vital.key, m.p75)}</p>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded" role="img" aria-label={parts.map(([r, s]) => `${RATING[r].label} ${fmtPct(s)}`).join(", ")}>
        {parts.map(([r, s]) => (s > 0 ? <span key={r} className={RATING[r].bar} style={{ width: `${s * 100}%` }} /> : null))}
      </div>
      <p className="text-xs text-muted tabular-nums">
        {fmtPct(m.good ?? 0)} good · {fmtPct(m.needs_improvement ?? 0)} needs improvement · {fmtPct(m.poor ?? 0)} poor
      </p>
      <p className="mt-auto border-t border-border/60 pt-2.5 text-[11.5px] leading-snug text-muted">
        {vital.help} Good ≤ {fmtVital(vital.key, good)}, poor &gt; {fmtVital(vital.key, poor)}.
      </p>
    </Card>
  );
}

function ConversionByRating({ siteId, query, thresholds }: { siteId: string; query: string; thresholds: VitalsResponse["thresholds"] }) {
  const [metric, setMetric] = useState<VitalKey>("lcp");
  const [goal, setGoal] = useState("");
  const goals = useGoals(siteId).data ?? [];
  const conv = useVitalsConversion(siteId, query, metric, goal);
  const max = Math.max(0.0001, ...(conv.data?.ratings.map((r) => r.rate ?? 0) ?? [0]));
  const [good, poor] = thresholds[metric];
  const name = VITALS.find((v) => v.key === metric)!.name;

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold">Does performance affect conversion?</h2>
          <p className="mt-1 text-[13.5px] text-muted">
            Sessions grouped by their first page load&rsquo;s {name}. A correlation, not proof of cause.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="sr-only" htmlFor="conv-metric">
            Metric
          </label>
          <Select id="conv-metric" className="h-10 w-28" value={metric} onChange={(e) => setMetric(e.target.value as VitalKey)}>
            {VITALS.map((v) => (
              <option key={v.key} value={v.key}>
                {v.name}
              </option>
            ))}
          </Select>
          <label className="sr-only" htmlFor="conv-goal">
            Conversion
          </label>
          <Select id="conv-goal" className="h-10 w-52 max-w-full" value={goal} onChange={(e) => setGoal(e.target.value)}>
            <option value="">Purchases</option>
            {goals
              .filter((g) => g.kind !== "purchase")
              .map((g) => (
                <option key={g.id} value={g.id}>
                  Goal: {g.name}
                </option>
              ))}
          </Select>
        </div>
      </div>
      {!conv.data ? (
        <Spinner />
      ) : (
        <div className={cx("grid grid-cols-3 gap-3 transition-opacity sm:gap-4", conv.isPlaceholderData && "opacity-60")}>
          {conv.data.ratings.map((r) => (
            <div key={r.rating} className="flex min-w-0 flex-col items-center gap-2 text-center">
              {r.sessions === null ? (
                <div className="flex h-[200px] w-full items-end">
                  <p className="w-full rounded-t-lg bg-surface-2/60 px-2 py-6 text-xs text-muted">Not enough data</p>
                </div>
              ) : (
                <div className="flex h-[200px] w-full flex-col items-center justify-end gap-2">
                  <span className="text-[15px] font-bold tabular-nums">{r.rate === null ? "—" : fmtPct(r.rate)}</span>
                  <span
                    className={cx("w-full rounded-t-lg", RATING[r.rating].bar)}
                    style={{ height: `${Math.max(((r.rate ?? 0) / max) * 100, 2) * 0.8}%` }}
                  />
                </div>
              )}
              <span className="flex flex-wrap items-center justify-center gap-1.5 text-[12.5px] font-medium">
                <Dot rating={r.rating} />
                {RATING[r.rating].label}
              </span>
              <span className="-mt-1 text-[11.5px] text-muted">
                {r.rating === "good" ? `≤ ${fmtVital(metric, good)}` : r.rating === "poor" ? `> ${fmtVital(metric, poor)}` : "between"}
              </span>
              {r.sessions !== null && (
                <span className="text-[11.5px] leading-snug text-muted tabular-nums">
                  {fmtInt(r.conversions ?? 0)} of {fmtInt(r.sessions)} sessions converted
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function VitalsTable({
  siteId,
  query,
  dim,
  title,
  thresholds,
}: {
  siteId: string;
  query: string;
  dim: "page" | "device";
  title: string;
  thresholds: VitalsResponse["thresholds"];
}) {
  const data = useVitalsBreakdown(siteId, dim, query, dim === "page" ? 50 : 10);
  const cell = (r: VitalsRow, k: VitalKey) => {
    const v = r[k];
    if (v === null || v === undefined) return <span className="text-muted">—</span>;
    const rating = rate(k, v, thresholds);
    return (
      <span className="inline-flex items-center justify-end gap-1.5" title={RATING[rating].label}>
        <Dot rating={rating} />
        {fmtVital(k, v)}
        <span className="sr-only">({RATING[rating].label})</span>
      </span>
    );
  };
  const th = "px-3 py-2.5 text-xs font-medium tracking-[0.04em] whitespace-nowrap text-muted uppercase";
  return (
    <Card className="p-4">
      <h2 className="px-1 pb-2 text-[15px] font-semibold">{title}</h2>
      {!data.data && (
        <div className="p-3">
          <Spinner />
        </div>
      )}
      {data.data?.suppressed && <NotEnoughData />}
      {data.data && !data.data.suppressed && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left">
                <tr className="border-b border-border">
                  <th className={th}>{dim === "page" ? "Page" : "Device"}</th>
                  <th className={cx(th, "text-right")}>Page loads</th>
                  {VITALS.map((v) => (
                    <th key={v.key} className={cx(th, "text-right")} title={v.label}>
                      {v.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {data.data.rows.map((r) => (
                  <tr key={r.value} className="h-11 border-b border-border/60 last:border-0">
                    <td className={cx("max-w-xs truncate px-3 font-medium", dim === "page" && "font-mono text-[13px]")}>
                      {r.value || "(none)"}
                    </td>
                    <td className="px-3 text-right">{fmtInt(r.page_loads)}</td>
                    {VITALS.map((v) => (
                      <td key={v.key} className="px-3 text-right whitespace-nowrap">
                        {cell(r, v.key)}
                      </td>
                    ))}
                  </tr>
                ))}
                {data.data.other && (
                  <tr className="h-11 text-muted">
                    <td className="px-3">Other · {data.data.other_groups} smaller groups</td>
                    <td className="px-3 text-right">{fmtInt(data.data.other.page_loads)}</td>
                    <td colSpan={5} className="px-3 text-right text-xs">
                      Percentiles aren&rsquo;t shown for combined groups
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[12.5px] text-muted">
            {(Object.keys(RATING) as Rating[]).map((r) => (
              <span key={r} className="inline-flex items-center gap-1.5">
                <Dot rating={r} />
                {RATING[r].label}
              </span>
            ))}
          </p>
        </>
      )}
    </Card>
  );
}
