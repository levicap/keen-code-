"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DimIcon } from "@/components/dim-icon";
import { cx } from "@/components/ui";
import type { TimelineEvent } from "@/lib/people";

// VisitReplay plays one visit back from the events Keen already stores: the
// page in the address bar, how far down it was scrolled, events as they fired
// and the time between them. Nothing is recorded beyond the timeline; the page
// itself is a placeholder, never the visitor's screen.

type Step = { e: TimelineEvent; at: number; dwell: number; depth: number };
type Visit = { start: string; source: string; referrer: string; steps: Step[] };

const SPEEDS = [1, 2, 4] as const;
// Real gaps are compressed for playback: each step lasts between these bounds
// (at 1×), so a 20-minute read doesn't stall the replay.
const MIN_STEP = 900;
const MAX_STEP = 4500;

function visitsOf(events: TimelineEvent[]): Visit[] {
  const out: Visit[] = [];
  for (const e of events) {
    if (e.landing || out.length === 0) {
      out.push({ start: e.ts, source: e.source || "Direct", referrer: e.referrer || "", steps: [] });
    }
    const v = out[out.length - 1];
    v.steps.push({ e, at: new Date(e.ts).getTime() - new Date(v.start).getTime(), dwell: 0, depth: 0 });
  }
  for (const v of out) {
    let path = "";
    let depth = 0;
    v.steps.forEach((s, i) => {
      const next = v.steps[i + 1];
      s.dwell = next ? next.at - s.at : 0;
      if (s.e.name === "pageview" && s.e.path !== path) {
        path = s.e.path;
        depth = 0;
      }
      if (s.e.name === "$scroll") depth = Math.max(depth, Math.min(100, Number(s.e.props?.depth) || 0));
      s.depth = depth;
    });
  }
  return out;
}

const playMs = (s: Step) => Math.min(MAX_STEP, Math.max(MIN_STEP, s.dwell));

function duration(ms: number) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

function caption(e: TimelineEvent): string {
  if (e.name === "pageview") return `Opened ${e.path}`;
  if (e.name === "$scroll") return `Scrolled to ${e.props?.depth ?? "?"}% of the page`;
  if (e.name === "$purchase") return "Made a purchase";
  return `Triggered ${e.name}`;
}

