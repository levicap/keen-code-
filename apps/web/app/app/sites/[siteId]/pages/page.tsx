"use client";

import { useParams } from "next/navigation";
import { Suspense } from "react";
import { NotEnoughData } from "@/components/bar-list";
import { StatsToolbar } from "@/components/stats-toolbar";
import { Alert, Card, Spinner, cx } from "@/components/ui";
import { fmtInt, fmtMoney, fmtPct, usePages, useRevenueBreakdown, useStatsParams, useRevenueConnected } from "@/lib/stats";
import { useSite } from "@/lib/queries";

export default function PagesPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Pages />
    </Suspense>
  );
}

function Pages() {
  const { siteId } = useParams<{ siteId: string }>();
  const { query, addFilter } = useStatsParams();
  const data = usePages(siteId, query, 100);
  const currency = useSite(siteId).data?.currency ?? "EUR";
  const connected = useRevenueConnected(siteId).connected;
  // Revenue by landing page (first touch), matched to rows by path.
  const rev = useRevenueBreakdown(siteId, "landing_page", query, 100, connected);
  const revBy = new Map((rev.data?.rows ?? []).map((r) => [r.value, r]));

  return (
    <>
      <StatsToolbar />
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
                <th className="px-4 py-2 font-medium">Page</th>
                <th className="px-4 py-2 text-right font-medium">Visitors</th>
                <th className="px-4 py-2 text-right font-medium">Pageviews</th>
                <th className="px-4 py-2 text-right font-medium">Entries</th>
                <th className="px-4 py-2 text-right font-medium">Exits</th>
                <th className="px-4 py-2 text-right font-medium" title="How far down the page visitors scroll, on average">
                  Scroll
                </th>
                <th className="px-4 py-2 text-right font-medium" title="Exits as a share of pageviews">
                  Exit rate
                </th>
                {connected && (
                  <th className="px-4 py-2 text-right font-medium" title="Revenue from customers whose first visit landed here">
                    Revenue
                  </th>
                )}
                {connected && (
                  <th className="px-4 py-2 text-right font-medium" title="New customers per entry">
                    Conversion
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {data.data.rows.map((r) => (
                <tr key={r.value} className="border-b border-border last:border-0 hover:bg-surface-2">
                  <td className="max-w-md truncate px-4 py-2 font-mono text-xs">
                    <button className="text-left hover:underline" onClick={() => addFilter("page", r.value)} title="Filter by this page">
                      {r.value}
                    </button>
                  </td>
                  <td className="px-4 py-2 text-right font-medium">{fmtInt(r.visitors)}</td>
                  <td className="px-4 py-2 text-right">{fmtInt(r.pageviews)}</td>
                  <td className="px-4 py-2 text-right">{fmtInt(r.entries)}</td>
                  <td className="px-4 py-2 text-right">{fmtInt(r.exits)}</td>
                  <td className="px-4 py-2 text-right text-muted">{r.scroll_depth === null ? "—" : `${Math.round(r.scroll_depth)}%`}</td>
                  <td className="px-4 py-2 text-right text-muted">{r.pageviews ? fmtPct(r.exits / r.pageviews) : "—"}</td>
                  {connected && (
                    <td className="px-4 py-2 text-right">{revBy.has(r.value) ? fmtMoney(revBy.get(r.value)!.revenue, currency) : "—"}</td>
                  )}
                  {connected && (
                    <td className="px-4 py-2 text-right text-muted">
                      {revBy.has(r.value) && r.entries ? fmtPct(revBy.get(r.value)!.customers / r.entries) : "—"}
                    </td>
                  )}
                </tr>
              ))}
              {data.data.other && (
                <tr className="text-muted">
                  <td className="px-4 py-2">Other · {data.data.other_groups} smaller pages</td>
                  <td className="px-4 py-2 text-right">{fmtInt(data.data.other.visitors)}</td>
                  <td className="px-4 py-2 text-right">{fmtInt(data.data.other.pageviews)}</td>
                  <td className="px-4 py-2 text-right">{fmtInt(data.data.other.entries)}</td>
                  <td className="px-4 py-2 text-right">{fmtInt(data.data.other.exits)}</td>
                  <td className="px-4 py-2 text-right">
                    {data.data.other.scroll_depth == null ? "" : `${Math.round(data.data.other.scroll_depth)}%`}
                  </td>
                  <td className="px-4 py-2" />
                  {connected && <td className="px-4 py-2" />}
                  {connected && <td className="px-4 py-2" />}
                </tr>
              )}
              {data.data.rows.length === 0 && !data.data.other && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-muted">
                    No data for this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </Card>
      <p className="mt-3 text-xs text-muted">
        {connected
          ? "Revenue and conversion are credited to the page where each customer first landed; small groups show “—”."
          : "Connect a revenue source in Settings to see revenue and conversion per landing page."}
      </p>
    </>
  );
}
