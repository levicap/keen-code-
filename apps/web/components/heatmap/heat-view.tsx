"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cx } from "@/components/ui";
import { useLiveFrame } from "@/lib/people";
import { fmtInt, type HeatDevice, type Heatmap } from "@/lib/stats";

// HeatView draws a page's heatmap over the live page (when the site can be
// framed) or an outline: clicks as a heat layer, or scroll reach as bands.

export const DEVICES: { id: HeatDevice; label: string; width: number }[] = [
  { id: "desktop", label: "Desktop", width: 1280 },
  { id: "tablet", label: "Tablet", width: 820 },
  { id: "mobile", label: "Mobile", width: 390 },
];
// Very long pages are cut here: the frame and the overlay would get huge.
const MAX_PAGE_H = 12_000;

export function HeatView({
  siteId,
  data,
  mode,
  fading,
}: {
  siteId: string;
  data: Heatmap;
  mode: "clicks" | "scroll";
  fading: boolean;
}) {
  const { domain, why } = useLiveFrame(siteId);
  const fallbackW = DEVICES.find((d) => d.id === data.device)!.width;
  const pageW = data.width || fallbackW;
  const pageH = Math.min(MAX_PAGE_H, Math.max(data.height || 0, 800));
  const box = useRef<HTMLDivElement>(null);
  const [boxW, setBoxW] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBoxW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Desktop pages shrink to fit; narrow layouts are shown at their own size.
  const scale = boxW ? Math.min(1, boxW / pageW) : 0;
  const w = pageW * scale;
  const h = pageH * scale;

  return (
    <div className={cx("flex flex-col gap-3.5 transition-opacity", fading && "opacity-60")}>
      <div
        ref={box}
        role="region"
        className="max-h-[75vh] overflow-y-auto rounded-[14px] bg-surface-2 p-3 sm:p-5"
        aria-label={`Page preview of ${data.page} with ${mode === "clicks" ? "click" : "scroll"} heatmap`}
      >
        {scale > 0 && (
          <div
            className="relative mx-auto overflow-hidden rounded-[10px] border border-border bg-surface"
            style={{ width: w, height: h }}
          >
            {domain ? (
              // Scripts are off: the page can't run, or count a visit, inside
              // the dashboard.
              <iframe
                key={`${domain}${data.page}${pageW}`}
                src={`https://${domain}${data.page}`}
                title={`Live page ${data.page}`}
                sandbox=""
                referrerPolicy="no-referrer"
                tabIndex={-1}
                className="pointer-events-none absolute top-0 left-0 origin-top-left border-0 bg-white"
                style={{ width: pageW, height: pageH, transform: `scale(${scale})` }}
              />
            ) : (
              <Outline />
            )}
            {mode === "clicks" ? <ClickLayer data={data} w={w} h={h} scale={scale} /> : <ScrollLayer scroll={data.scroll} h={h} />}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px] text-muted">
        <Legend mode={mode} />
        <p className="ml-auto">
          <span className="font-semibold text-text tabular-nums">{fmtInt(data.clicks)}</span> clicks from{" "}
          <span className="font-semibold text-text tabular-nums">{fmtInt(data.sessions)}</span> visits
        </p>
      </div>
      <div className="flex flex-col gap-1 text-xs leading-relaxed text-muted">
        {why && <p>{why}</p>}
        <p>
          {domain ? "The page is today’s version, loaded live. " : ""}Clicks are placed where they landed on a page about{" "}
          {fmtInt(pageW)} px wide; pages that change a lot with the window width line up best on one device type.
        </p>
        {data.hidden > 0 && mode === "clicks" && (
          <p>{fmtInt(data.hidden)} clicks are in spots used by too few visits to show (your minimum group size).</p>
        )}
        {data.height > MAX_PAGE_H && <p>Only the first {fmtInt(MAX_PAGE_H)} px of this page are shown.</p>}
      </div>
    </div>
  );
}

function Outline() {
  return (
    <div className="absolute inset-0 flex flex-col gap-6 bg-surface p-[4%]" aria-hidden>
      {Array.from({ length: 40 }, (_, i) =>
        i % 6 === 2 ? (
          <div key={i} className="h-40 shrink-0 rounded-xl bg-border/50" />
        ) : (
          <div key={i} className="h-4 shrink-0 rounded bg-border/60" style={{ width: `${45 + ((i * 37) % 50)}%` }} />
        ),
      )}
    </div>
  );
}

// Heat colours: transparent blue for a few clicks through to red for the most.
const STOPS: [number, [number, number, number]][] = [
  [0, [37, 99, 235]],
  [0.35, [6, 182, 212]],
  [0.55, [34, 197, 94]],
  [0.75, [234, 179, 8]],
  [1, [220, 38, 38]],
];

function colorAt(t: number): [number, number, number] {
  for (let i = 1; i < STOPS.length; i++) {
    const [p1, c1] = STOPS[i];
    const [p0, c0] = STOPS[i - 1];
    if (t <= p1) {
      const f = (t - p0) / (p1 - p0);
      return [0, 1, 2].map((k) => Math.round(c0[k] + (c1[k] - c0[k]) * f)) as [number, number, number];
    }
  }
  return STOPS[STOPS.length - 1][1];
}

function ClickLayer({ data, w, h, scale }: { data: Heatmap; w: number; h: number; scale: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const palette = useMemo(() => Array.from({ length: 256 }, (_, i) => colorAt(i / 255)), []);
  // Label the busiest spots, skipping any next to one already labelled.
  const top = useMemo(() => {
    const out: typeof data.cells = [];
    for (const c of [...data.cells].sort((a, b) => b.clicks - a.clicks)) {
      if (out.length === 5) break;
      if (out.every((o) => Math.abs(o.col - c.col) > 3 || Math.abs(o.row - c.row) > 3)) out.push(c);
    }
    return out;
  }, [data]);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const max = Math.max(1, ...data.cells.map((x) => x.clicks));
    const cellW = w / data.cols;
    const r = Math.max(14, cellW * 1.4);
    // 1. Draw intensity as stacked soft dots (alpha only).
    for (const cell of data.cells) {
      const x = (cell.col + 0.5) * cellW;
      const y = (cell.row + 0.5) * data.row_h * scale;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const a = 0.25 + 0.75 * (cell.clicks / max);
      g.addColorStop(0, `rgba(0,0,0,${a})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // 2. Colour each pixel by its intensity.
    const img = ctx.getImageData(0, 0, c.width, c.height);
    const px = img.data;
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3];
      if (!a) continue;
      const [cr, cg, cb] = palette[a];
      px[i] = cr;
      px[i + 1] = cg;
      px[i + 2] = cb;
      px[i + 3] = Math.min(220, 40 + a);
    }
    ctx.putImageData(img, 0, 0);
  }, [data, w, h, scale, palette]);

  return (
    <>
      <canvas ref={canvas} className="pointer-events-none absolute inset-0" style={{ width: w, height: h }} aria-hidden />
      {/* Hover targets for the busiest spots, with their counts */}
      {top.map((cell) => {
        const cellW = w / data.cols;
        return (
          <span
            key={`${cell.col}:${cell.row}`}
            title={`${fmtInt(cell.clicks)} clicks`}
            className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-surface/90 px-1.5 text-[10px] font-semibold tabular-nums shadow-sm"
            style={{ left: (cell.col + 0.5) * cellW, top: (cell.row + 0.5) * data.row_h * scale - 14 }}
          >
            {fmtInt(cell.clicks)}
          </span>
        );
      })}
    </>
  );
}

function ScrollLayer({ scroll, h }: { scroll: number[] | null; h: number }) {
  if (!scroll) {
    return (
      <div className="absolute inset-x-0 top-6 mx-auto w-fit rounded-xl border border-border bg-surface px-3 py-2 text-sm text-muted">
        Not enough visits to show scroll depth.
      </div>
    );
  }
  return (
    <div className="pointer-events-none absolute inset-0" aria-label="Share of visits reaching each part of the page">
      {scroll.slice(0, 10).map((_, i) => {
        // Band i covers i×10%–(i+1)×10% of the page; its share is the visits
        // that got at least to its end.
        const reach = scroll[i + 1] ?? 0;
        const [r, g, b] = colorAt(reach);
        return (
          <div
            key={i}
            className="absolute inset-x-0 flex items-start justify-end border-t border-white/40 pr-2"
            style={{ top: (i / 10) * h, height: h / 10, background: `rgba(${r},${g},${b},0.38)` }}
          >
            <span className="mt-1.5 rounded-md bg-surface/95 px-2 py-0.5 text-[11.5px] font-bold tabular-nums">
              {Math.round(reach * 100)}% reached {(i + 1) * 10}%
            </span>
          </div>
        );
      })}
    </div>
  );
}

function Legend({ mode }: { mode: "clicks" | "scroll" }) {
  return (
    <span className="flex items-center gap-2.5">
      {mode === "clicks" ? "Fewer clicks" : "Few visits"}
      <span
        className="h-2 w-28 rounded-full sm:w-40"
        style={{ background: `linear-gradient(to right, ${STOPS.map(([p, [r, g, b]]) => `rgb(${r},${g},${b}) ${p * 100}%`).join(",")})` }}
        aria-hidden
      />
      {mode === "clicks" ? "More clicks" : "Most visits"}
    </span>
  );
}
