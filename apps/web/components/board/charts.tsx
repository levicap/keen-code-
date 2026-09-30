"use client";

import { useEffect, useRef, useState } from "react";
import { monotonePath, niceTicks } from "@/components/traffic-revenue-chart";
import { cx } from "@/components/ui";
import { fmtCompact, fmtInt, fmtPct, type FunnelStep } from "@/lib/stats";
import type { GoalSeries } from "@/lib/people";

// useWidth tracks an element's width, for charts drawn in pixels.
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

// Categorical colours in fixed order for the leading goals; the rest are
// context lines. Colour follows the goal (its rank in the full list), not
// the filtered view.
export const GOAL_COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)"];

const PLOT_H = 260;
const PAD = { top: 12, left: 40, right: 8, bottom: 26 };

// GoalLinesChart draws one smooth line per goal: daily visitors who reached
// it. The highlighted goal is drawn on top, thicker, with the rest faded.
export function GoalLinesChart({
  goals,
  colorOf,
  highlight,
  timezone,
}: {
  goals: GoalSeries[];
  colorOf: (id: string) => string | null;
  highlight: string | null;
  timezone: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const points = goals[0]?.points ?? [];
  const max = Math.max(1, ...goals.flatMap((g) => g.points.map((p) => p.visitors ?? 0)));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const x = (i: number) => PAD.left + (points.length <= 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
  const y = (v: number) => PAD.top + PLOT_H - (v / top) * PLOT_H;
  const labelEvery = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(plotW / 70))));
  const fmtDay = (t: number) =>
    new Intl.DateTimeFormat("en", { day: "2-digit", month: "short", timeZone: timezone }).format(new Date(t * 1000));

  // Context lines first, coloured ones next, the highlighted one last.
  const order = [...goals].sort((a, b) => rank(a) - rank(b));
  function rank(g: GoalSeries) {
    if (g.id === highlight) return 2;
    return colorOf(g.id) ? 1 : 0;
  }

  return (
    <div ref={ref} className="relative w-full select-none" style={{ height: PLOT_H + PAD.top + PAD.bottom }}>
      {width > 0 && (
        <svg width={width} height={PLOT_H + PAD.top + PAD.bottom} role="img" aria-label="Daily visitors who reached each goal">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeDasharray={t ? "3 4" : undefined} />
              <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" className="fill-muted text-[11px]">
                {fmtCompact(t)}
              </text>
            </g>
          ))}
          {points.map((p, i) =>
            i % labelEvery === 0 ? (
              <text key={p.t} x={x(i)} y={PAD.top + PLOT_H + 18} textAnchor="middle" className="fill-muted text-[11px]">
                {fmtDay(p.t)}
              </text>
            ) : null,
          )}
          {order.map((g) => {
            // A highlighted goal keeps its colour (accent if it has none) and
            // gets thicker while the others fade.
            const color = colorOf(g.id) ?? (g.id === highlight ? "var(--accent)" : "var(--muted)");
            const faded = highlight !== null && g.id !== highlight;
            const pts = g.points.map((p, i) => ({ x: x(i), y: y(p.visitors ?? 0) }));
            return (
              <path
                key={g.id}
                d={monotonePath(pts)}
                fill="none"
                stroke={color}
                strokeWidth={g.id === highlight ? 2.5 : colorOf(g.id) ? 2 : 1.25}
                strokeOpacity={faded ? 0.25 : colorOf(g.id) || g.id === highlight ? 1 : 0.45}
                strokeLinecap="round"
              />
            );
          })}
          {hover !== null && points[hover] && (
            <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + PLOT_H} stroke="var(--muted)" strokeOpacity={0.5} />
          )}
          <rect
            x={PAD.left}
            y={PAD.top}
            width={plotW}
            height={PLOT_H}
            fill="transparent"
            onMouseLeave={() => setHover(null)}
            onMouseMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const i = points.length <= 1 ? 0 : Math.round(((e.clientX - r.left) / r.width) * (points.length - 1));
              setHover(Math.max(0, Math.min(points.length - 1, i)));
            }}
          />
        </svg>
      )}
      {hover !== null && points[hover] && (
        <div
          className="pointer-events-none absolute top-2 z-10 min-w-40 rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-lg"
          style={x(hover) > width / 2 ? { right: width - x(hover) + 10 } : { left: x(hover) + 10 }}
        >
          <p className="mb-1 font-semibold">{fmtDay(points[hover].t)}</p>
          {[...goals]
            .map((g) => ({ g, v: g.points[hover]?.visitors }))
            .filter((r) => r.v)
            .sort((a, b) => (b.v ?? 0) - (a.v ?? 0))
            .slice(0, 6)
            .map(({ g, v }) => (
              <p key={g.id} className="flex items-center justify-between gap-4">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span
                    aria-hidden
                    className="h-0.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: colorOf(g.id) ?? (g.id === highlight ? "var(--accent)" : "var(--muted)") }}
                  />
                  <span className="truncate">{g.name}</span>
                </span>
                <span className="font-semibold tabular-nums">{fmtInt(v ?? 0)}</span>
              </p>
            ))}
        </div>
      )}
    </div>
  );
}

