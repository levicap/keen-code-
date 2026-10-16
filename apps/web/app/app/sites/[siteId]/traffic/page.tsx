"use client";

import { useParams, useRouter, useSearchParams, usePathname } from "next/navigation";
import { Suspense } from "react";
import { NotEnoughData } from "@/components/bar-list";
import { DimIcon, ICON_DIMS, type IconDim } from "@/components/dim-icon";
import { StatsToolbar } from "@/components/stats-toolbar";
import { Alert, Card, Spinner, cx } from "@/components/ui";
import { HourlyHeatmap } from "@/components/hourly-heatmap";
import { countryName, FILTER_DIMENSIONS, fmtInt, fmtPct, useBreakdown, useStatsParams, WEEKDAYS, type FilterDim, type Row } from "@/lib/stats";
import { Flag } from "@/components/flag";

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
      <>
        <span aria-hidden className="mr-1.5">
          <Flag code={v} />
        </span>
        {countryName(v)}
      </>
    ) : dim === "weekday" ? (
      WEEKDAYS[Number(v) - 1] ?? v
    ) : dim === "hour_of_day" ? (
      `${v.padStart(2, "0")}:00–${v.padStart(2, "0")}:59`
    ) : ICON_DIMS.has(dim) ? (
      <span className="inline-flex items-center gap-2">
        <DimIcon dim={dim as IconDim} value={v} />
        {v || "(none)"}
      </span>
    ) : (
      v || "(none)"
    );

  return (
    <>
      <StatsToolbar compare />
      <div role="tablist" aria-label="Group traffic by" className="mb-4 flex flex-wrap gap-1.5">
        {TRAFFIC_DIMS.map((d) => (
          <button
            key={d}
            role="tab"
            aria-selected={d === dim}
            onClick={() => setDim(d)}
            className={cx(
              "rounded-full border px-3 py-1 text-sm",
              d === dim ? "border-accent bg-accent-soft font-medium" : "border-border text-muted hover:text-text",
            )}
          >
            {FILTER_DIMENSIONS[d]}
          </button>
        ))}
      </div>
      <Card className={cx("overflow-x-auto transition-opacity", data.isPlaceholderData && "opacity-60")}>
        {data.error && <Alert>{data.error.message}</Alert>}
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
                <th className="px-4 py-2 font-medium">{FILTER_DIMENSIONS[dim]}</th>
                <th className="px-4 py-2 text-right font-medium">Visitors</th>
                {comparing && <th className="px-4 py-2 text-right font-medium">Change</th>}
                <th className="px-4 py-2 text-right font-medium">Sessions</th>
                <th className="px-4 py-2 text-right font-medium">Pageviews</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {data.data.rows.map((r) => (
                <tr key={r.value} className="border-b border-border last:border-0 hover:bg-surface-2">
                  <td className="max-w-md truncate px-4 py-2">
                    <button className="text-left hover:underline" onClick={() => addFilter(dim, r.value)} title="Filter by this value">
                      {label(r.value)}
                    </button>
                  </td>
                  <td className="px-4 py-2 text-right font-medium">{fmtInt(r.visitors)}</td>
                  {comparing && (
                    <td className="px-4 py-2 text-right">
                      <Change row={r} />
                    </td>
                  )}
                  <td className="px-4 py-2 text-right">{fmtInt(r.sessions)}</td>
                  <td className="px-4 py-2 text-right">{fmtInt(r.pageviews)}</td>
                </tr>
              ))}
              {data.data.other && (
                <tr className="text-muted">
                  <td className="px-4 py-2">
                    Other · {data.data.other_groups} smaller {data.data.other_groups === 1 ? "group" : "groups"}
                  </td>
                  <td className="px-4 py-2 text-right">{fmtInt(data.data.other.visitors)}</td>
                  {comparing && <td />}
                  <td className="px-4 py-2 text-right">{fmtInt(data.data.other.sessions)}</td>
                  <td className="px-4 py-2 text-right">{fmtInt(data.data.other.pageviews)}</td>
                </tr>
              )}
              {data.data.rows.length === 0 && !data.data.other && (
                <tr>
                  <td colSpan={comparing ? 5 : 4} className="px-4 py-6 text-center text-muted">
                    No data for this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </Card>
      <p className="mt-3 text-xs text-muted">
        Groups with fewer visitors than this site&rsquo;s minimum group size are combined into “Other”.
        {compare && data.data?.compare?.available === false && ` ${data.data.compare.note}`}
      </p>
      <HourlyHeatmap siteId={siteId} />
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
