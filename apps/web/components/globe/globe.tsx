"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { Feature } from "geojson";
import { addProtocol, Map as MLMap, Marker, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource } from "maplibre-gl";
import { Protocol } from "pmtiles";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { canonicalCountry, canonicalRegion, countryName, fmtInt, type GeoLocation } from "@/lib/stats";
// Kee, the mascot, standing on the globe, with a glow in the marker's colour
// (the accent, or a person's colour) where its feet meet the ground.
// Decorative: each marker is a group of visitors at a country or region,
// never one person.
const FIGURE_HTML =
  `<span class="globe-figure-glow" aria-hidden="true"></span>` +
  `<img src="/mascot/kee-marker.webp" alt="" aria-hidden="true" draggable="false" decoding="async">`;
import { globeStyle, spaceColor, type GlobeTheme } from "./style";
import { Flag } from "@/components/flag";

export type Centroids = {
  countries: Record<string, [number, number, string]>;
  regions: Record<string, [number, number, string]>;
};

// One-time MapLibre setup per page load: the self-hosted worker (copied into
// public/ by scripts/copy-maplibre-worker.mjs) and the pmtiles protocol.
let initialized = false;
export function initMapLibre() {
  if (!initialized) {
    setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
    addProtocol("pmtiles", new Protocol().tile);
    initialized = true;
  }
}

let centroidsPromise: Promise<Centroids> | null = null;
export function loadCentroids() {
  centroidsPromise ??= fetch("/geo/centroids.json").then((r) => r.json());
  return centroidsPromise;
}

export function locationKey(l: GeoLocation) {
  return l.region ? `${l.country}/${l.region}` : l.country;
}

export function locationLabel(l: GeoLocation, centroids?: Centroids | null) {
  const country = countryName(l.country);
  const r = canonicalRegion(l.region);
  const region = r ? (centroids?.regions[r]?.[2] ?? r) : null;
  return region ? `${region}, ${country}` : country;
}

// Media-query and theme subscriptions via useSyncExternalStore, so the
// values are read during render instead of copied into state by effects.
function subscribeMedia(query: string) {
  return (cb: () => void) => {
    const mq = window.matchMedia(query);
    mq.addEventListener("change", cb);
    const mo = new MutationObserver(cb);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      mq.removeEventListener("change", cb);
      mo.disconnect();
    };
  };
}
const darkQuery = "(prefers-color-scheme: dark)";
const subscribeDark = subscribeMedia(darkQuery);
export function usePrefersDark() {
  return useSyncExternalStore(
    subscribeDark,
    () => {
      const t = document.documentElement.dataset.theme;
      return t === "dark" || (t !== "light" && window.matchMedia(darkQuery).matches);
    },
    () => false,
  );
}
const motionQuery = "(prefers-reduced-motion: reduce)";
const subscribeMotion = subscribeMedia(motionQuery);
export function useReducedMotion() {
  return useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(motionQuery).matches,
    () => true,
  );
}

export const BASEMAP_URL = process.env.NEXT_PUBLIC_BASEMAP_URL ?? "/basemap/world-z5.pmtiles";
const PULSE_MS = 1600;

// onNearSide reports whether a point faces the viewer: markers on the far
// side of the globe are hidden (MapLibre only occludes markers with terrain).
function onNearSide(map: MLMap, lng: number, lat: number): boolean {
  if (map.getZoom() >= 5) return true; // flattened view: everything faces the viewer
  const c = map.getCenter();
  const r = Math.PI / 180;
  const cos = Math.sin(c.lat * r) * Math.sin(lat * r) + Math.cos(c.lat * r) * Math.cos(lat * r) * Math.cos((lng - c.lng) * r);
  return cos > 0.12; // a little inside the horizon, so markers fade before the limb
}

function updateMarkerVisibility(map: MLMap, list: Iterable<{ marker: Marker; el: HTMLButtonElement }>) {
  for (const { marker, el } of list) {
    const { lng, lat } = marker.getLngLat();
    const near = onNearSide(map, lng, lat);
    el.style.opacity = near ? "1" : "0";
    el.style.pointerEvents = near ? "auto" : "none";
    el.tabIndex = near ? 0 : -1;
  }
}

export type GlobeHandle = { flyTo: (l: GeoLocation) => void };

// A marker's data: a group of visitors at a place, or (with id) one visit,
// placed near its country or region's centre.
export type GlobeLocation = GeoLocation & { id?: string; title?: string };

