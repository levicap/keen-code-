"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fmtInt, fmtPct, type JourneyKind, type JourneyLink, type JourneyNode, type Journeys } from "@/lib/stats";

// A Sankey-style flow of aggregated visits: one column per step, bands sized
// by visits. Every node and band already has at least k visits (the API
// folds or hides the rest), so nothing here is about one person.

const HEIGHT = 380;
const NODE_W = 12;
const GAP = 12;
const PAD_Y = 8;
const MIN_W = 720;

export const KIND_COLOR: Record<JourneyKind, string> = {
  page: "var(--series-1)",
  event: "var(--series-2)",
  exit: "var(--muted)",
  start: "var(--muted)",
  other: "color-mix(in srgb, var(--muted) 60%, var(--surface))",
};

const KIND_ORDER: Record<JourneyKind, number> = { page: 0, event: 0, other: 1, start: 2, exit: 3 };

type Placed = JourneyNode & { x: number; y: number; h: number };
type Band = JourneyLink & { d: string; from: Placed; to: Placed; sy: number; t: number };
type Hover = { x: number; y: number; title: string; lines: string[] } | null;

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

export function Sankey({
  data,
  total,
  onSelect,
  selectable,
}: {
  data: Journeys;
  total: number;
  onSelect: (n: JourneyNode) => void;
  selectable: (n: JourneyNode) => boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(MIN_W);
  const [hover, setHover] = useState<Hover>(null);
  const [focus, setFocus] = useState<string | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(MIN_W, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { nodes, bands } = useMemo(() => layout(data, width), [data, width]);
  const related = useMemo(() => {
    if (!focus) return null;
    const s = new Set([focus]);
    for (const b of bands) if (b.source === focus || b.target === focus) s.add(b.source).add(b.target);
    return s;
  }, [focus, bands]);

  return (
    <div ref={box} className="relative w-full overflow-x-auto" onMouseLeave={() => (setHover(null), setFocus(null))}>
      <svg width={width} height={HEIGHT} role="img" aria-label="Visit journeys flow chart" className="block">
        {bands.map((b) => {
          const on = !related || (related.has(b.source) && related.has(b.target) && (b.source === focus || b.target === focus));
          return (
            <path
              key={b.source + b.target}
              d={b.d}
              fill={KIND_COLOR[b.from.kind]}
              opacity={on ? (focus ? 0.5 : 0.22) : 0.06}
              className="transition-opacity"
              onMouseMove={(e) =>
                setHover({
                  x: e.nativeEvent.offsetX,
                  y: e.nativeEvent.offsetY,
                  title: `${b.from.label} → ${b.to.label}`,
                  lines: [`${fmtInt(b.sessions)} visits`, `${fmtPct(b.sessions / b.from.sessions)} of “${truncate(b.from.label, 24)}”`],
                })
              }
              onMouseLeave={() => setHover(null)}
            />
          );
        })}
        {nodes.map((n) => {
          const last = n.column === data.columns - 1;
          const dim = related && !related.has(n.id);
          const canPick = selectable(n);
          return (
            <g
              key={n.id}
              opacity={dim ? 0.3 : 1}
              className={canPick ? "cursor-pointer" : undefined}
              tabIndex={canPick ? 0 : undefined}
              role={canPick ? "button" : undefined}
              aria-label={`${n.label}: ${fmtInt(n.sessions)} visits${canPick ? ". Explore from here" : ""}`}
              onClick={() => canPick && onSelect(n)}
              onKeyDown={(e) => canPick && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onSelect(n))}
              onMouseEnter={() => setFocus(n.id)}
              onMouseMove={(e) =>
                setHover({
                  x: e.nativeEvent.offsetX,
                  y: e.nativeEvent.offsetY,
                  title: n.label,
                  lines: [
                    `${fmtInt(n.sessions)} visits · ${fmtPct(n.sessions / total)} of all`,
                    ...(n.converted !== null ? [`${fmtPct(n.converted / n.sessions)} converted`] : []),
                    ...(canPick ? ["Click to explore from here"] : []),
                  ],
                })
              }
            >
              <rect x={n.x} y={n.y} width={NODE_W} height={Math.max(n.h, 2)} rx={3} fill={KIND_COLOR[n.kind]} />
              <text
                x={last ? n.x - 6 : n.x + NODE_W + 6}
                y={n.y + Math.max(n.h, 2) / 2}
                dy="0.32em"
                textAnchor={last ? "end" : "start"}
                className="fill-[var(--text)] text-[11.5px] font-medium"
                style={{ paintOrder: "stroke", stroke: "var(--surface)", strokeWidth: 3, strokeLinejoin: "round" }}
              >
                {truncate(n.label, 26)}
                <tspan className="fill-[var(--muted)] font-normal"> {fmtInt(n.sessions)}</tspan>
              </text>
            </g>
          );
        })}
      </svg>
      {hover && (
        <div
          className="pointer-events-none absolute z-10 max-w-64 rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-lg"
          style={{ left: Math.min(hover.x + 14, width - 260), top: hover.y + 14 }}
        >
          <p className="mb-0.5 font-semibold break-all">{hover.title}</p>
          {hover.lines.map((l) => (
            <p key={l} className="text-muted">
              {l}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function layout(data: Journeys, width: number): { nodes: Placed[]; bands: Band[] } {
  const cols = data.columns;
  const byCol: JourneyNode[][] = Array.from({ length: cols }, () => []);
  for (const n of data.nodes) byCol[n.column]?.push(n);
  for (const col of byCol) col.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.sessions - a.sessions);

  const maxTotal = Math.max(1, ...byCol.map((c) => c.reduce((s, n) => s + n.sessions, 0)));
  const maxCount = Math.max(1, ...byCol.map((c) => c.length));
  const scale = (HEIGHT - PAD_Y * 2 - GAP * (maxCount - 1)) / maxTotal;
  const step = cols > 1 ? (width - NODE_W - 2) / (cols - 1) : 0;

  const placed = new Map<string, Placed>();
  byCol.forEach((col, c) => {
    let y = PAD_Y;
    for (const n of col) {
      const h = n.sessions * scale;
      placed.set(n.id, { ...n, x: 1 + c * step, y, h });
      y += h + GAP;
    }
  });

  // Stack bands on each node: outgoing ordered by target position, incoming
  // by source position, so they don't cross at the node.
  const out = new Map<string, number>();
  const inn = new Map<string, number>();
  const links = data.links
    .filter((l) => placed.has(l.source) && placed.has(l.target))
    .sort((a, b) => placed.get(a.target)!.y - placed.get(b.target)!.y || placed.get(a.source)!.y - placed.get(b.source)!.y);
  const bands: Band[] = [];
  for (const l of links) {
    const from = placed.get(l.source)!;
    const to = placed.get(l.target)!;
    const t = l.sessions * scale;
    const sy = from.y + (out.get(from.id) ?? 0);
    out.set(from.id, (out.get(from.id) ?? 0) + t);
    bands.push({ ...l, from, to, d: "", sy, t });
  }
  bands.sort((a, b) => a.from.y - b.from.y || a.to.y - b.to.y);
  for (const b of bands) {
    const ty = b.to.y + (inn.get(b.to.id) ?? 0);
    inn.set(b.to.id, (inn.get(b.to.id) ?? 0) + b.t);
    const x0 = b.from.x + NODE_W;
    const x1 = b.to.x;
    const xm = (x0 + x1) / 2;
    b.d = `M${x0},${b.sy} C${xm},${b.sy} ${xm},${ty} ${x1},${ty} L${x1},${ty + b.t} C${xm},${ty + b.t} ${xm},${b.sy + b.t} ${x0},${b.sy + b.t} Z`;
  }
  return { nodes: [...placed.values()], bands };
}
