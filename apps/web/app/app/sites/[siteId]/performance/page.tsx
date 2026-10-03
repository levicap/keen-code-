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

const RATING: Record<Rating, { label: string; icon: string; bar: string; text: string }> = {
  good: { label: "Good", icon: "✓", bar: "bg-rating-good", text: "text-good" },
  needs_improvement: { label: "Needs improvement", icon: "!", bar: "bg-rating-ni", text: "text-warning" },
  poor: { label: "Poor", icon: "✕", bar: "bg-rating-poor", text: "text-danger" },
};

function RatingBadge({ rating }: { rating: Rating }) {
  const r = RATING[rating];
  return (
    <span className={cx("inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap", r.text)}>
      <span aria-hidden className={cx("inline-flex size-4 items-center justify-center rounded-full text-[10px] text-white", r.bar)}>
        {r.icon}
      </span>
      {r.label}
    </span>
  );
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
        <Card className="p-6 text-sm text-muted">
          No performance data for this period. Measurements come from real visitors&rsquo; browsers through the{" "}
          <code className="font-mono text-text">v.js</code> add-on (under 1 KB), which your tracking script loads when this is
          on. It reports five timings per page load and
          nothing else.
        </Card>
      ) : (
        <div className={cx("flex flex-col gap-6 transition-opacity", vitals.isPlaceholderData && "opacity-60")}>
          <p className="text-sm text-muted">
            75th percentile of {fmtInt(summary.page_loads)} page loads from {fmtInt(summary.sessions)} sessions: the value
            three quarters of visits were at or better than.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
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
      <Card className="p-4">
        <p className="text-sm font-medium">{vital.name}</p>
        <p className="mt-2 text-sm text-muted">No samples</p>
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
    <Card className="flex flex-col gap-2 p-4">
      <p className="text-sm font-medium" title={vital.label}>
        {vital.name}
      </p>
      <p className="text-2xl font-semibold tracking-tight">{fmtVital(vital.key, m.p75)}</p>
      <RatingBadge rating={rating} />
      <p className="text-xs text-muted">{vital.help}</p>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={parts.map(([r, s]) => `${RATING[r].label} ${fmtPct(s)}`).join(", ")}>
        {parts.map(([r, s]) => (s > 0 ? <span key={r} className={RATING[r].bar} style={{ width: `${s * 100}%` }} /> : null))}
      </div>
      <p className="text-[11px] text-muted tabular-nums">
        {fmtPct(m.good ?? 0)} good · {fmtPct(m.poor ?? 0)} poor · good ≤ {fmtVital(vital.key, good)}, poor &gt; {fmtVital(vital.key, poor)}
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
    <Card className="p-4">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium">Does performance affect conversion?</h2>
          <p className="mt-0.5 text-xs text-muted">
            Sessions grouped by their first page load&rsquo;s {name}. A correlation, not proof of cause.
          </p>
        </div>
        <div className="flex gap-2">
          <label className="sr-only" htmlFor="conv-metric">
            Metric
          </label>
          <Select id="conv-metric" className="h-8 w-24" value={metric} onChange={(e) => setMetric(e.target.value as VitalKey)}>
            {VITALS.map((v) => (
              <option key={v.key} value={v.key}>
                {v.name}
              </option>
            ))}
          </Select>
          <label className="sr-only" htmlFor="conv-goal">
            Conversion
          </label>
          <Select id="conv-goal" className="h-8 w-52" value={goal} onChange={(e) => setGoal(e.target.value)}>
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
        <div className={cx("grid gap-4 sm:grid-cols-3 transition-opacity", conv.isPlaceholderData && "opacity-60")}>
          {conv.data.ratings.map((r) => (
            <div key={r.rating} className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <RatingBadge rating={r.rating} />
                <span className="text-[11px] text-muted">
                  {r.rating === "good" ? `≤ ${fmtVital(metric, good)}` : r.rating === "poor" ? `> ${fmtVital(metric, poor)}` : "between"}
                </span>
              </div>
              {r.sessions === null ? (
                <p className="py-3 text-sm text-muted">Not enough data</p>
              ) : (
                <>
                  <p className="text-2xl font-semibold tabular-nums">{r.rate === null ? "—" : fmtPct(r.rate)}</p>
                  <div className="h-2 rounded bg-surface-2">
                    <div className="h-2 rounded bg-series-1" style={{ width: `${((r.rate ?? 0) / max) * 100}%` }} />
                  </div>
                  <p className="text-xs text-muted tabular-nums">
                    {fmtInt(r.conversions ?? 0)} of {fmtInt(r.sessions)} sessions converted
                  </p>
                </>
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
        <span aria-hidden className={cx("size-2 rounded-full", RATING[rating].bar)} />
        {fmtVital(k, v)}
        <span className="sr-only">({RATING[rating].label})</span>
      </span>
    );
  };
  return (
    <Card className="overflow-x-auto">
      <h2 className="border-b border-border px-4 py-3 text-sm font-medium">{title}</h2>
      {!data.data && (
        <div className="p-4">
          <Spinner />
        </div>
      )}
      {data.data?.suppressed && <NotEnoughData />}
      {data.data && !data.data.suppressed && (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted">
            <tr className="border-b border-border">
              <th className="px-4 py-2 font-medium">{dim === "page" ? "Page" : "Device"}</th>
              <th className="px-4 py-2 text-right font-medium">Page loads</th>
              {VITALS.map((v) => (
                <th key={v.key} className="px-4 py-2 text-right font-medium" title={v.label}>
                  {v.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {data.data.rows.map((r) => (
              <tr key={r.value} className="border-b border-border last:border-0">
                <td className={cx("max-w-xs truncate px-4 py-2", dim === "page" && "font-mono text-xs")}>{r.value || "(none)"}</td>
                <td className="px-4 py-2 text-right">{fmtInt(r.page_loads)}</td>
                {VITALS.map((v) => (
                  <td key={v.key} className="px-4 py-2 text-right">
                    {cell(r, v.key)}
                  </td>
                ))}
              </tr>
            ))}
            {data.data.other && (
              <tr className="text-muted">
                <td className="px-4 py-2">Other · {data.data.other_groups} smaller groups</td>
                <td className="px-4 py-2 text-right">{fmtInt(data.data.other.page_loads)}</td>
                <td colSpan={5} className="px-4 py-2 text-right text-xs">
                  Percentiles aren&rsquo;t shown for combined groups
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </Card>
  );
}
