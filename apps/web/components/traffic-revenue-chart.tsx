"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { fmtCompact, fmtInt, fmtMoney, fmtMoneyTick, type Interval } from "@/lib/stats";
import { alignPeriodPoints, periodBucketLabel } from "@/lib/comparison";

type Point = { t: number; v: number | null };
type XY = { x: number; y: number };

const PAD = { top: 16, left: 44 };
const PLOT_H_WIDE = 320;
const AXIS_H = 28; // x-axis labels

export function niceTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / 3;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? rough;
  const ticks = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(Math.round(v * 1000) / 1000);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

// niceStep rounds a step size up to 1, 2, 2.5 or 5 × a power of ten.
function niceStep(rough: number): number {
  const pow = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? rough;
}

function formatT(t: number, interval: Interval, tz: string, long = false) {
  const opts: Intl.DateTimeFormatOptions =
    interval === "hour"
      ? { hour: "numeric", timeZone: tz, ...(long ? { weekday: "short", day: "numeric", month: "short" } : {}) }
      : interval === "month"
        ? { month: "short", year: long ? "numeric" : "2-digit", timeZone: tz }
        : { day: "numeric", month: "short", timeZone: tz, ...(long ? { weekday: "short", year: "numeric" } : {}) };
  const s = new Intl.DateTimeFormat("en", opts).format(new Date(t * 1000));
  return interval === "week" && long ? `Week of ${s}` : s;
}

