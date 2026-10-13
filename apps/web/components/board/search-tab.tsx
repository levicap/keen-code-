"use client";

import Link from "next/link";
import { useState } from "react";
import { Spinner, cx } from "@/components/ui";
import { fmtInt } from "@/lib/stats";
import { useSearchReport, type SearchRow } from "@/lib/searchconsole";

// The board's Search tab: Google searches that brought people to the site,
// from the site's Google Search Console. Filters and the period come from the
// dashboard; Search Console data is a couple of days behind.

const pct = (n: number) => `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}%`;

function shortPage(url: string) {
  try {
    const u = new URL(url);
    return u.pathname + u.search || "/";
  } catch {
    return url;
  }
}

// SearchTable is the presentational part, shared with the landing demo.
export function SearchTable({
  rows,
  totals,
  dim,
  onDim,
  search,
}: {
  rows: SearchRow[];
  totals: SearchRow | undefined;
  dim: "query" | "page";
  onDim: (d: "query" | "page") => void;
  search: string;
}) {
  const q = search.trim().toLowerCase();
  const shown = q ? rows.filter((r) => r.key.toLowerCase().includes(q)) : rows;
  const max = Math.max(1, ...shown.map((r) => r.clicks));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-lg bg-surface-2 p-0.5 text-xs font-medium" role="group" aria-label="Group by">
          {(["query", "page"] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={dim === d}
              onClick={() => onDim(d)}
              className={cx("rounded-md px-3 py-1", dim === d ? "bg-surface text-text shadow-sm" : "text-muted hover:text-text")}
            >
              {d === "query" ? "Queries" : "Pages"}
            </button>
          ))}
        </div>
        {totals && (
          <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
            <div>
              <dt className="inline">Clicks </dt>
              <dd className="inline font-semibold text-text tabular-nums">{fmtInt(Math.round(totals.clicks))}</dd>
            </div>
            <div>
              <dt className="inline">Impressions </dt>
              <dd className="inline font-semibold text-text tabular-nums">{fmtInt(Math.round(totals.impressions))}</dd>
            </div>
            <div>
              <dt className="inline">CTR </dt>
              <dd className="inline font-semibold text-text tabular-nums">{pct(totals.ctr)}</dd>
            </div>
            <div>
              <dt className="inline">Avg. position </dt>
              <dd className="inline font-semibold text-text tabular-nums">{totals.position.toFixed(1)}</dd>
            </div>
          </dl>
        )}
      </div>
      {shown.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">No search data for this period yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1.5 pr-3 font-medium">{dim === "query" ? "Query" : "Page"}</th>
                <th className="py-1.5 pr-3 text-right font-medium">Clicks</th>
                <th className="py-1.5 pr-3 text-right font-medium">Impressions</th>
                <th className="py-1.5 pr-3 text-right font-medium">CTR</th>
                <th className="py-1.5 text-right font-medium">Position</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.key} className="relative">
                  <td className="relative max-w-80 py-1.5 pr-3">
                    <span
                      aria-hidden
                      className="absolute inset-y-0.5 left-0 rounded-md bg-series-1/12"
                      style={{ width: `${(r.clicks / max) * 100}%` }}
                    />
                    <span className="relative block truncate px-2" title={r.key}>
                      {dim === "page" ? shortPage(r.key) : r.key}
                    </span>
                  </td>
                  <td className="py-1.5 pr-3 text-right font-medium tabular-nums">{fmtInt(Math.round(r.clicks))}</td>
                  <td className="py-1.5 pr-3 text-right text-muted tabular-nums">{fmtInt(Math.round(r.impressions))}</td>
                  <td className="py-1.5 pr-3 text-right text-muted tabular-nums">{pct(r.ctr)}</td>
                  <td className="py-1.5 text-right text-muted tabular-nums">{r.position.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[11px] text-muted">From Google Search Console. Google shows its data with a delay of about two days.</p>
    </div>
  );
}

export function SearchTab({ siteId, query, search, canManage }: { siteId: string; query: string; search: string; canManage: boolean }) {
  const [dim, setDim] = useState<"query" | "page">("query");
  const report = useSearchReport(siteId, query, dim);
  const settings = `/app/sites/${siteId}/settings?tab=integrations`;

  if (report.isPending) return <Spinner />;
  const r = report.data;
  if (!r?.connected) {
    return (
      <div className="flex flex-col items-center gap-2 py-10 text-center">
        <p className="font-semibold">See what people search on Google to find you</p>
        <p className="max-w-md text-sm text-muted">
          Connect Google Search Console to see the queries and pages behind your Google traffic: clicks, impressions, CTR and
          position. Read-only.
        </p>
        {canManage ? (
          <Link
            href={settings}
            className="mt-2 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-on-accent shadow-sm hover:bg-accent-strong"
          >
            Connect Search Console
          </Link>
        ) : (
          <p className="text-xs text-muted">Ask an admin of this site to connect it.</p>
        )}
      </div>
    );
  }
  if (r.error || !r.rows) {
    return (
      <p className="py-8 text-center text-sm text-muted">
        {r.error === "reconnect" ? (
          <>
            Google no longer accepts this connection.{" "}
            <Link href={settings} className="text-accent underline">
              Reconnect in Settings
            </Link>
            .
          </>
        ) : !r.rows && !r.error ? (
          <>
            Choose your Search Console property in{" "}
            <Link href={settings} className="text-accent underline">
              Settings
            </Link>
            .
          </>
        ) : (
          "Google Search Console didn't answer. Try again in a moment."
        )}
      </p>
    );
  }
  return (
    <div className={cx("transition-opacity", report.isPlaceholderData && "opacity-60")}>
      <SearchTable rows={r.rows} totals={r.totals} dim={dim} onDim={setDim} search={search} />
    </div>
  );
}
