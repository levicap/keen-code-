"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useState } from "react";
import { StatsToolbar } from "@/components/stats-toolbar";
import { Alert, Card, Segmented, Spinner, cx } from "@/components/ui";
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

const MODES = [
  { value: "clicks", label: "Clicks" },
  { value: "scroll", label: "Scroll" },
] as const;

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
      <div className="grid items-start gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Card className="flex flex-col p-3.5">
          <div className="flex items-center justify-between px-1.5 pt-1 pb-2.5">
            <h2 className="text-[15px] font-semibold">Pages</h2>
            {site.heatmaps_enabled ? (
              <span className="rounded-full bg-good-soft px-2.5 py-0.5 text-xs font-semibold text-good">Collecting</span>
            ) : (
              <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-semibold text-muted">Off</span>
            )}
          </div>
          {list.length === 0 ? (
            <p className="px-1.5 py-3 text-sm text-muted">No clicked pages</p>
          ) : (
            <ul aria-label="Page" className="-mx-0.5 flex max-h-72 flex-col gap-0.5 overflow-y-auto px-0.5 lg:max-h-[560px]">
              {list.map((p) => {
                const active = p.page === page;
                return (
                  <li key={p.page}>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => setChosen(p.page)}
                      className={cx(
                        "flex min-h-11 w-full items-center gap-2 rounded-[10px] px-2.5 text-left text-sm font-medium transition-colors",
                        active ? "bg-accent-soft shadow-[inset_2px_0_0_var(--accent)]" : "hover:bg-surface-2",
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate font-mono text-[13px]" title={p.page}>
                        {p.page}
                      </span>
                      <span className="shrink-0 text-[12.5px] font-normal text-muted tabular-nums">{fmtInt(p.clicks)} clicks</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mx-1.5 mt-3 text-[12.5px] leading-normal text-muted">
            Only click positions are recorded, never text or form input.{" "}
            <Link href={`/app/sites/${siteId}/settings`} className="font-semibold text-accent hover:underline">
              Heatmap settings
            </Link>
          </p>
        </Card>

        <Card className="flex min-w-0 flex-col gap-3.5 p-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="min-w-0 flex-1 truncate font-mono text-[15px] font-bold" title={page ?? undefined}>
              {page ?? "Heatmap"}
            </h2>
            <Segmented label="View" value={mode} onChange={setMode} options={MODES} />
            <Segmented
              label="Device"
              value={device}
              onChange={setDevice}
              options={DEVICES.map((d) => ({ value: d.id, label: d.label }))}
            />
          </div>

          {list.length === 0 ? (
            <div className="rounded-[14px] bg-surface-2 px-5 py-10 text-center text-sm text-muted">
              <p className="mx-auto max-w-lg">
                No clicks recorded on {DEVICES.find((d) => d.id === device)!.label.toLowerCase()} in this period. Clicks come from
                the <code className="font-mono text-text">h.js</code> add-on (about 0.5 KB), which your tracking script loads when
                heatmaps are on. It sends where on the page each click landed, and nothing about what was clicked.
              </p>
            </div>
          ) : heat.isPending || !heat.data ? (
            <Spinner />
          ) : (
            <HeatView siteId={siteId} data={heat.data} mode={mode} fading={heat.isPlaceholderData} />
          )}
        </Card>
      </div>
    </>
  );
}
