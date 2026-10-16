"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fmtCompact, fmtInt } from "@/lib/stats";

export type SeriesPoint = { t: number; v: number | null };

const HEIGHT = 240;
const PAD = { top: 12, right: 12, bottom: 28, left: 56 };

// niceTicks returns ~4 round tick values from 0 to at least max.
function niceTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? rough;
  const ticks = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(Math.round(v * 1000) / 1000);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

function formatT(t: number, interval: "hour" | "day", tz: string, long = false) {
  const d = new Date(t * 1000);
  const opts: Intl.DateTimeFormatOptions =
    interval === "hour"
      ? { hour: "numeric", timeZone: tz, ...(long ? { weekday: "short", day: "numeric", month: "short" } : {}) }
      : { day: "numeric", month: "short", timeZone: tz, ...(long ? { weekday: "short", year: "numeric" } : {}) };
  return new Intl.DateTimeFormat("en", opts).format(d);
}

export function AreaChart({
  points,
  interval,
  timezone,
  label,
  format = fmtInt,
  formatTick = fmtCompact,
  color = "series-1",
}: {
  points: SeriesPoint[];
  interval: "hour" | "day";
  timezone: string;
  label: string;
  /** Formats values in the tooltip and table (default: integer). */
  format?: (v: number) => string;
  /** Formats y-axis ticks (default: compact integer). */
  formatTick?: (v: number) => string;
  /** Series colour: visitors are series-1 (blue), revenue series-3 (orange). */
  color?: "series-1" | "series-3";
}) {
  const stroke = `var(--${color})`;
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const innerW = width - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const max = Math.max(0, ...points.map((p) => p.v ?? 0));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1] || 1;
  const x = (i: number) => PAD.left + (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - (v / top) * innerH;

  // Split into segments at suppressed (null) points so gaps stay visible.
  const segments = useMemo(() => {
    const segs: { i: number; v: number }[][] = [];
    let cur: { i: number; v: number }[] = [];
    points.forEach((p, i) => {
      if (p.v === null) {
        if (cur.length) segs.push(cur);
        cur = [];
      } else cur.push({ i, v: p.v });
    });
    if (cur.length) segs.push(cur);
    return segs;
  }, [points]);

  const labelEvery = Math.max(1, Math.ceil(points.length / Math.floor(innerW / 70)));
  const nearest = (clientX: number) => {
    const rect = wrap.current!.getBoundingClientRect();
    const rel = clientX - rect.left - PAD.left;
    const i = Math.round((rel / innerW) * (points.length - 1));
    return Math.min(points.length - 1, Math.max(0, i));
  };
  const a = active !== null ? points[active] : null;

  return (
    <div ref={wrap} className="relative">
      <svg
        width={width}
        height={HEIGHT}
        role="img"
        aria-label={`${label} over time`}
        tabIndex={0}
        className="block touch-pan-y outline-none focus-visible:ring-2 focus-visible:ring-(--ring)"
        onPointerMove={(e) => setActive(nearest(e.clientX))}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive(points.length - 1)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setActive((i) => Math.max(0, (i ?? points.length) - 1));
          if (e.key === "ArrowRight") setActive((i) => Math.min(points.length - 1, (i ?? -1) + 1));
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeWidth={1} strokeDasharray="2 4" />
            <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted text-[11px] tabular-nums">
              {formatTick(t)}
            </text>
          </g>
        ))}
        <line
          x1={PAD.left}
          x2={width - PAD.right}
          y1={y(0)}
          y2={y(0)}
          stroke="var(--chart-axis)"
          strokeWidth={1}
        />
        {points.map((p, i) =>
          i % labelEvery === 0 ? (
            <text key={p.t} x={x(i)} y={HEIGHT - 8} textAnchor="middle" className="fill-muted text-[11px]">
              {formatT(p.t, interval, timezone)}
            </text>
          ) : null,
        )}
        {segments.map((seg, si) => {
          // A point with suppressed neighbours has no line to draw: show a marker.
          if (seg.length === 1) {
            return (
              <circle key={si} cx={x(seg[0].i)} cy={y(seg[0].v)} r={4} fill={stroke} stroke="var(--surface)" strokeWidth={2} />
            );
          }
          const line = seg.map((p, j) => `${j ? "L" : "M"}${x(p.i)},${y(p.v)}`).join("");
          const area = `${line}L${x(seg[seg.length - 1].i)},${y(0)}L${x(seg[0].i)},${y(0)}Z`;
          return (
            <g key={si}>
              <path d={area} fill={stroke} opacity={0.1} />
              <path d={line} fill="none" stroke={stroke} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
            </g>
          );
        })}
        {a && active !== null && (
          <g>
            <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={y(0)} stroke="var(--chart-axis)" strokeWidth={1} />
            {a.v !== null && (
              <circle cx={x(active)} cy={y(a.v)} r={4} fill={stroke} stroke="var(--surface)" strokeWidth={2} />
            )}
          </g>
        )}
      </svg>
      {a && active !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 rounded-xl border border-border bg-surface px-3 py-2 text-xs shadow-[0_8px_24px_-12px_rgba(0,0,0,0.2)]"
          style={{
            left: Math.min(Math.max(x(active) - 70, 0), width - 150),
          }}
        >
          <div className="text-sm font-semibold tabular-nums">{a.v === null ? "Not enough data" : format(a.v)}</div>
          <div className="flex items-center gap-1.5 text-muted">
            <span className={`inline-block h-0.5 w-3 rounded ${color === "series-3" ? "bg-series-3" : "bg-series-1"}`} aria-hidden />
            {label} · {formatT(a.t, interval, timezone, true)}
          </div>
        </div>
      )}
      <details className="mt-3 text-xs text-muted">
        <summary className="cursor-pointer select-none">View as table</summary>
        <div className="mt-2 max-h-60 overflow-y-auto">
          <table className="w-full text-left">
            <thead>
              <tr>
                <th className="py-1 font-medium">{interval === "hour" ? "Hour" : "Day"}</th>
                <th className="py-1 text-right font-medium">{label}</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {points.map((p) => (
                <tr key={p.t} className="border-t border-border">
                  <td className="py-1">{formatT(p.t, interval, timezone, true)}</td>
                  <td className="py-1 text-right text-text">{p.v === null ? "Not enough data" : format(p.v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
