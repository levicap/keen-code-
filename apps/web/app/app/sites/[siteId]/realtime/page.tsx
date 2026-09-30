"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import type { Centroids, GlobeHandle } from "@/components/globe/globe";
import { locationKey, locationLabel } from "@/components/globe/globe";
import { Alert, Spinner } from "@/components/ui";
import { LiveVisitors, visitName } from "@/components/globe/live-visitors";
import { LocationCard } from "@/components/globe/location-card";
import { useOnline, useRealtime } from "@/lib/realtime";
import { fmtInt, useLiveVisits, type GeoLocation, type Realtime } from "@/lib/stats";
import { Flag } from "@/components/flag";

// MapLibre needs the browser (WebGL); load the globe only on the client.
const Globe = dynamic(() => import("@/components/globe/globe"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center">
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
      {data && locations.length === 0 && <li className="px-2 text-sm text-muted">No visitors right now.</li>}
      {locations.map((l) => (
        <li key={locationKey(l)}>
          <button
            className="group relative flex w-full items-center justify-between gap-2 overflow-hidden rounded-lg px-2.5 py-2 text-left text-sm hover:bg-surface-2/70"
            onClick={() => {
              globe.current?.flyTo(l);
              setSelected({ location: l, label: locationLabel(l, centroids) });
            }}
          >
            <span
              aria-hidden
              className="absolute inset-y-1 left-0 rounded-md bg-accent/10"
              style={{ width: `${top ? (l.visitors / top) * 100 : 0}%` }}
            />
            <span className="relative truncate">
              <span aria-hidden className="mr-1.5">
                <Flag code={l.country} />
              </span>
              {locationLabel(l, centroids)}
            </span>
            <span className="relative shrink-0 font-semibold tabular-nums">{fmtInt(l.visitors)}</span>
          </button>
        </li>
      ))}
      {data && data.geo.other_visitors !== 0 && locations.length > 0 && (
        <li className="flex justify-between px-2.5 py-2 text-sm text-muted">
          <span>Other locations</span>
          <span className="tabular-nums">{data.geo.other_visitors === null ? "a few" : fmtInt(data.geo.other_visitors)}</span>
        </li>
      )}
    </>
  );

  const glass = "rounded-2xl border border-white/10 bg-surface/45 shadow-lg backdrop-blur-md";

  return (
    // Full-page globe: fills the window below the top bar, edge to edge.
    <div className="fixed inset-x-0 top-16 bottom-0 z-0">
      <Globe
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

      {/* Live counter */}
      <div className={`pointer-events-none absolute top-5 left-5 px-4 py-3 ${glass}`}>
        <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wider text-muted uppercase">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-good opacity-60 motion-reduce:hidden" />
            <span className="relative inline-flex size-2 rounded-full bg-good" />
          </span>
          Live now
        </div>
        <div className="mt-1 text-4xl font-bold tracking-tight tabular-nums" aria-live="polite">
          {count !== undefined ? fmtInt(count) : "–"}
        </div>
        <div className="text-xs text-muted">{count === 1 ? "visitor" : "visitors"} · last 5 min</div>
      </div>

      {error && (
        <div className="absolute top-5 left-1/2 w-[min(90vw,420px)] -translate-x-1/2">
          <Alert>{error}</Alert>
        </div>
      )}

      {/* Selected location */}
      {selected && (
        <div className="absolute top-36 left-5 z-30 max-md:inset-x-3 max-md:top-auto max-md:bottom-24">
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

      {/* Countries and visitors (a bottom sheet on phones) */}
      <div
        className={`absolute flex flex-col p-3 max-md:inset-x-3 max-md:bottom-24 max-md:max-h-[38%] md:top-5 md:right-5 md:bottom-24 ${live?.enabled ? "md:w-96" : "md:w-72"} ${glass} ${selected ? "max-md:hidden" : ""}`}
      >
        <div className="flex items-center justify-between gap-2 px-2 pt-1 pb-2">
          {live?.enabled ? (
            <div role="tablist" aria-label="Realtime" className="inline-flex rounded-lg bg-surface-2/70 p-0.5 text-xs font-semibold">
              {(["visitors", "places"] as const).map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={panel === t}
                  onClick={() => setPanel(t)}
                  className={`rounded-md px-2.5 py-1 ${panel === t ? "bg-surface text-text shadow-sm" : "text-muted hover:text-text"}`}
                >
                  {t === "visitors" ? "Visitors" : "Places"}
                </button>
              ))}
            </div>
          ) : (
            <h2 className="text-sm font-semibold">Where they are</h2>
          )}
          <span className="text-[11px] text-muted">
            {showVisitors ? `${live!.visits.length} live` : `${locations.length} locations`}
          </span>
        </div>
        {showVisitors ? (
          <div className="flex-1 overflow-y-auto">
            <LiveVisitors visits={live!.visits} highlight={highlight} />
          </div>
        ) : (
          <ul className="flex-1 space-y-0.5 overflow-y-auto">{list}</ul>
        )}
        <p className="px-2 pt-2 text-[11px] text-muted">
          {showVisitors
            ? "Names are made up and change every visit."
            : live?.enabled
              ? "Country or region only"
              : "Country or region only · small groups combined"}
        </p>
      </div>

      {/* Active pages and sources */}
      <ActivityPanel data={data} className={`absolute bottom-24 left-5 hidden w-80 p-3 lg:block ${glass}`} hidden={!!selected} />
    </div>
  );
}

function ActivityPanel({ data, className, hidden }: { data: Realtime | null; className: string; hidden: boolean }) {
  const [tab, setTab] = useState<"pages" | "sources">("pages");
  if (hidden) return null;
  const d = data ? (tab === "pages" ? data.pages : data.sources) : null;
  const rows = d?.rows.slice(0, 5) ?? [];
  const max = Math.max(1, ...rows.map((r) => r.visitors));
  return (
    <div className={className}>
      <div
        role="tablist"
        aria-label="Activity"
        className="mb-2 inline-flex rounded-lg bg-surface-2/70 p-0.5 text-xs font-semibold"
      >
        {(["pages", "sources"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`rounded-md px-2.5 py-1 ${tab === t ? "bg-surface text-text shadow-sm" : "text-muted hover:text-text"}`}
          >
            {t === "pages" ? "Active pages" : "Sources"}
          </button>
        ))}
      </div>
      {!d ? (
        <Spinner />
      ) : d.suppressed || rows.length === 0 ? (
        <p className="px-1 py-2 text-xs text-muted">{d.suppressed ? "Not enough data yet." : "No activity right now."}</p>
      ) : (
        <ul className="space-y-0.5 text-[13px]">
          {rows.map((r) => (
            <li key={r.value} className="relative flex items-center justify-between gap-2 rounded-md px-2 py-1.5">
              <span
                aria-hidden
                className="absolute inset-y-0.5 left-0 rounded-md bg-accent/10"
                style={{ width: `${(r.visitors / max) * 100}%` }}
              />
              <span className="relative truncate">{r.value || "(none)"}</span>
              <span className="relative shrink-0 font-semibold tabular-nums">{fmtInt(r.visitors)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
