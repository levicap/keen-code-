"use client";

import { useParams, usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { FilterControls } from "@/components/filter-bar";
import { PERIODS, useStatsParams } from "@/lib/stats";

// Section titles, keyed by the last path segment of a site page.
const TITLES: Record<string, string> = {
  traffic: "Traffic",
  pages: "Pages",
  revenue: "Revenue",
  funnels: "Funnels",
  performance: "Performance",
  heatmaps: "Heatmaps",
};

// StatsToolbar is the header row of a stats page: the section title, then the
// date range and active dimension filters. Everything below re-renders for
// this slice.
export function StatsToolbar({ title, siteId, compare = false, timezone }: { title?: string; siteId?: string; compare?: boolean; timezone?: string }) {
  const { period, setPeriod, primaryRange } = useStatsParams();
  const params = useParams<{ siteId?: string; token?: string }>();
  const section = usePathname().split("/").pop() ?? "";
  const id = siteId ?? params.siteId ?? params.token ?? "";
  const shared = !params.siteId && !!params.token; // a public dashboard
  return (
    <ToolbarView
      title={title ?? TITLES[section]}
      period={period}
      periodLabel={primaryRange ? `A: ${primaryRange.from} – ${primaryRange.to}` : undefined}
      periods={PERIODS}
      onPeriod={setPeriod}
      filters={[]}
      onRemove={() => {}}
      controls={<FilterControls siteId={id} shared={shared} compare={compare} timezone={timezone} />}
    />
  );
}

// ToolbarView draws the toolbar from plain values, so the landing page demo
// shows exactly the same controls.
export function ToolbarView<P extends string>({
  title,
  period,
  periodLabel,
  periods,
  onPeriod,
  filters,
  onRemove,
  controls,
}: {
  title?: string;
  period: P;
  periodLabel?: string;
  periods: readonly { value: P; label: string }[];
  onPeriod: (p: P) => void;
  filters: { dim: string; label: string; value: string }[];
  onRemove: (dim: string) => void;
  controls?: ReactNode; // the live dashboard's filter, segment and comparison controls
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
      {title ? <h1 className="text-2xl font-bold tracking-[-0.02em]">{title}</h1> : <span />}
      <div className="flex flex-wrap items-center gap-2">
        {filters.map((f) => (
          <span key={f.dim} className="inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-accent/25 bg-accent-soft pr-1 pl-3 text-[13px]">
            <span className="text-muted">{f.label}</span>
            <span className="max-w-48 truncate font-semibold">{f.value}</span>
            <button
              onClick={() => onRemove(f.dim)}
              className="rounded px-1 text-muted hover:bg-surface hover:text-text"
              aria-label={`Remove ${f.label} filter`}
            >
              ✕
            </button>
          </span>
        ))}
        {controls}
        <label className="relative inline-flex h-[38px] items-center rounded-[11px] border border-border bg-surface pl-3 text-sm font-semibold">
          <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-4 text-muted">
            <path d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" strokeLinecap="round" />
          </svg>
          <span className="sr-only">Date range</span>
          <select
            value={period}
            onChange={(e) => onPeriod(e.target.value as P)}
            className="h-full appearance-none bg-transparent pr-7 pl-2 font-medium outline-none"
          >
            {periodLabel && !periods.some((p) => p.value === period) && <option value={period}>{periodLabel}</option>}
            {periods.map((p) => (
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
