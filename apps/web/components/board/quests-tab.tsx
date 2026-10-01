"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Spinner, cx } from "@/components/ui";
import type { Site } from "@/lib/api";
import { QUEST_COPY, TRACKS, useMilestones, type Quest } from "@/lib/milestones";
import { fmtInt, fmtMoney, fmtPct } from "@/lib/stats";

const TRACK_COLOR: Record<string, string> = {
  setup: "var(--series-1)",
  growth: "var(--series-2)",
  revenue: "var(--series-3)",
};

function fmtValue(q: Quest, v: number, currency: string) {
  if (q.unit === "money") return fmtMoney(Math.round(v), currency);
  if (q.unit === "percent") return fmtPct(v);
  return fmtInt(Math.round(v));
}

// Ring shows how far along the quests are (or a single quest's progress).
export function ProgressRing({ value, size = 44, color = "var(--accent)", children }: { value: number; size?: number; color?: string; children?: React.ReactNode }) {
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={4} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={4}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.max(0, Math.min(1, value)))}
          className="transition-[stroke-dashoffset] duration-700"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center">{children}</span>
    </span>
  );
}

function Badge({ q, color }: { q: Quest; color: string }) {
  const earned = !!q.earned_at;
  const ratio = q.target ? q.progress / q.target : 0;
  if (earned)
    return (
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full text-white shadow-sm" style={{ background: color }}>
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" className="size-5">
          <path d="M5 12.5l4.2 4.2L19 7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  return (
    <ProgressRing value={q.unit === "done" ? 0 : ratio} color={color}>
      <span className="text-[10px] font-semibold text-muted tabular-nums">{q.unit === "done" ? "" : `${Math.min(99, Math.floor(ratio * 100))}%`}</span>
    </ProgressRing>
  );
}

export function QuestsTab({ site }: { site: Site }) {
  const m = useMilestones(site.id);
  if (m.isPending) return <Spinner />;
  if (m.error) return <p className="px-6 py-14 text-center text-sm text-muted">Couldn&rsquo;t load quests: {m.error.message}</p>;
  const { quests, level, done, total, currency } = m.data;
  const href = (key: string) => {
    if (key === "teammate") return `/app/orgs/${site.organization_id}/members`;
    const h = QUEST_COPY[key]?.href;
    return h ? `/app/sites/${site.id}${h}` : null;
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-4 rounded-2xl border border-border bg-surface-2/50 p-4">
        <ProgressRing value={done / total} size={56}>
          <span className="text-sm font-bold">{level}</span>
        </ProgressRing>
        <div className="min-w-0">
          <p className="font-semibold">Level {level}</p>
          <p className="text-sm text-muted">
            {done} of {total} quests done.{" "}
            {done < total ? "Each two quests earn a level." : "Every quest complete. Impressive!"}
          </p>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {TRACKS.map((t) => {
          const list = quests.filter((q) => q.track === t.id);
          const color = TRACK_COLOR[t.id];
          return (
            <section key={t.id} className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between px-1">
                <h3 className="text-sm font-semibold">{t.title}</h3>
                <span className="text-xs text-muted tabular-nums">
                  {list.filter((q) => q.earned_at).length}/{list.length}
                </span>
              </div>
              <ul className="flex flex-col gap-2">
                {list.map((q) => {
                  const copy = QUEST_COPY[q.key] ?? { title: q.key, how: "" };
                  const link = href(q.key);
                  return (
                    <li
                      key={q.key}
                      className={cx(
                        "flex items-center gap-3 rounded-xl border p-3",
                        q.earned_at ? "border-border bg-surface" : "border-border/60 bg-surface-2/40",
                      )}
                    >
                      <Badge q={q} color={color} />
                      <div className="min-w-0 flex-1">
                        <p className={cx("text-sm font-semibold", !q.earned_at && "text-text/80")}>{copy.title}</p>
                        <p className="text-xs text-muted">{copy.how}</p>
                        {!q.earned_at && q.unit !== "done" && (
                          <p className="mt-1 text-xs font-medium tabular-nums">
                            {fmtValue(q, q.progress, currency)} <span className="text-muted">/ {fmtValue(q, q.target, currency)}</span>
                          </p>
                        )}
                      </div>
                      {q.earned_at ? (
                        <span className="shrink-0 text-[11px] text-muted">
                          {new Date(q.earned_at).toLocaleDateString("en", { month: "short", day: "numeric" })}
                        </span>
                      ) : link ? (
                        <Link href={link} className="shrink-0 text-xs font-semibold text-accent hover:underline">
                          Do it →
                        </Link>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

// Badges this browser has already celebrated, per site, so each is
// celebrated once wherever it was first loaded (the projects page counts
// too). Without storage, fall back to the API's one-time "new" flag.
function seenKey(siteId: string) {
  return `keen-quests-seen:${siteId}`;
}
function readSeen(siteId: string): Set<string> | null {
  try {
    return new Set(JSON.parse(localStorage.getItem(seenKey(siteId)) ?? "[]") as string[]);
  } catch {
    return null;
  }
}
function writeSeen(siteId: string, keys: string[]) {
  try {
    localStorage.setItem(seenKey(siteId), JSON.stringify(keys));
  } catch {
    // Private mode or storage blocked: the toast just may repeat.
  }
}

// QuestToast celebrates badges earned since the last look, once.
export function QuestToast({ siteId }: { siteId: string }) {
  const m = useMilestones(siteId);
  const [shown, setShown] = useState<Quest[]>([]);
  useEffect(() => {
    const earned = (m.data?.quests ?? []).filter((q) => q.earned_at);
    const seen = readSeen(siteId);
    const fresh = seen ? earned.filter((q) => !seen.has(q.key)) : earned.filter((q) => q.new);
    if (seen && earned.length) writeSeen(siteId, earned.map((q) => q.key));
    if (fresh.length === 0) return;
    // A toast is an external effect of new data; show it after this render.
    const show = setTimeout(() => setShown(fresh), 0);
    const hide = setTimeout(() => setShown([]), 6000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [m.data, siteId]);
  if (shown.length === 0) return null;
  const first = QUEST_COPY[shown[0].key]?.title ?? shown[0].key;
  return (
    <div
      role="status"
      className="fixed right-5 bottom-24 z-[60] flex max-w-[calc(100vw-2.5rem)] items-center gap-3 overflow-hidden rounded-2xl border border-border bg-surface px-4 py-3 shadow-2xl"
    >
      <span aria-hidden className="quest-confetti pointer-events-none absolute inset-0">
        {Array.from({ length: 14 }, (_, i) => (
          <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 5) * 60}ms`, background: ["var(--series-1)", "var(--series-2)", "var(--series-3)"][i % 3] }} />
        ))}
      </span>
      <span className="relative flex size-9 items-center justify-center rounded-full bg-accent text-on-accent">
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" className="size-5">
          <path d="M5 12.5l4.2 4.2L19 7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <div className="relative">
        <p className="text-sm font-semibold">Quest complete: {first}</p>
        <p className="text-xs text-muted">
          {shown.length > 1 ? `+${shown.length - 1} more · ` : ""}Level {m.data?.level}
        </p>
      </div>
      <button type="button" aria-label="Dismiss" onClick={() => setShown([])} className="relative ml-1 text-muted hover:text-text">
        ✕
      </button>
    </div>
  );
}
