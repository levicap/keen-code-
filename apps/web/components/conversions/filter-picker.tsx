"use client";

import { useState } from "react";
import { Select } from "@/components/ui";
import { DIMENSIONS, useBreakdown, useStatsParams, type Dimension } from "@/lib/stats";

// Visit-level dimensions that make sense for funnels and journeys. "Page"
// isn't offered: it would cut steps out of each visit instead of selecting
// visits.
const PICKABLE: Dimension[] = ["source", "medium", "campaign", "country", "device", "browser", "os"];
const MAX_FILTERS = 3;

// FilterPicker adds a dimension filter (e.g. Device = mobile) to the URL, so
// the toolbar shows it and every chart re-queries. Values come from the
// site's own breakdown, which is already privacy-thresholded.
export function FilterPicker({ siteId }: { siteId: string }) {
  const { filters, addFilter, query } = useStatsParams();
  const [dim, setDim] = useState<Dimension | "">("");
  const values = useBreakdown(siteId, (dim || "source") as Dimension, query, 20);
  const used = Object.keys(filters).length;
  if (used >= MAX_FILTERS) return <span className="text-xs text-muted">Up to {MAX_FILTERS} filters</span>;

  return (
    <div className="flex items-center gap-2">
      <Select
        aria-label="Filter by"
        value={dim}
        onChange={(e) => setDim(e.target.value as Dimension | "")}
        className="h-9 w-auto py-0 text-sm"
      >
        <option value="">+ Add filter</option>
        {PICKABLE.filter((d) => !(d in filters)).map((d) => (
          <option key={d} value={d}>
            {DIMENSIONS[d]}
          </option>
        ))}
      </Select>
      {dim && (
        <Select
          aria-label={`${DIMENSIONS[dim]} value`}
          value=""
          onChange={(e) => {
            if (e.target.value) {
              addFilter(dim, e.target.value);
              setDim("");
            }
          }}
          className="h-9 w-auto max-w-48 py-0 text-sm"
        >
          <option value="">{values.isPending ? "Loading…" : `Choose ${DIMENSIONS[dim].toLowerCase()}`}</option>
          {(values.data?.rows ?? [])
            .filter((r) => r.value)
            .map((r) => (
              <option key={r.value} value={r.value}>
                {r.value}
              </option>
            ))}
        </Select>
      )}
    </div>
  );
}