// Small deterministic offsets so single visitors in the same place don't
// stack on top of each other. Still country/region-level: never a real position.
function hashOf(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function spread(id: string, [lng, lat]: [number, number]): [number, number] {
  const h = hashOf(id);
  const angle = ((h % 360) * Math.PI) / 180;
  const r = 0.6 + ((h >>> 9) % 100) / 70; // 0.6 to 2 degrees
  return [lng + (r * Math.cos(angle)) / Math.max(0.3, Math.cos((lat * Math.PI) / 180)), lat + r * Math.sin(angle)];
}
const PERSON_COLORS = ["#7c78f5", "#1da391", "#e0703f", "#e5484d", "#3b82f6", "#d946ef", "#eab308", "#14b8a6"];

export default function Globe({
  locations,
  onReady,
  onSelect,
  backdrop = "theme",
}: {
  locations: GlobeLocation[];
  /** "night": transparent, always-dark surroundings, for a globe set on a dark card. */
  backdrop?: "theme" | "night";
  onReady?: (h: GlobeHandle, centroids: Centroids) => void;
  /** Called when a marker is clicked. */
  onSelect?: (l: GlobeLocation, label: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const centroidsRef = useRef<Centroids | null>(null);
  const prevCounts = useRef<Map<string, number>>(new Map());
  const pulses = useRef<Map<string, number>>(new Map());
  const markers = useRef<Map<string, { marker: Marker; el: HTMLButtonElement; badge: HTMLSpanElement }>>(new Map());
  const interacting = useRef(0);
  // Latest click handler, read from marker listeners created earlier.
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);
  const [tooltip, setTooltip] = useState<{ x: number; y: number; text: string; value: number; country: string } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const dark = usePrefersDark();
  const reducedMotion = useReducedMotion();
  const theme: GlobeTheme = dark ? "dark" : "light";

  // Create the map (and recreate it when the theme changes).
  useEffect(() => {
    if (!container.current) return;
    initMapLibre();
    let cancelled = false;
    const placed = markers.current;
    const absolute = BASEMAP_URL ? new URL(BASEMAP_URL, window.location.origin).href : null;
    const map = new MLMap({
      container: container.current,
      style: globeStyle(theme, absolute),
      center: [10, 30],
      zoom: 1.75,
      minZoom: 0.8,
      maxZoom: 6,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
    });
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();

    map.on("load", async () => {
      const centroids = await loadCentroids();
      if (cancelled) return;
      centroidsRef.current = centroids;
      map.addSource("visitors", { type: "geojson", data: { type: "FeatureCollection", features: [] }, promoteId: "key" });
      const radius: ExpressionSpecification = [
        "interpolate",
        ["linear"],
        ["sqrt", ["get", "visitors"]],
        1,
        5,
        4,
        9,
        10,
        18,
        30,
        34,
      ];
      // Bubbles: a wide cyan haze, an indigo glow, pulse rings when a
      // location gains visitors, a bright core and a white centre point.
      const d = theme === "dark";
      map.addLayer({
        id: "visitors-haze",
        type: "circle",
        source: "visitors",
        paint: {
          "circle-color": d ? "#38bdf8" : "#818cf8",
          "circle-radius": ["*", radius, 3.2],
          "circle-blur": 1,
          "circle-opacity": d ? 0.26 : 0.2,
          "circle-pitch-alignment": "map",
        },
      });
      map.addLayer({
        id: "visitors-glow",
        type: "circle",
        source: "visitors",
        paint: {
          "circle-color": d ? "#7c78f5" : "#5048e5",
          "circle-radius": ["*", radius, 1.9],
          "circle-blur": 0.9,
          "circle-opacity": d ? 0.65 : 0.38,
          "circle-pitch-alignment": "map",
        },
      });
      map.addLayer({
        id: "visitors-pulse",
        type: "circle",
        source: "visitors",
        paint: {
          "circle-color": "rgba(0,0,0,0)",
          "circle-stroke-color": d ? "#a5f3fc" : "#5048e5",
          "circle-stroke-width": 1.5,
          "circle-radius": ["+", radius, ["*", ["coalesce", ["feature-state", "p"], 1], 26]],
          "circle-stroke-opacity": ["*", 0.9, ["-", 1, ["coalesce", ["feature-state", "p"], 1]]],
          "circle-pitch-alignment": "map",
        },
      });
      onReady?.(
        {
          flyTo: (l) => {
            const r = canonicalRegion(l.region);
            const c = (r && centroids.regions[r]) || centroids.countries[canonicalCountry(l.country)];
            if (c) {
              interacting.current = Date.now();
              map.flyTo({ center: [c[0], c[1]], zoom: l.region ? 4 : 3, essential: true });
            }
          },
        },
        centroids,
      );
      setLoaded(true);
    });

    map.on("move", () => updateMarkerVisibility(map, placed.values()));

    // Pause auto-rotation while the user interacts, resume after a few seconds.
    const touch = () => (interacting.current = Date.now());
    map.on("mousedown", touch);
    map.on("touchstart", touch);
    map.on("wheel", touch);
    map.on("dragstart", touch);

    return () => {
      cancelled = true;
      setLoaded(false);
      for (const m of placed.values()) m.marker.remove();
      placed.clear();
      map.remove();
      mapRef.current = null;
    };
    // onReady is intentionally not a dependency: it is read once per map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);

  // Push new data; start pulses where counts grew.
  useEffect(() => {
    const map = mapRef.current;
    const centroids = centroidsRef.current;
    if (!map || !loaded || !centroids) return;
    const features: Feature[] = [];
    const next = new Map<string, number>();
    for (const l of locations) {
      const r = canonicalRegion(l.region);
            const c = (r && centroids.regions[r]) || centroids.countries[canonicalCountry(l.country)];
      if (!c) continue;
      const key = l.id ? `v:${l.id}` : locationKey(l);
      next.set(key, l.visitors);
      const prev = prevCounts.current.get(key) ?? 0;
      if (l.visitors > prev && !reducedMotion) pulses.current.set(key, performance.now());
      const place = locationLabel(l, centroids);
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: l.id ? spread(l.id, [c[0], c[1]]) : [c[0], c[1]] },
        properties: {
          key,
          id: l.id ?? "",
          visitors: l.visitors,
          label: l.title ? `${l.title} · ${place}` : place,
          country: l.country,
          region: l.region ?? "",
        },
      });
    }
    prevCounts.current = next;
    (map.getSource("visitors") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });

    // Avatar markers: one per location group, sized by visitors.
    for (const f of features) {
      const { key, id, visitors, label, country, region } = f.properties as {
        key: string;
        id: string;
        visitors: number;
        label: string;
        country: string;
        region: string;
      };
      const coords = (f.geometry as unknown as { coordinates: [number, number] }).coordinates;
      // Figure height: grows with the group; one person is a fixed size.
      const size = id ? 40 : Math.round(38 + Math.min(26, Math.sqrt(visitors) * 3.5));
      let m = markers.current.get(key);
      if (!m) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "globe-avatar globe-figure";
        el.innerHTML = FIGURE_HTML;
        const badge = document.createElement("span");
        badge.className = "globe-avatar-badge";
        if (id) {
          badge.hidden = true; // a single person needs no count
          el.style.color = PERSON_COLORS[hashOf(id) % PERSON_COLORS.length];
        }
        el.appendChild(badge);
        el.addEventListener("mouseenter", () => {
          const pt = map.project(coords);
          setTooltip({ x: pt.x, y: pt.y - Number(el.dataset.size), text: label, value: Number(el.dataset.visitors), country });
        });
        el.addEventListener("mouseleave", () => setTooltip(null));
        el.addEventListener("click", () => {
          interacting.current = Date.now();
          setTooltip(null);
          onSelectRef.current?.({ id: id || undefined, country, region: region || undefined, visitors: Number(el.dataset.visitors) }, label);
          map.flyTo({ center: coords, zoom: Math.max(map.getZoom(), key.includes("/") ? 4 : 3), essential: true });
        });
        const marker = new Marker({ element: el, anchor: "bottom", opacityWhenCovered: "0" }).setLngLat(coords).addTo(map);
        m = { marker, el, badge };
        markers.current.set(key, m);
      }
      const grew = visitors > Number(m.el.dataset.visitors ?? visitors);
      m.el.dataset.visitors = String(visitors);
      m.el.style.setProperty("--size", `${size}px`);
      m.el.dataset.size = String(size);
      m.el.setAttribute("aria-label", id ? label : `${label}: ${fmtInt(visitors)} ${visitors === 1 ? "visitor" : "visitors"}`);
      m.badge.textContent = visitors > 999 ? `${Math.round(visitors / 100) / 10}k` : String(visitors);
      if (grew && !reducedMotion) {
        m.el.classList.remove("bump");
        void m.el.offsetWidth; // restart the animation
        m.el.classList.add("bump");
      }
    }
    for (const [key, m] of markers.current) {
      if (!next.has(key)) {
        m.marker.remove();
        markers.current.delete(key);
      }
    }
    updateMarkerVisibility(map, markers.current.values());
  }, [locations, loaded, reducedMotion]);

  // Animation loop: slow rotation and pulse rings.
  useEffect(() => {
    if (!loaded) return;
    let frame = 0;
    const tick = (now: number) => {
      const map = mapRef.current;
      if (map) {
        for (const [key, start] of pulses.current) {
          const p = Math.min(1, (now - start) / PULSE_MS);
          map.setFeatureState({ source: "visitors", id: key }, { p });
          if (p >= 1) pulses.current.delete(key);
        }
        const idle = Date.now() - interacting.current > 4000;
        if (!reducedMotion && idle && map.getZoom() < 3 && !map.isMoving()) {
          const center = map.getCenter();
          map.setCenter([center.lng + 0.04, center.lat]);
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [loaded, reducedMotion]);

  const night = backdrop === "night";
  return (
    <div className="relative h-full w-full overflow-hidden" style={{ background: night ? "transparent" : spaceBackground(theme) }}>
      <Stars dark={dark || night} />
      {/* Soft halo behind the Earth. */}
      <div
        aria-hidden
        className={
          night
            ? "pointer-events-none absolute top-1/2 left-1/2 aspect-square w-[min(80%,640px)] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#5048E5] opacity-40 blur-[50px]"
            : "pointer-events-none absolute top-1/2 left-1/2 aspect-square w-[min(92%,780px)] -translate-x-1/2 -translate-y-1/2 rounded-full"
        }
        style={
          night
            ? undefined
            : {
                background: dark
                  ? "radial-gradient(circle, rgba(79,92,255,0.28) 0%, rgba(56,189,248,0.10) 38%, transparent 68%)"
                  : "radial-gradient(circle, rgba(80,72,229,0.16) 0%, rgba(125,211,252,0.10) 40%, transparent 68%)",
              }
        }
      />
      {/* MapLibre adds position:relative to its container, so size it explicitly
          rather than with absolute positioning. */}
      <div ref={container} className="h-full w-full" aria-label="Globe showing where current visitors are" role="img" />
      {/* Vignette */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background: dark || night
            ? "radial-gradient(ellipse at center, transparent 55%, rgba(2,3,10,0.65) 100%)"
            : "radial-gradient(ellipse at center, transparent 60%, rgba(224,228,255,0.6) 100%)",
        }}
      />
      {tooltip && (
        <div
          className="pointer-events-none absolute z-10 min-w-36 -translate-x-1/2 -translate-y-full rounded-xl border border-border bg-surface px-3 py-2 text-xs shadow-[0_8px_24px_-12px_rgba(0,0,0,0.25)]"
          style={{ left: tooltip.x, top: tooltip.y - 16 }}
        >
          <div className="flex items-center gap-2 font-semibold">
            {tooltip.country && (
              <span aria-hidden className="text-base leading-none">
                <Flag code={tooltip.country} />
              </span>
            )}
            <span className="truncate">{tooltip.text}</span>
          </div>
          <div className="mt-0.5 text-muted">
            <span className="font-semibold text-accent tabular-nums">{fmtInt(tooltip.value)}</span>{" "}
            {tooltip.value === 1 ? "visitor" : "visitors"} now
          </div>
        </div>
      )}
    </div>
  );
}

// Deep space with a faint nebula tint (dark), or a soft lavender sky (light).
function spaceBackground(theme: GlobeTheme) {
  return theme === "dark"
    ? `radial-gradient(ellipse at 20% 15%, rgba(99,102,241,0.18), transparent 45%), radial-gradient(ellipse at 85% 80%, rgba(14,165,233,0.12), transparent 45%), ${spaceColor(theme)}`
    : `radial-gradient(ellipse at 20% 10%, rgba(165,180,252,0.45), transparent 50%), radial-gradient(ellipse at 85% 85%, rgba(186,230,253,0.5), transparent 50%), ${spaceColor(theme)}`;
}

// A subtle, deterministic starfield behind the globe (dark theme only).
function Stars({ dark }: { dark: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.scale(dpr, dpr);
      let seed = 7;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < (width * height) / (dark ? 1800 : 5200); i++) {
        const bright = rnd() > 0.97;
        const hue = rnd();
        ctx.globalAlpha = dark ? 0.2 + rnd() * 0.65 : 0.12 + rnd() * 0.25;
        ctx.fillStyle = dark ? (hue > 0.8 ? "#c7d2fe" : hue > 0.6 ? "#a5f3fc" : "#e0e7ff") : "#6366f1";
        ctx.shadowColor = ctx.fillStyle;
        ctx.shadowBlur = bright && dark ? 6 : 0;
        ctx.beginPath();
        ctx.arc(rnd() * width, rnd() * height, bright ? 1.6 : rnd() * 1.1 + 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [dark]);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" aria-hidden />;
}
