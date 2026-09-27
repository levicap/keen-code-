"use client";

import { usePathname } from "next/navigation";
import { DIMENSIONS, PERIODS, countryName, useStatsParams, type Dimension, type Period } from "@/lib/stats";

// Section titles, keyed by the last path segment of a site page.
const TITLES: Record<string, string> = {
  traffic: "Traffic",
  pages: "Pages",
  revenue: "Revenue",
  funnels: "Funnels",
  performance: "Performance",
};

// StatsToolbar is the header row of a stats page: the section title, then the
// date range and active dimension filters. Everything below re-renders for
// this slice.
export function StatsToolbar({ title }: { title?: string }) {
  const { period, filters, setPeriod, removeFilter } = useStatsParams();
  const section = usePathname().split("/").pop() ?? "";
  const heading = title ?? TITLES[section];
  return (
    <div className="mb-6 flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
      {heading ? <h1 className="text-2xl font-bold tracking-tight">{heading}</h1> : <span />}
      <div className="flex flex-wrap items-center gap-2">
        {(Object.entries(filters) as [Dimension, string][]).map(([dim, value]) => (
          <span
            key={dim}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-accent/50 bg-accent-soft pr-1 pl-2.5 text-xs"
          >
            <span className="text-muted">{DIMENSIONS[dim]}</span>
            <span className="max-w-48 truncate font-semibold">{dim === "country" ? countryName(value) : value || "(none)"}</span>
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
            <path d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" strokeLinecap="round" />
          </svg>
          <span className="sr-only">Date range</span>
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as Period)}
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
      </div>
    </div>
  );
}
