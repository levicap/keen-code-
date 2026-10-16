"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import type { Centroids, GlobeHandle } from "@/components/globe/globe";
import { locationKey, locationLabel } from "@/components/globe/globe";
import { Alert, Card, Segmented, Spinner } from "@/components/ui";
import { LiveVisitors, visitName } from "@/components/globe/live-visitors";
import { LocationCard } from "@/components/globe/location-card";
import { LiveSummary } from "@/components/globe/live-summary";
import { useSite } from "@/lib/queries";
import { useOnline, useRealtime } from "@/lib/realtime";
import { fmtInt, useLiveVisits, type GeoLocation, type Realtime } from "@/lib/stats";
import { Flag } from "@/components/flag";

// MapLibre needs the browser (WebGL); load the globe only on the client.
const Globe = dynamic(() => import("@/components/globe/globe"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center [&_[role=status]]:text-white/70">
      <Spinner label="Loading globe" />
    </div>
  ),
});

export default function RealtimePage() {
  const { siteId } = useParams<{ siteId: string }>();
  const { data, error } = useRealtime(siteId);
  // The headline count is live; the globe and lists refresh every 5 s.
  const count = useOnline(`/api/v1/sites/${siteId}`).data ?? data?.visitors;
  const globe = useRef<GlobeHandle | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const site = useSite(siteId).data;
  const [centroids, setCentroids] = useState<Centroids | null>(null);
  const [selected, setSelected] = useState<{ location: GeoLocation; label: string } | null>(null);
  const locations = data?.geo.locations ?? [];

  const top = locations[0]?.visitors ?? 0;
  // One row per visit, only when the owner turned small-group hiding off.
  const live = useLiveVisits(siteId).data;
  const [panel, setPanel] = useState<"visitors" | "places">("visitors");
  const showVisitors = !!live?.enabled && panel === "visitors";
  const [highlight, setHighlight] = useState<string | null>(null);
  // With hiding off, the globe shows each visitor on their own.
  const people = useMemo(
    () =>
      live?.enabled
        ? live.visits
            .filter((v) => v.country)
            .map((v) => ({ id: v.key, title: visitName(v.key), country: v.country, region: v.region || undefined, visitors: 1 }))
        : null,
    [live],
  );

  const list = (
    <>
      {!data && <Spinner />}
      {data && locations.length === 0 && <li className="px-2.5 py-2 text-sm text-muted">No visitors right now.</li>}
      {locations.map((l) => (
        <li key={locationKey(l)}>
          <button
            className="group relative flex min-h-9 w-full items-center justify-between gap-2.5 overflow-hidden rounded-lg px-2.5 text-left text-sm hover:bg-surface-2/70"
            onClick={() => {
              globe.current?.flyTo(l);
              setSelected({ location: l, label: locationLabel(l, centroids) });
            }}
          >
            <span
              aria-hidden
              className="absolute inset-y-[3px] left-0 rounded-[7px] bg-series-1-soft"
              style={{ width: `${top ? (l.visitors / top) * 100 : 0}%` }}
            />
            <span className="relative flex min-w-0 items-center gap-2.5">
              <span aria-hidden className="flex shrink-0">
                <Flag code={l.country} />
              </span>
              <span className="truncate">{locationLabel(l, centroids)}</span>
            </span>
            <span className="relative shrink-0 font-semibold tabular-nums">{fmtInt(l.visitors)}</span>
          </button>
        </li>
      ))}
      {data && data.geo.other_visitors !== 0 && locations.length > 0 && (
        <li className="flex min-h-9 items-center justify-between px-2.5 text-sm text-muted">
          <span>Other locations</span>
          <span className="tabular-nums">{data.geo.other_visitors === null ? "a few" : fmtInt(data.geo.other_visitors)}</span>
        </li>
      )}
    </>
  );

  return (
    <div className="flex flex-col gap-5 pb-16">
      <div className="flex flex-wrap items-center gap-3.5 pt-1">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">Realtime</h1>
        <span className="inline-flex h-[30px] items-center gap-2 rounded-full bg-good-soft px-3 text-[13px] font-semibold text-good">
          <span aria-hidden className="size-[7px] rounded-full bg-good" />
          Updates every few seconds
        </span>
      </div>

      {error && <Alert>{error}</Alert>}

      <div className="flex flex-wrap items-stretch gap-5">
        {/* Live globe: always set on a night-sky card, in either theme. */}
        <section
          ref={root}
          aria-label="Live globe"
          className="relative min-h-[560px] min-w-0 flex-[999_1_640px] overflow-hidden rounded-[18px] border border-[#1F1D33] md:min-h-[640px]"
          style={{ background: "radial-gradient(circle at 55% 45%, #1C1A3A 0%, #0D0C17 70%)" }}
        >
          <div className="absolute inset-0">
            <Globe
              backdrop="night"
              locations={people ?? locations}
              onReady={(h, c) => {
                globe.current = h;
                setCentroids(c);
              }}
              onSelect={(location, label) => {
                if (location.id) {
                  setPanel("visitors");
                  setHighlight(location.id);
                } else {
                  setSelected({ location, label });
                }
              }}
            />
          </div>

          {/* Online now */}
          <LiveSummary
            site={site}
            data={data}
            count={count}
            visits={live?.enabled ? live.visits : null}
            fullscreenTarget={root}
            className="absolute top-3 left-3 z-20 max-w-[calc(100%-1.5rem)] sm:top-5 sm:left-5 sm:max-w-[calc(100%-2.5rem)]"
          />

          {/* Selected location */}
          {selected && (
            <div className="absolute inset-x-3 bottom-3 z-30 sm:inset-x-auto sm:right-5 sm:bottom-5">
              <LocationCard
                siteId={siteId}
                location={{
                  ...selected.location,
                  // Keep the live count current while the card is open.
                  visitors:
                    locations.find((l) => l.country === selected.location.country && l.region === selected.location.region)
                      ?.visitors ?? selected.location.visitors,
                }}
                label={selected.label}
                onClose={() => setSelected(null)}
              />
            </div>
          )}
        </section>

        <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-5">
          {/* Countries and visitors */}
          <Card className="flex max-h-[520px] flex-col p-4">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              {live?.enabled ? (
                <Segmented
                  label="Realtime"
                  size="sm"
                  value={panel}
                  onChange={setPanel}
                  options={[
                    { value: "visitors", label: "Visitors" },
                    { value: "places", label: "Places" },
                  ]}
                />
              ) : (
                <h2 className="text-[15px] font-semibold">Where they are</h2>
              )}
              <span className="text-xs text-muted">
                {showVisitors ? `${live!.visits.length} live` : `${locations.length} locations`}
              </span>
            </div>
            {showVisitors ? (
              <div className="min-h-0 flex-1 overflow-y-auto">
                <LiveVisitors visits={live!.visits} highlight={highlight} />
              </div>
            ) : (
              <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">{list}</ul>
            )}
            <p className="mt-2.5 border-t border-border/60 pt-2.5 text-xs text-muted">
              {showVisitors
                ? "Names are made up and change every visit."
                : live?.enabled
                  ? "Country or region only"
                  : "Country or region only · small groups combined"}
            </p>
          </Card>

          {/* Active pages and sources */}
          <ActivityPanel data={data} className="flex-1 p-4" />
        </aside>
      </div>
    </div>
  );
}