// monotonePath draws a smooth curve through the points without overshooting
// them (Fritsch–Carlson monotone cubic), so peaks and dips stay truthful.
export function monotonePath(p: XY[]): string {
  if (p.length < 2) return "";
  if (p.length === 2) return `M${p[0].x},${p[0].y}L${p[1].x},${p[1].y}`;
  const n = p.length;
  const d: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1].y - p[i].y) / (p[i + 1].x - p[i].x));
  m.push(d[0]);
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  m.push(d[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  let path = `M${p[0].x},${p[0].y}`;
  for (let i = 0; i < n - 1; i++) {
    const dx = (p[i + 1].x - p[i].x) / 3;
    path += `C${p[i].x + dx},${p[i].y + m[i] * dx} ${p[i + 1].x - dx},${p[i + 1].y - m[i + 1] * dx} ${p[i + 1].x},${p[i + 1].y}`;
  }
  return path;
}

// TrafficRevenueChart shows unique visitors as a smooth area and, when revenue
// is available, revenue as bars behind it. The two measures have separate,
// labelled scales: visitors on the left axis, revenue (in currency) on the right.
// A comparison period's visitors, aligned bucket by bucket, are a dashed line.
export function TrafficRevenueChart({
  visitors,
  revenue,
  compare = null,
  compareLabel = "Previous period",
  primaryLabel = "Selected period",
  currency,
  interval,
  timezone,
}: {
  visitors: Point[];
  revenue: Point[] | null; // null: visitors only
  compare?: Point[] | null;
  compareLabel?: string;
  primaryLabel?: string;
  currency: string;
  interval: Interval;
  timezone: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const gradient = useId().replace(/:/g, "");
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const revByT = useMemo(() => new Map((revenue ?? []).map((p) => [p.t, p.v])), [revenue]);
  // Days without payments are 0; suppressed days (too few customers) stay null.
  const rev = revenue ? visitors.map((p) => (revByT.has(p.t) ? (revByT.get(p.t) ?? null) : 0)) : null;
  const padR = rev ? 60 : 16; // room for the revenue axis
  // Narrow screens get a shorter plot so the chart isn't taller than wide.
  const PLOT_H = width < 500 ? 200 : PLOT_H_WIDE;
  const height = PAD.top + PLOT_H + AXIS_H;
  const innerW = width - PAD.left - padR;
  const aligned = alignPeriodPoints(visitors, compare ?? []);
  const n = aligned.length;
  const x = (i: number) => PAD.left + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);

  const cmp = compare ? aligned.map((p) => p.comparison?.v ?? null) : null;
  const vTicks = niceTicks(Math.max(0, ...visitors.map((p) => p.v ?? 0), ...(cmp ?? []).map((v) => v ?? 0)));
  const vTop = vTicks[vTicks.length - 1] || 1;
  const vy = (v: number) => PAD.top + PLOT_H - (v / vTop) * PLOT_H;

  // Revenue gets its own ticks, aligned to the same gridlines as visitors.
  const revMax = rev ? Math.max(0, ...rev.map((v) => v ?? 0)) : 0;
  const k = Math.max(1, vTicks.length - 1);
  const rTop = (revMax > 0 ? niceStep(revMax / k) : 1) * k;
  const rTicks = vTicks.map((_, i) => (rTop / k) * i);
  const ry = (v: number) => PAD.top + PLOT_H - (v / rTop) * PLOT_H;
  const slot = n > 1 ? innerW / (n - 1) : innerW;
  const barW = Math.max(2, Math.min(14, slot * 0.5));

  // Continuous runs of non-suppressed points; gaps stay visible.
  const segments = useMemo(() => {
    const segs: { i: number; v: number }[][] = [];
    let cur: { i: number; v: number }[] = [];
    visitors.forEach((p, i) => {
      if (p.v === null) {
        if (cur.length) segs.push(cur);
        cur = [];
      } else cur.push({ i, v: p.v });
    });
    if (cur.length) segs.push(cur);
    return segs;
  }, [visitors]);
  // The comparison line, with the same gaps for hidden points.
  const cmpSegments = useMemo(() => {
    const segs: { i: number; v: number }[][] = [];
    let cur: { i: number; v: number }[] = [];
    (cmp ?? []).forEach((v, i) => {
      if (v === null) {
        if (cur.length) segs.push(cur);
        cur = [];
      } else cur.push({ i, v });
    });
    if (cur.length) segs.push(cur);
    return segs;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compare, visitors.length]);

  const labelEvery = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(innerW / 80))));
  const axisInterval = interval === "hour" && n > 48 ? "day" : interval;
  const nearest = (clientX: number) => {
    const rect = wrap.current!.getBoundingClientRect();
    const i = Math.round(((clientX - rect.left - PAD.left) / innerW) * (n - 1));
    return Math.max(0, Math.min(n - 1, i));
  };
  const a = active !== null ? visitors[active] : null;
  const b = active !== null ? compare?.[active] : null;
  const lastIdx = [...visitors].reverse().findIndex((p) => p.v !== null);
  const last = lastIdx === -1 ? null : visitors.length - 1 - lastIdx;
  const money = (v: number) => fmtMoney(v, currency);

  return (
    <div ref={wrap} className="relative select-none">
      {compare && <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted" aria-label="Chart legend">
        <span className="inline-flex items-center gap-2"><span aria-hidden className="w-4 border-t-2 border-series-1" />Period A: {primaryLabel}</span>
        <span className="inline-flex items-center gap-2"><span aria-hidden className="w-4 border-t-2 border-dashed border-series-2" />Period B: {compareLabel}</span>
        <span className="w-full">Aligned from the start of each period; extra dates remain visible.</span>
      </div>}
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={compare ? "Unique visitors: Period A compared with Period B" : rev ? "Unique visitors and revenue over time" : "Unique visitors over time"}
        tabIndex={0}
        className="block touch-pan-y outline-none focus-visible:ring-2 focus-visible:ring-(--ring)"
        onPointerMove={(e) => setActive(nearest(e.clientX))}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive(Math.max(0, n - 1))}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") { e.preventDefault(); setActive((i) => Math.max(0, (i ?? n) - 1)); }
          if (e.key === "ArrowRight") { e.preventDefault(); setActive((i) => Math.max(0, Math.min(n - 1, (i ?? -1) + 1))); }
        }}
      >
        <defs>
          <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--series-1)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--series-1)" stopOpacity={0} />
          </linearGradient>
        </defs>

        {/* Visitors: faint grid, labels on the left, no frame */}
        {vTicks.map((t) => (
          <g key={t}>
            {t > 0 && (
              <line x1={PAD.left} x2={width - padR} y1={vy(t)} y2={vy(t)} stroke="var(--chart-grid)" strokeDasharray="2 4" />
            )}
            <text x={PAD.left - 10} y={vy(t)} dy="0.32em" textAnchor="end" className="fill-muted text-[11px] tabular-nums">
              {fmtCompact(t)}
            </text>
          </g>
        ))}
        <line x1={PAD.left} x2={width - padR} y1={vy(0)} y2={vy(0)} stroke="var(--chart-grid)" />

        {/* Layering: visitor area, then revenue bars, then the visitor line on top */}
        {segments.map((seg, si) => {
          if (seg.length < 2) return null;
          const pts = seg.map((p) => ({ x: x(p.i), y: vy(p.v) }));
          const area = `${monotonePath(pts)}L${pts[pts.length - 1].x},${vy(0)}L${pts[0].x},${vy(0)}Z`;
          return <path key={si} d={area} fill={`url(#${gradient})`} />;
        })}

        {/* Revenue bars (right axis, in currency) */}
        {rev && (
          <g>
            {rTicks.map((t, i) => (
              <text key={i} x={width - padR + 10} y={ry(t)} dy="0.32em" className="fill-series-3 text-[11px] tabular-nums">
                {fmtMoneyTick(t, currency)}
              </text>
            ))}
            {rev.map((v, i) => {
              if (!v || v <= 0) return null;
              const base = ry(0);
              const h = Math.max(2, base - ry(v));
              const r = Math.min(4, barW / 2, h);
              const bx = x(i) - barW / 2;
              const d = `M${bx},${base}V${base - h + r}Q${bx},${base - h} ${bx + r},${base - h}H${bx + barW - r}Q${bx + barW},${base - h} ${bx + barW},${base - h + r}V${base}Z`;
              return (
                <path
                  key={i}
                  d={d}
                  fill="var(--series-3)"
                  opacity={active === null ? 0.7 : active === i ? 0.95 : 0.3}
                  className="transition-opacity duration-150"
                />
              );
            })}
          </g>
        )}

        {cmpSegments.map((seg, si) =>
          seg.length === 1 ? <circle key={`c${si}`} cx={x(seg[0].i)} cy={vy(seg[0].v)} r={3.5} fill="var(--surface)" stroke="var(--series-2)" strokeWidth={2} /> : (
            <path
              key={`c${si}`}
              d={monotonePath(seg.map((p) => ({ x: x(p.i), y: vy(p.v) })))}
              fill="none"
              stroke="var(--series-2)"
              strokeWidth={1.75}
              strokeDasharray="5 5"
              strokeLinecap="round"
            />
          ),
        )}

        {segments.map((seg, si) => {
          if (seg.length === 1) {
            return <circle key={si} cx={x(seg[0].i)} cy={vy(seg[0].v)} r={3.5} fill="var(--series-1)" />;
          }
          const pts = seg.map((p) => ({ x: x(p.i), y: vy(p.v) }));
          const line = monotonePath(pts);
          return (
            <g key={si}>
              <path
                d={line}
                fill="none"
                stroke="var(--series-1)"
                strokeWidth={2.25}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </g>
          );
        })}

        {/* Latest value: dot with a soft halo */}
        {last !== null && active === null && visitors[last].v !== null && (
          <g>
            <circle cx={x(last)} cy={vy(visitors[last].v!)} r={9} fill="var(--series-1)" opacity={0.18} />
            <circle
              cx={x(last)}
              cy={vy(visitors[last].v!)}
              r={4}
              fill="var(--series-1)"
              stroke="var(--surface)"
              strokeWidth={2}
            />
          </g>
        )}

        {/* Shared time axis */}
        {aligned.map((p, i) =>
          i % labelEvery === 0 ? (
            <text key={i} x={x(i)} y={height - 8} textAnchor="middle" className="fill-muted text-[11px]">
              {compare ? periodBucketLabel(interval, i) : formatT(p.primary!.t, axisInterval, timezone)}
            </text>
          ) : null,
        )}

        {(a || b) && active !== null && (
          <g>
            <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={vy(0)} stroke="var(--chart-axis)" strokeDasharray="3 3" />
            {a && a.v !== null && (
              <>
                <circle cx={x(active)} cy={vy(a.v)} r={9} fill="var(--series-1)" opacity={0.18} />
                <circle cx={x(active)} cy={vy(a.v)} r={4.5} fill="var(--series-1)" stroke="var(--surface)" strokeWidth={2} />
              </>
            )}
            {b && b.v !== null && <circle cx={x(active)} cy={vy(b.v)} r={4.5} fill="var(--surface)" stroke="var(--series-2)" strokeWidth={2} />}
          </g>
        )}
      </svg>
      {compare && !compare.some((p) => p.v !== null) && <p className="mt-2 text-xs text-muted">Period B has no reportable chart data for this range. Empty or privacy-hidden buckets are not drawn as zero.</p>}

      {(a || b) && active !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 min-w-44 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-xs shadow-[0_8px_24px_-12px_rgba(0,0,0,0.2)]"
          style={{ left: Math.min(Math.max(x(active) + 14, 0), width - 190) }}
        >
          <div className="mb-1.5 font-medium text-muted">{a ? formatT(a.t, interval, timezone, true) : "Outside Period A"}</div>
          <div className="flex items-center justify-between gap-6">
            <span className="flex items-center gap-2">
              <span aria-hidden className="inline-block h-0.5 w-3 rounded bg-series-1" />
              {compare ? "A: Visitors" : "Visitors"}
            </span>
            <span className="text-sm font-semibold tabular-nums">{!a ? "Outside period" : a.v === null ? "Not enough data" : fmtInt(a.v)}</span>
          </div>
          {cmp && (
            <div className="mt-1 flex items-center justify-between gap-6">
              <span className="flex items-center gap-2">
                <span aria-hidden className="inline-block w-3 border-t-2 border-dashed border-series-2" />
                B: {b ? formatT(b.t, interval, timezone, true) : "Outside period"}
              </span>
              <span className="text-sm font-semibold tabular-nums">
                {!b ? "Outside period" : b.v === null ? "Not enough data" : fmtInt(b.v)}
                {a && b && cmp[active] !== null && a.v !== null && cmp[active]! > 0 && (
                  <span className={a.v >= cmp[active]! ? "ml-1.5 text-good" : "ml-1.5 text-danger"}>
                    {a.v >= cmp[active]! ? "+" : "−"}
                    {Math.round((Math.abs(a.v - cmp[active]!) / cmp[active]!) * 100)}%
                  </span>
                )}
              </span>
            </div>
          )}
          {rev && (
            <div className="mt-1 flex items-center justify-between gap-6">
              <span className="flex items-center gap-2">
                <span aria-hidden className="inline-block size-2.5 rounded-sm bg-series-3" />
                Revenue
              </span>
              <span className="text-sm font-semibold tabular-nums">
                {rev[active] === undefined ? "Outside period" : rev[active] === null ? "Not enough data" : money(rev[active])}
              </span>
            </div>
          )}
        </div>
      )}

      <details className="mt-3 text-xs text-muted">
        <summary className="cursor-pointer select-none">View as table</summary>
        <div className="mt-2 max-h-60 overflow-y-auto">
          <table className="w-full text-left">
            <thead>
              <tr>
                <th className="py-1 font-medium">{compare ? "Period A date" : { hour: "Hour", day: "Day", week: "Week", month: "Month" }[interval]}</th>
                <th className="py-1 text-right font-medium">Visitors</th>
                {cmp && <><th className="py-1 pl-3 font-medium">Period B date</th><th className="py-1 text-right font-medium">B: Visitors</th></>}
                {rev && <th className="py-1 text-right font-medium">Revenue</th>}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {aligned.map((p, i) => (
                <tr key={i} className="border-t border-border">
                  <td className="py-1">{p.primary ? formatT(p.primary.t, interval, timezone, true) : "Outside period"}</td>
                  <td className="py-1 text-right text-text">{!p.primary ? "Outside period" : p.primary.v === null ? "Not enough data" : fmtInt(p.primary.v)}</td>
                  {cmp && <><td className="py-1 pl-3">{p.comparison ? formatT(p.comparison.t, interval, timezone, true) : "Outside period"}</td><td className="py-1 text-right text-text">{!p.comparison ? "Outside period" : p.comparison.v === null ? "Not enough data" : fmtInt(p.comparison.v)}</td></>}
                  {rev && <td className="py-1 text-right text-text">{rev[i] === undefined ? "Outside period" : rev[i] === null ? "Not enough data" : money(rev[i])}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
