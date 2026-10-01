"use client";

import type { ReactNode } from "react";
import { BarList } from "@/components/bar-list";
import { Flag } from "@/components/flag";
import { Spinner, cx } from "@/components/ui";
import { countryName, useBreakdown, usePages, type Breakdown, type Row } from "@/lib/stats";

// Traffic tabs (Sources, Pages, Countries, Devices). TrafficList draws one
// from data; TrafficTab loads it for a site or a public dashboard.

export type TrafficKind = "source" | "page" | "country" | "device";

const LABELS: Record<TrafficKind, ((v: string) => ReactNode) | undefined> = {
  source: undefined,
  page: undefined,
  country: (v) => (
    <span className="inline-flex items-center gap-2">
      <Flag code={v} />
      {countryName(v)}
    </span>
  ),
  device: (v) => v.charAt(0).toUpperCase() + v.slice(1),
};

export function TrafficList({
  kind,
  data,
  search,
  onSelect,
  fading,
}: {
  kind: TrafficKind;
  data: Breakdown<Row>;
  search: string;
  onSelect: (value: string) => void;
  fading?: boolean;
}) {
  const s = search.trim().toLowerCase();
  const text = (v: string) => (kind === "country" ? countryName(v) : v).toLowerCase();
  const shown = s ? { ...data, rows: data.rows.filter((r) => text(r.value).includes(s)), other: undefined } : data;
  const label = LABELS[kind];
  return (
    <div className={cx("transition-opacity", fading && "opacity-60")}>
      <BarList
        data={shown}
        icon={kind === "source" ? "source" : kind === "device" ? "device" : undefined}
        renderLabel={label ? (r) => label(r.value) : undefined}
        onSelect={(r) => r.value && onSelect(r.value)}
        emptyText={s ? "Nothing matches." : undefined}
      />
    </div>
  );
}

export function TrafficTab({
  siteId,
  query,
  kind,
  search,
  onSelect,
}: {
  siteId: string;
  query: string;
  kind: TrafficKind;
  search: string;
  onSelect: (value: string) => void;
}) {
  // Both hooks are always called (rules of hooks); only one is enabled.
  const breakdown = useBreakdown(siteId, kind === "page" ? "source" : kind, query, 10, kind !== "page");
  const pages = usePages(siteId, query, 10, kind === "page");
  const q = kind === "page" ? pages : breakdown;
  if (!q.data) return <Spinner />;
  return <TrafficList kind={kind} data={q.data as Breakdown<Row>} search={search} onSelect={onSelect} fading={q.isPlaceholderData} />;
}
