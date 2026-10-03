"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useState } from "react";
import { StatsToolbar } from "@/components/stats-toolbar";
import { Alert, Card, Select, Spinner, cx } from "@/components/ui";
import { useSite } from "@/lib/queries";
import { DEVICES, HeatView } from "@/components/heatmap/heat-view";
import { fmtInt, useHeatmap, useHeatmapPages, useStatsParams, type HeatDevice } from "@/lib/stats";

export default function HeatmapsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Heatmaps />
    </Suspense>
  );
}

function Heatmaps() {
  const { siteId } = useParams<{ siteId: string }>();
  const site = useSite(siteId).data;
  const { query } = useStatsParams();
  const [device, setDevice] = useState<HeatDevice>("desktop");
  const [mode, setMode] = useState<"clicks" | "scroll">("clicks");
  const pages = useHeatmapPages(siteId, query, device);
  const [chosen, setChosen] = useState<string | null>(null);
  const list = pages.data?.pages ?? [];
  const page = chosen && list.some((p) => p.page === chosen) ? chosen : (list[0]?.page ?? null);
  const heat = useHeatmap(siteId, query, page, device);

  if (!site || pages.isPending) return <Spinner />;
  if (pages.error) return <Alert>{pages.error.message}</Alert>;

  return (
    <>
      <StatsToolbar />
      {!site.heatmaps_enabled && (
        <div className="mb-4">
          <Alert kind="info">
            Heatmaps are off for this site. Turn them on in{" "}
            <Link className="underline" href={`/app/sites/${siteId}/settings`}>
              Settings
            </Link>
            . Your tracking script picks them up on the next page load: no change to your site is needed.
          </Alert>
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-full max-w-xs">
          <Select aria-label="Page" value={page ?? ""} onChange={(e) => setChosen(e.target.value)} disabled={list.length === 0}>
            {list.length === 0 && <option value="">No clicked pages</option>}
            {list.map((p) => (
              <option key={p.page} value={p.page}>
                {p.page} · {fmtInt(p.clicks)} clicks
              </option>
            ))}
          </Select>
        </div>
        <Segmented
          label="Device"
          value={device}
          onChange={(d) => setDevice(d)}
          options={DEVICES.map((d) => ({ id: d.id, label: d.label }))}
        />
        <Segmented
          label="View"
          value={mode}
          onChange={(m) => setMode(m)}
          options={[
            { id: "clicks", label: "Clicks" },
            { id: "scroll", label: "Scroll" },
          ]}
        />
      </div>

      {list.length === 0 ? (
        <Card className="p-6 text-sm text-muted">
          No clicks recorded on {DEVICES.find((d) => d.id === device)!.label.toLowerCase()} in this period. Clicks come from the{" "}
          <code className="font-mono text-text">h.js</code> add-on (about 0.5 KB), which your tracking script loads when heatmaps
          are on. It sends where on the page each click landed, and nothing about what was clicked.
        </Card>
      ) : heat.isPending || !heat.data ? (
        <Spinner />
      ) : (
        <HeatView siteId={siteId} data={heat.data} mode={mode} fading={heat.isPlaceholderData} />
      )}
    </>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex rounded-lg bg-surface-2 p-0.5 text-sm" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={cx("rounded-md px-3 py-1", value === o.id ? "bg-surface font-medium shadow-sm" : "text-muted hover:text-text")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
