"use client";

import { useParams, useRouter, useSearchParams, usePathname } from "next/navigation";
import { Suspense } from "react";
import { NotEnoughData } from "@/components/bar-list";
import { DimIcon, ICON_DIMS, type IconDim } from "@/components/dim-icon";
import { StatsToolbar } from "@/components/stats-toolbar";
import { Alert, Card, Spinner, cx } from "@/components/ui";
import { countryName, DIMENSIONS, fmtInt, useBreakdown, useStatsParams, type Dimension } from "@/lib/stats";
import { Flag } from "@/components/flag";

const TRAFFIC_DIMS: Dimension[] = ["source", "medium", "campaign", "referrer", "landing_page", "country", "region", "device", "browser", "os"];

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
  const dim = (TRAFFIC_DIMS.includes(params.get("dim") as Dimension) ? params.get("dim") : "source") as Dimension;
  const { query, addFilter } = useStatsParams();
  const data = useBreakdown(siteId, dim, query, 100);

  const setDim = (d: Dimension) => {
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
      <StatsToolbar />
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
            {DIMENSIONS[d]}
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
                <th className="px-4 py-2 font-medium">{DIMENSIONS[dim]}</th>
                <th className="px-4 py-2 text-right font-medium">Visitors</th>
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
                  <td className="px-4 py-2 text-right">{fmtInt(data.data.other.sessions)}</td>
                  <td className="px-4 py-2 text-right">{fmtInt(data.data.other.pageviews)}</td>
                </tr>
              )}
              {data.data.rows.length === 0 && !data.data.other && (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-muted">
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
      </p>
    </>
  );
}