function ActivityPanel({ data, className }: { data: Realtime | null; className: string }) {
  const [tab, setTab] = useState<"pages" | "sources">("pages");
  const d = data ? (tab === "pages" ? data.pages : data.sources) : null;
  const rows = d?.rows.slice(0, 5) ?? [];
  const max = Math.max(1, ...rows.map((r) => r.visitors));
  return (
    <Card className={className}>
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold">Activity</h2>
        <Segmented
          label="Activity"
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { value: "pages", label: "Active pages" },
            { value: "sources", label: "Sources" },
          ]}
        />
      </div>
      {!d ? (
        <Spinner />
      ) : d.suppressed || rows.length === 0 ? (
        <p className="px-2.5 py-2 text-sm text-muted">{d.suppressed ? "Not enough data yet." : "No activity right now."}</p>
      ) : (
        <ul className="space-y-0.5 text-sm">
          {rows.map((r) => (
            <li key={r.value} className="relative flex min-h-9 items-center justify-between gap-2 rounded-lg px-2.5">
              <span
                aria-hidden
                className="absolute inset-y-[3px] left-0 rounded-[7px] bg-series-1-soft"
                style={{ width: `${(r.visitors / max) * 100}%` }}
              />
              <span className="relative truncate">{r.value || "(none)"}</span>
              <span className="relative shrink-0 font-semibold tabular-nums">{fmtInt(r.visitors)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
