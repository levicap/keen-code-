"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { Map as MLMap, type LngLatBoundsLike } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { BASEMAP_URL, initMapLibre, usePrefersDark, useReducedMotion } from "@/components/globe/globe";
import { globeStyle } from "@/components/globe/style";

// A flat, quiet world map with aggregated flows drawn over it. Every flow and
// point comes from country/region centroids and already passed the privacy
// threshold; nothing here is a visitor's position or route.

export type Layer = "places" | "payments" | "sources";
export type Anchor = { kind: "geo"; lng: number; lat: number } | { kind: "hub" } | { kind: "source"; index: number };

export type Flow = {
  id: string;
  layer: Layer;
  from: Anchor;
  to: Anchor;
  value: number; // drives width and opacity, relative to the layer's max
  countries: string[]; // codes involved, for focusing
  title: string;
  lines: string[];
};

export type Point = { id: string; country: string; lng: number; lat: number; value: number; title: string; lines: string[] };

export const LAYER_STYLE: Record<Layer, { color: string; dash?: string; label: string }> = {
  places: { color: "var(--series-1)", label: "Visitors → your site" },
  payments: { color: "var(--series-2)", dash: "9 5", label: "Visit country → payment country" },
  sources: { color: "var(--series-3)", dash: "2 5", label: "Traffic source → country" },
};

export const VIEWS: Record<string, [[number, number], [number, number]]> = {
  World: [
    [-165, -50],
    [175, 72],
  ],
  Europe: [
    [-25, 34],
    [45, 71],
  ],
  "North America": [
    [-165, 12],
    [-52, 70],
  ],
  "South America": [
    [-90, -56],
    [-30, 14],
  ],
  Africa: [
    [-20, -36],
    [55, 38],
  ],
  Asia: [
    [25, -12],
    [150, 60],
  ],
  Oceania: [
    [110, -48],
    [180, 0],
  ],
};

type Tip = { x: number; y: number; title: string; lines: string[] } | null;

