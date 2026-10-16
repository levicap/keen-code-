"use client";

import { useParams } from "next/navigation";
import { Suspense, useState } from "react";
import { NotEnoughData } from "@/components/bar-list";
import { StatsToolbar } from "@/components/stats-toolbar";
import { Alert, Card, Segmented, Spinner, cx } from "@/components/ui";
import { fmtInt, fmtMoney, fmtPct, type PageRow, usePages, useRevenueBreakdown, useStatsParams, useRevenueConnected } from "@/lib/stats";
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
  const [tab, setTab] = useState<"all" | "entry" | "exit">("all");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<string | null>(null);

  // Entry and exit views are the same rows, ranked by entries or exits.
  const q = search.trim().toLowerCase();
  let rows: PageRow[] = data.data?.rows ?? [];
  if (tab === "entry") rows = rows.filter((r) => r.entries > 0).sort((a, b) => b.entries - a.entries);
  if (tab === "exit") rows = rows.filter((r) => r.exits > 0).sort((a, b) => b.exits - a.exits);
  if (q) rows = rows.filter((r) => r.value.toLowerCase().includes(q));
  const top = Math.max(1, ...rows.map((r) => r.visitors));
  const selected = rows.find((r) => r.value === picked) ?? rows[0] ?? null;
  const cols = connected ? 9 : 7;
  const th = "px-3 py-2.5 text-right text-xs font-medium tracking-[0.04em] whitespace-nowrap text-muted uppercase";
  const td = "h-11 px-3 text-right whitespace-nowrap";
  const revenueOf = (r: PageRow) => (revBy.has(r.value) ? fmtMoney(revBy.get(r.value)!.revenue, currency) : "—");
  const conversionOf = (r: PageRow) => (revBy.has(r.value) && r.entries ? fmtPct(revBy.get(r.value)!.customers / r.entries) : "—");
  const exitRate = (r: PageRow) => (r.pageviews ? fmtPct(r.exits / r.pageviews) : "—");
  const scroll = (r: PageRow) => (r.scroll_depth === null ? "—" : `${Math.round(r.scroll_depth)}%`);

  return (
    <div className="flex flex-col gap-[18px] pb-16">
      <StatsToolbar />
      <div className="flex flex-wrap items-start gap-5">
        <Card className="flex min-w-0 flex-[999_1_640px] flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <Segmented
              label="Page list"
              value={tab}
              onChange={setTab}
              options={[
                { value: "all", label: "All pages" },
                { value: "entry", label: "Entry pages" },
                { value: "exit", label: "Exit pages" },
              ]}
            />
            <div className="flex-1" />
            <label className="flex h-9 w-full items-center gap-2 rounded-[10px] border border-border bg-surface px-3 focus-within:border-accent focus-within:ring-2 focus-within:ring-(--ring) sm:w-56">
              <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-3.5 shrink-0 text-muted">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" />
              </svg>
              <span className="sr-only">Search pages</span>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search pages"
                className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-muted/70"
              />
            </label>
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
                    <th className={cx(th, "text-left")}>Page</th>
                    <th className={th}>Visitors</th>
                    <th className={th}>Pageviews</th>
                    <th className={th}>Entries</th>
                    <th className={th}>Exits</th>
                    <th className={th} title="Exits as a share of pageviews">
                      Exit rate
                    </th>
                    <th className={th} title="How far down the page visitors scroll, on average">
                      Scroll
                    </th>
                    {connected && (
                      <th className={th} title="Revenue from customers whose first visit landed here">
                        First-touch rev.
                      </th>
                    )}
                    {connected && (
                      <th className={th} title="New customers per entry">
                        Conversion
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {rows.map((r) => {
                    const active = selected?.value === r.value;
                    return (
                      <tr
                        key={r.value}
                        className={cx("border-b border-border/60 last:border-0", active ? "bg-accent-soft" : "hover:bg-surface-2/50")}
                      >
                        <td className="h-11 max-w-md px-3">
                          <button
                            type="button"
                            aria-pressed={active}
                            onClick={() => setPicked(r.value)}
                            title="Show details for this page"
                            className="relative flex h-11 w-full min-w-[220px] items-center text-left font-medium"
                          >
                            <span
                              aria-hidden
                              className="absolute inset-y-[7px] -left-2 rounded-[7px] bg-series-1-soft"
                              style={{ width: `calc(${(r.visitors / top) * 100}% + 0.5rem)` }}
                            />
                            <span className="relative truncate">{r.value}</span>
                          </button>
                        </td>
                        <td className={cx(td, "font-semibold")}>{fmtInt(r.visitors)}</td>
                        <td className={td}>{fmtInt(r.pageviews)}</td>
                        <td className={td}>{fmtInt(r.entries)}</td>
                        <td className={td}>{fmtInt(r.exits)}</td>
                        <td className={td}>{exitRate(r)}</td>
                        <td className={td}>
                          {r.scroll_depth === null ? (
                            <span className="text-muted">—</span>
                          ) : (
                            <span className="inline-flex items-center gap-2">
                              <span aria-hidden className="relative h-1.5 w-11 overflow-hidden rounded-full bg-surface-2">
                                <span
                                  className="absolute inset-y-0 left-0 rounded-full bg-accent"
                                  style={{ width: `${Math.min(100, Math.max(0, r.scroll_depth))}%` }}
                                />
                              </span>
                              {scroll(r)}
                            </span>
                          )}
                        </td>
                        {connected && <td className={td}>{revenueOf(r)}</td>}
                        {connected && <td className={cx(td, "text-muted")}>{conversionOf(r)}</td>}
                      </tr>
                    );
                  })}
                  {data.data.other && !q && (
                    <tr className="text-muted">
                      <td className="h-11 px-3">Other · {data.data.other_groups} smaller pages</td>
                      <td className={td}>{fmtInt(data.data.other.visitors)}</td>
                      <td className={td}>{fmtInt(data.data.other.pageviews)}</td>
                      <td className={td}>{fmtInt(data.data.other.entries)}</td>
                      <td className={td}>{fmtInt(data.data.other.exits)}</td>
                      <td />
                      <td className={td}>
                        {data.data.other.scroll_depth == null ? "" : `${Math.round(data.data.other.scroll_depth)}%`}
                      </td>
                      {connected && <td />}
                      {connected && <td />}
                    </tr>
                  )}
                  {rows.length === 0 && (q || !data.data.other) && (
                    <tr>
                      <td colSpan={cols} className="px-3 py-6 text-center text-muted">
                        {q ? "No pages match your search." : "No data for this period."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
          <p className="text-[13px] text-muted">
            {connected
              ? "Revenue and conversion are credited to the page where each customer first landed; small groups show “—”."
              : "Connect a revenue source in Settings to see revenue and conversion per landing page."}
          </p>
        </Card>

        {selected && (
          <Card className="flex min-w-0 flex-[1_1_320px] flex-col gap-1.5 p-5">
            <p className="text-xs tracking-[0.04em] text-muted uppercase">Selected page</p>
            <h2 className="mt-0.5 mb-1.5 text-lg font-bold break-all">{selected.value}</h2>
            <dl className="text-sm tabular-nums">
              {(
                [
                  ["Visitors", fmtInt(selected.visitors)],
                  ["Pageviews", fmtInt(selected.pageviews)],
                  ["Entries", fmtInt(selected.entries)],
                  ["Exit rate", exitRate(selected)],
                  ["Avg. scroll depth", scroll(selected)],
                  ...(connected
                    ? [
                        ["New customers per entry", conversionOf(selected)],
                        ["First-touch revenue", revenueOf(selected)],
                      ]
                    : []),
                ] as [string, string][]
              ).map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-4 border-b border-border/60 py-2 last:border-0">
                  <dt className="text-muted">{k}</dt>
                  <dd className="font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
            <button
              type="button"
              onClick={() => addFilter("page", selected.value)}
              className="mt-3 inline-flex h-10 items-center justify-center gap-2 rounded-[11px] bg-text px-4 text-sm font-semibold text-bg hover:opacity-90"
            >
              <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-3.5">
                <path d="M3 4h18l-7 8v6l-4 2v-8z" />
              </svg>
              Filter dashboard by this page
            </button>
          </Card>
        )}
      </div>
    </div>
  );
}
