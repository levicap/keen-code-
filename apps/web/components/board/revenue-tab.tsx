"use client";

import Link from "next/link";
import { DimIcon } from "@/components/dim-icon";
import { Spinner, cx } from "@/components/ui";
import { NotEnoughData } from "@/components/bar-list";
import { fmtInt, fmtMoney, fmtPct, useRevenueBreakdown, useRevenueConnected, useStatsParams, type RevenueRow } from "@/lib/stats";

// wholeMoney formats minor units as whole currency amounts ("€3,842"), so
// the revenue column reads consistently.
function wholeMoney(minor: number, currency: string) {
  try {
    const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
    // "en", like fmtMoney, so every amount in the app reads the same way.
    return new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 0 }).format(minor / 10 ** digits);
  } catch {
    return fmtMoney(minor, currency);
  }
}

// RevenueTab: which traffic sources bring money. Clicking a source filters
// the whole dashboard by it.
export function RevenueTab({ siteId, query, search, currency }: { siteId: string; query: string; search: string; currency: string }) {
  const { connected, isPending } = useRevenueConnected(siteId);
  if (isPending) return <Spinner />;
  if (!connected)
    return (
      <p className="px-6 py-14 text-center text-sm text-muted">
        <Link href={`/app/sites/${siteId}/settings?tab=integrations`} className="font-semibold text-accent hover:underline">
          Connect
        </Link>{" "}
        a revenue source to see which traffic brings paying customers.
      </p>
    );
  return <RevenueTable siteId={siteId} query={query} search={search} currency={currency} />;
}

// RevenueTable lists revenue by traffic source. The public dashboard uses it
// directly (it already knows revenue is shared).
export function RevenueTable({ siteId, query, search, currency }: { siteId: string; query: string; search: string; currency: string }) {
  const data = useRevenueBreakdown(siteId, "source", query, 25);
  const { addFilter } = useStatsParams();
  if (!data.data) return <Spinner />;
  if (data.data.suppressed) return <NotEnoughData />;
  return (
    <RevenueRows
      rows={data.data.rows}
      currency={currency}
      search={search}
      onSelect={(v) => addFilter("source", v)}
      fading={data.isPlaceholderData}
    />
  );
}

// RevenueRows draws the revenue-by-source table from rows (the landing page
// demo passes sample rows).
export function RevenueRows({
  rows: all,
  currency,
  search,
  onSelect,
  fading,
}: {
  rows: RevenueRow[];
  currency: string;
  search: string;
  onSelect: (source: string) => void;
  fading?: boolean;
}) {
  const s = search.trim().toLowerCase();
  const rows = all.filter((r) => !s || (r.value || "Direct").toLowerCase().includes(s));
  const max = Math.max(1, ...rows.map((r) => r.revenue));
  if (rows.length === 0) return <p className="px-6 py-14 text-center text-sm text-muted">No revenue in this period.</p>;

  const rpv = (r: RevenueRow) => (r.visitors ? fmtMoney(Math.round(r.revenue / r.visitors), currency) : "–");
  const conv = (r: RevenueRow) => (r.visitors ? fmtPct(r.customers / r.visitors) : "–");

  return (
    <div className={cx("overflow-x-auto transition-opacity", fading && "opacity-60")}>
      <table className="w-full text-sm sm:min-w-[640px]">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="px-3 py-2 font-semibold">Source</th>
            <th className="px-3 py-2 text-right font-semibold">Visitors</th>
            <th className="px-3 py-2 text-right font-semibold">Revenue</th>
            <th className="px-3 py-2 text-right font-semibold max-sm:hidden">Customers</th>
            <th className="px-3 py-2 text-right font-semibold max-sm:hidden">Conversion</th>
            <th className="px-3 py-2 text-right font-semibold max-sm:hidden">Revenue/visitor</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const name = r.value || "Direct";
            return (
              <tr
                key={name}
                tabIndex={0}
                title="Filter the dashboard by this source"
                onClick={() => onSelect(r.value || "Direct")}
                onKeyDown={(e) => e.key === "Enter" && onSelect(r.value || "Direct")}
                className="cursor-pointer border-t border-border/60 hover:bg-surface-2/60 focus-visible:bg-surface-2/60 focus-visible:outline-none"
              >
                <td className="relative px-3 py-2.5">
                  <span aria-hidden className="absolute inset-y-1.5 left-0 rounded-md bg-series-3-soft" style={{ width: `${(r.revenue / max) * 70}%` }} />
                  <span className="relative flex items-center gap-2 pl-1 font-medium">
                    <DimIcon dim="source" value={name} />
                    {name}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">{r.visitors ? fmtInt(r.visitors) : "–"}</td>
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{wholeMoney(r.revenue, currency)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums max-sm:hidden">{fmtInt(r.customers)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums max-sm:hidden">{conv(r)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums max-sm:hidden">{rpv(r)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