export default function FlowMap({
  flows,
  points,
  sources,
  hubLabel,
  focus,
  onFocus,
  selected,
  onSelect,
  view,
}: {
  flows: Flow[];
  points: Point[];
  sources: string[];
  hubLabel: string;
  focus: string | null;
  onFocus: (country: string | null) => void;
  selected: string | null;
  onSelect: (id: string | null) => void;
  view: { name: string; n: number };
}) {
  const box = useRef<HTMLDivElement>(null);
  // The map is state (not a ref) because the overlay projects through it
  // while rendering; it's set once loaded.
  const [map, setMap] = useState<MLMap | null>(null);
  const [, setTick] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tip, setTip] = useState<Tip>(null);
  const dark = usePrefersDark();
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!box.current) return;
    initMapLibre();
    const style = globeStyle(dark ? "dark" : "light", BASEMAP_URL ? new URL(BASEMAP_URL, window.location.origin).href : null);
    style.projection = { type: "mercator" };
    const map = new MLMap({
      container: box.current,
      style,
      bounds: VIEWS.World as LngLatBoundsLike,
      minZoom: 0.4,
      maxZoom: 5,
      renderWorldCopies: false,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
    });
    map.touchZoomRotate.disableRotation();
    let frame = 0;
    const redraw = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const c = map.getContainer();
        setSize({ w: c.clientWidth, h: c.clientHeight });
        setTick((t) => t + 1);
      });
    };
    map.on("move", redraw);
    map.on("resize", redraw);
    map.on("load", () => {
      setMap(map);
      redraw();
    });
    return () => {
      cancelAnimationFrame(frame);
      setMap(null);
      map.remove();
    };
  }, [dark]);

  useEffect(() => {
    const b = VIEWS[view.name];
    if (b) map?.fitBounds(b as LngLatBoundsLike, { padding: 30, duration: reduced ? 0 : 700 });
  }, [map, view, reduced]);

  const { w, h } = size;
  const hub = { x: w - 76, y: h / 2 };
  const srcPos = (i: number) => ({ x: 84, y: sources.length <= 1 ? h / 2 : 64 + (i * (h - 128)) / (sources.length - 1) });
  const pos = (a: Anchor) => {
    if (a.kind === "hub") return hub;
    if (a.kind === "source") return srcPos(a.index);
    const p = map!.project([a.lng, a.lat]);
    return { x: p.x, y: p.y };
  };
  const max: Record<Layer, number> = { places: 1, payments: 1, sources: 1 };
  for (const f of flows) max[f.layer] = Math.max(max[f.layer], f.value);
  const maxPoint = Math.max(1, ...points.map((p) => p.value));

  const show = (x: number, y: number, title: string, lines: string[]) => setTip({ x, y, title, lines });

  return (
    <div className="relative h-full w-full overflow-hidden" onMouseLeave={() => setTip(null)}>
      <div ref={box} className="absolute inset-0" />
      {map && w > 0 && (
        <svg className="pointer-events-none absolute inset-0" width={w} height={h} aria-hidden>
          {flows.map((f) => {
            const a = pos(f.from);
            const b = pos(f.to);
            const rel = f.value / max[f.layer];
            const width = 1.2 + 7 * Math.sqrt(rel);
            const dimmed = (focus && !f.countries.includes(focus)) || (selected && selected !== f.id);
            const opacity = dimmed ? 0.07 : 0.3 + 0.55 * rel;
            const st = LAYER_STYLE[f.layer];
            const common = {
              stroke: st.color,
              strokeWidth: selected === f.id ? width + 2 : width,
              strokeDasharray: st.dash,
              strokeLinecap: "round" as const,
              fill: "none",
              opacity,
              style: { pointerEvents: "stroke" as const },
              className: cx("cursor-pointer transition-opacity", st.dash && !reduced && "geo-flow-move"),
              onMouseMove: (e: React.MouseEvent) => show(e.nativeEvent.offsetX, e.nativeEvent.offsetY, f.title, f.lines),
              onMouseLeave: () => setTip(null),
              onClick: () => onSelect(selected === f.id ? null : f.id),
            };
            if (Math.hypot(a.x - b.x, a.y - b.y) < 4) {
              // Same place (e.g. visits from France paid in France): a ring.
              return <circle key={f.id} cx={a.x} cy={a.y} r={9 + width} {...common} />;
            }
            const mx = (a.x + b.x) / 2;
            const my = (a.y + b.y) / 2;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const bow = 0.22;
            // Bend each arc upward on screen, whatever its direction.
            const sign = dx >= 0 ? -1 : 1;
            const cxp = mx + sign * dy * bow;
            const cyp = my - sign * dx * bow;
            return <path key={f.id} d={`M${a.x},${a.y} Q${cxp},${cyp} ${b.x},${b.y}`} {...common} />;
          })}
          {points.map((p) => {
            const q = map.project([p.lng, p.lat]);
            const r = 3 + 9 * Math.sqrt(p.value / maxPoint);
            const active = focus === p.country;
            return (
              <circle
                key={p.id}
                cx={q.x}
                cy={q.y}
                r={active ? r + 2 : r}
                fill="var(--series-1)"
                fillOpacity={focus && !active ? 0.25 : 0.85}
                stroke="var(--surface)"
                strokeWidth={active ? 3 : 1.5}
                className="pointer-events-auto cursor-pointer"
                onMouseMove={(e) => show(e.nativeEvent.offsetX, e.nativeEvent.offsetY, p.title, [...p.lines, "Click to focus"])}
                onMouseLeave={() => setTip(null)}
                onClick={() => onFocus(active ? null : p.country)}
              />
            );
          })}
        </svg>
      )}
      {map && w > 0 && flows.some((f) => f.to.kind === "hub") && (
        <div
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-border bg-surface/90 px-3 py-1.5 text-xs font-semibold shadow-md backdrop-blur"
          style={{ left: hub.x, top: hub.y }}
        >
          <span aria-hidden className="mr-1.5 inline-block size-2 rounded-full bg-series-1 align-middle" />
          {hubLabel}
        </div>
      )}
      {map &&
        w > 0 &&
        flows.some((f) => f.from.kind === "source") &&
        sources.map((s, i) => {
          const p = srcPos(i);
          return (
            <div
              key={s}
              className="pointer-events-none absolute max-w-36 -translate-x-1/2 -translate-y-1/2 truncate rounded-md border border-border bg-surface/90 px-2 py-1 text-[11px] font-semibold shadow-sm backdrop-blur"
              style={{ left: p.x, top: p.y }}
            >
              <span aria-hidden className="mr-1 inline-block size-1.5 rounded-full bg-series-3 align-middle" />
              {s}
            </div>
          );
        })}
      {tip && (
        <div
          className="pointer-events-none absolute z-10 max-w-64 rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-lg"
          style={{ left: Math.min(tip.x + 14, w - 260), top: Math.min(tip.y + 14, h - 90) }}
        >
          <p className="mb-0.5 font-semibold">{tip.title}</p>
          {tip.lines.map((l) => (
            <p key={l} className="text-muted">
              {l}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}