export function VisitReplay({ events, timezone }: { events: TimelineEvent[]; timezone: string }) {
  const visits = useMemo(() => visitsOf(events), [events]);
  const [vi, setVi] = useState(visits.length - 1);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const visit = visits[Math.min(vi, visits.length - 1)];
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (!playing || !visit || step >= visit.steps.length - 1) return;
    timer.current = setTimeout(() => {
      setStep(step + 1);
      if (step + 1 >= visit.steps.length - 1) setPlaying(false);
    }, playMs(visit.steps[step]) / speed);
    return () => clearTimeout(timer.current);
  }, [playing, step, speed, visit]);

  if (!visit) return <p className="p-6 text-sm text-muted">Nothing to replay in this period.</p>;

  const cur = visit.steps[step];
  const page = [...visit.steps.slice(0, step + 1)].reverse().find((s) => s.e.name === "pageview")?.e.path ?? cur.e.path;
  const pages = visit.steps.filter((s) => s.e.name === "pageview").length;
  const total = visit.steps[visit.steps.length - 1].at;
  const pop = cur.e.name !== "pageview" && cur.e.name !== "$scroll" ? cur.e : null;
  const fmtStart = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: timezone });

  const choose = (i: number) => {
    setVi(i);
    setStep(0);
    setPlaying(false);
  };
  const toggle = () => {
    if (!playing && step >= visit.steps.length - 1) setStep(0);
    setPlaying((p) => !p);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {visits.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Visits">
          {visits.map((v, i) => (
            <button
              key={v.start}
              type="button"
              role="tab"
              aria-selected={i === vi}
              onClick={() => choose(i)}
              className={cx(
                "shrink-0 rounded-full border px-3 py-1 text-xs font-medium",
                i === vi ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:text-text",
              )}
            >
              {fmtStart.format(new Date(v.start))}
            </button>
          ))}
        </div>
      )}

      {/* The browser frame */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-surface-2/40">
        <div className="flex items-center gap-2 border-b border-border bg-surface px-3 py-2">
          <span className="flex gap-1.5" aria-hidden>
            <span className="size-2.5 rounded-full bg-border" />
            <span className="size-2.5 rounded-full bg-border" />
            <span className="size-2.5 rounded-full bg-border" />
          </span>
          <span className="min-w-0 flex-1 truncate rounded-lg bg-surface-2 px-3 py-1 font-mono text-xs" aria-live="polite">
            {page}
          </span>
          <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted">
            <DimIcon dim="source" value={visit.source} />
            {visit.referrer || visit.source}
          </span>
        </div>
        <div className="relative min-h-48 flex-1 overflow-hidden">
          {/* Placeholder page; the viewport slides down with the scroll depth. */}
          <div
            key={page}
            className="absolute inset-x-0 top-0 flex flex-col gap-3 px-8 py-6 transition-transform duration-700 ease-out motion-reduce:transition-none"
            style={{ transform: `translateY(-${cur.depth * 0.6}%)` }}
            aria-hidden
          >
            <div className="h-5 w-2/5 rounded bg-border" />
            <div className="h-3 w-4/5 rounded bg-border/70" />
            <div className="h-3 w-3/5 rounded bg-border/70" />
            <div className="my-2 h-28 rounded-xl bg-border/50" />
            {Array.from({ length: 14 }, (_, i) => (
              <div key={i} className="h-3 rounded bg-border/60" style={{ width: `${55 + ((i * 37) % 40)}%` }} />
            ))}
            <div className="my-2 h-28 rounded-xl bg-border/50" />
            {Array.from({ length: 10 }, (_, i) => (
              <div key={i} className="h-3 rounded bg-border/60" style={{ width: `${50 + ((i * 23) % 45)}%` }} />
            ))}
          </div>
          {/* Scrollbar showing how far down the page the visitor got */}
          <div className="absolute top-3 right-2 bottom-3 w-1.5 rounded-full bg-border/60" aria-hidden>
            <div
              className="absolute inset-x-0 h-1/4 rounded-full bg-series-1 transition-all duration-700 motion-reduce:transition-none"
              style={{ top: `${cur.depth * 0.75}%` }}
            />
          </div>
          {pop && (
            <div
              key={step}
              className="absolute right-6 bottom-6 left-6 mx-auto flex max-w-sm animate-[replay-pop_.35s_ease-out] motion-reduce:animate-none items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-sm shadow-lg"
            >
              <span className={cx("size-2.5 shrink-0 rounded-full", pop.name === "$purchase" ? "bg-good" : "bg-accent")} />
              <span className="min-w-0 flex-1 font-medium">{caption(pop)}</span>
            </div>
          )}
        </div>
      </div>

      {/* Caption and controls */}
      <p className="text-sm" aria-live="polite">
        <span className="font-medium">{caption(cur.e)}</span>
        {cur.dwell > 0 && <span className="text-muted"> · next step after {duration(cur.dwell)}</span>}
      </p>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? "Pause" : "Play"}
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-white hover:bg-accent-strong"
        >
          <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden>
            {playing ? <path d="M7 5h3v14H7zm7 0h3v14h-3z" /> : <path d="M8 5v14l11-7z" />}
          </svg>
        </button>
        <div className="relative flex h-9 flex-1 items-center">
          <div className="absolute inset-x-0 h-1 rounded-full bg-border" />
          <div className="absolute left-0 h-1 rounded-full bg-accent" style={{ width: `${(step / Math.max(1, visit.steps.length - 1)) * 100}%` }} />
          {visit.steps.map((s, i) => (
            <button
              key={i}
              type="button"
              onClick={() => {
                setStep(i);
                setPlaying(false);
              }}
              aria-label={`Step ${i + 1}: ${caption(s.e)}`}
              className="absolute -ml-2 flex size-4 items-center justify-center"
              style={{ left: `${(i / Math.max(1, visit.steps.length - 1)) * 100}%` }}
            >
              <span
                className={cx(
                  "rounded-full",
                  s.e.name === "pageview" ? "size-2.5" : "size-1.5",
                  i <= step ? (s.e.name === "$purchase" ? "bg-good" : "bg-accent") : "bg-muted/50",
                )}
              />
            </button>
          ))}
        </div>
        <div className="flex shrink-0 overflow-hidden rounded-lg border border-border text-xs" role="group" aria-label="Speed">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={speed === s}
              onClick={() => setSpeed(s)}
              className={cx("px-2 py-1 tabular-nums", speed === s ? "bg-surface-2 font-semibold text-text" : "text-muted hover:text-text")}
            >
              {s}×
            </button>
          ))}
        </div>
      </div>
      <p className="text-xs text-muted tabular-nums">
        {pages} {pages === 1 ? "page" : "pages"} · {visit.steps.length} steps · {duration(total)} on site · {duration(cur.at)} in
      </p>
    </div>
  );
}