const FLOW_H = 300;

// FunnelFlow draws a funnel as a flowing band: each step's height is its
// visitors, with the drop between steps labelled.
export function FunnelFlow({ steps }: { steps: FunnelStep[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const n = steps.length;
  const first = steps[0]?.visitors ?? 0;
  const colW = n ? width / n : 0;
  const h = (v: number | null) => (first > 0 && v !== null ? Math.max(6, (v / first) * (FLOW_H - 20)) : 6);
  const mid = FLOW_H / 2;

  // Band outline: flat across each column, easing into the next column's
  // height over the last part of the column. The bottom mirrors the top.
  const half = steps.map((s) => h(s.visitors) / 2);
  const ease = colW * 0.35;
  let topPath = n ? `M0,${mid - half[0]}` : "";
  let bottomPath = n ? `L${width},${mid + half[n - 1]}` : "";
  for (let i = 0; i < n; i++) {
    const end = (i + 1) * colW;
    if (i === n - 1) {
      topPath += `L${width},${mid - half[i]}`;
      continue;
    }
    const a = half[i];
    const b = half[i + 1];
    topPath += `L${end - ease},${mid - a}C${end - ease / 2},${mid - a} ${end - ease / 2},${mid - b} ${end},${mid - b}`;
  }
  for (let i = n - 1; i > 0; i--) {
    const start = i * colW;
    const a = half[i - 1];
    const b = half[i];
    bottomPath += `L${start},${mid + b}C${start - ease / 2},${mid + b} ${start - ease / 2},${mid + a} ${start - ease},${mid + a}`;
  }
  const path = n ? `${topPath}${bottomPath}L0,${mid + half[0]}Z` : "";

  return (
    <div ref={ref} className="w-full">
      <div className="relative" style={{ height: FLOW_H }}>
        {width > 0 && n > 0 && (
          <svg width={width} height={FLOW_H} aria-hidden>
            <defs>
              <linearGradient id="funnel-flow" x1="0" x2="1" y1="0" y2="0">
                <stop offset="0" stopColor="var(--series-1)" stopOpacity={0.55} />
                <stop offset="1" stopColor="var(--series-1)" stopOpacity={0.95} />
              </linearGradient>
            </defs>
            {steps.map((_, i) =>
              i > 0 ? <line key={i} x1={i * colW} x2={i * colW} y1={0} y2={FLOW_H} stroke="var(--border)" /> : null,
            )}
            <path d={path} fill="url(#funnel-flow)" />
          </svg>
        )}
        {steps.map((s, i) =>
          i > 0 && s.step_rate !== null ? (
            <span
              key={i}
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-surface/90 px-2 py-0.5 text-[11px] font-semibold text-muted shadow-sm ring-1 ring-border tabular-nums"
              style={{ left: i * colW, top: mid }}
            >
              −{fmtPct(1 - s.step_rate)} →
            </span>
          ) : null,
        )}
      </div>
      <div className="grid pt-3" style={{ gridTemplateColumns: `repeat(${Math.max(n, 1)}, minmax(0, 1fr))` }}>
        {steps.map((s, i) => (
          <div key={i} className={cx("min-w-0 pr-3", i > 0 && "border-l border-border pl-3")}>
            <p className="text-sm font-semibold tabular-nums">
              {s.visitors === null ? "Not enough data" : `${fmtCompact(s.visitors)} visitors`}
            </p>
            <p className="truncate text-sm text-muted" title={s.name}>
              {s.name}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
