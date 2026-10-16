"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { BadgeMedal } from "@/components/badges/badge";
import { ProgressRing, fmtQuestValue } from "@/components/board/quests-tab";
import { Alert, Card, Segmented, Spinner, cx } from "@/components/ui";
import { QUEST_COPY, TRACKS, useMilestones, type Quest } from "@/lib/milestones";
import { useSite } from "@/lib/queries";

type Show = "all" | "earned" | "locked";

const SHOW = [
  { value: "all", label: "All" },
  { value: "earned", label: "Earned" },
  { value: "locked", label: "Locked" },
] as const;

const ratioOf = (q: Quest) => (q.target ? Math.min(1, q.progress / q.target) : 0);

// Every Milestone Quest badge for the site: unlocked ones in colour with the
// day they were earned, locked ones in grey with how to earn them.
export default function BadgesPage() {
  const { siteId } = useParams<{ siteId: string }>();
  const site = useSite(siteId).data;
  const m = useMilestones(siteId);
  const [show, setShow] = useState<Show>("all");

  if (m.isPending) return <Spinner />;
  if (m.error) return <Alert>{m.error.message}</Alert>;
  const { quests, level, done, total, currency } = m.data;
  const href = (key: string) => {
    if (key === "teammate") return site ? `/app/orgs/${site.organization_id}/members` : null;
    const h = QUEST_COPY[key]?.href;
    return h ? `/app/sites/${siteId}${h}` : null;
  };
  // The locked quest with measurable progress that is closest to done.
  const next = quests
    .filter((q) => !q.earned_at && q.unit !== "done" && q.target > 0)
    .sort((a, b) => ratioOf(b) - ratioOf(a))[0];
  const visible = (q: Quest) => show === "all" || (show === "earned" ? !!q.earned_at : !q.earned_at);

  return (
    <div className="mx-auto flex max-w-[1100px] flex-col gap-5">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex min-w-0 flex-[1_1_320px] items-center gap-4">
          <ProgressRing value={total ? done / total : 0} size={56}>
            <span className="text-[15px] font-bold">{level}</span>
          </ProgressRing>
          <div className="min-w-0">
            <h1 className="text-[28px] font-bold tracking-[-0.02em]">Badges</h1>
            <p className="mt-1 text-[14.5px] text-muted">
              Level {level} · {done} of {total} unlocked. Complete a quest to unlock its badge; every two badges earn a level.
            </p>
          </div>
        </div>
        <Segmented label="Show" value={show} onChange={setShow} options={SHOW} />
      </div>

      {next && (
        <Card className="flex flex-wrap items-center gap-[18px] p-5">
          <BadgeMedal questKey={next.key} track={next.track} earned={false} size={56} className="shrink-0" />
          <div className="min-w-0 flex-[1_1_280px]">
            <p className="text-xs tracking-[0.05em] text-muted uppercase">Next up</p>
            <p className="mt-0.5 mb-2 text-[17px] font-bold">{QUEST_COPY[next.key]?.title ?? next.key}</p>
            <div className="h-2.5 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full bg-accent" style={{ width: `${ratioOf(next) * 100}%` }} />
            </div>
            <p className="mt-1.5 text-[13px] text-muted tabular-nums">
              {fmtQuestValue(next, next.progress, currency)} of {fmtQuestValue(next, next.target, currency)}
              {QUEST_COPY[next.key]?.how && <> · {QUEST_COPY[next.key].how}</>}
            </p>
          </div>
        </Card>
      )}

      {TRACKS.map((t) => {
        const list = quests.filter((q) => q.track === t.id);
        const unlocked = list.filter((q) => q.earned_at).length;
        const shown = list.filter(visible);
        if (shown.length === 0) return null;
        return (
          <section key={t.id} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-1">
              <h2 className="text-[16px] font-semibold">
                {t.title} <span className="text-sm font-normal text-muted">· {t.blurb}</span>
              </h2>
              <span className="text-sm text-muted tabular-nums">
                {unlocked}/{list.length}
              </span>
            </div>
            <ul className="grid grid-cols-2 gap-3.5 sm:grid-cols-[repeat(auto-fill,minmax(200px,1fr))]">
              {shown.map((q) => {
                const copy = QUEST_COPY[q.key] ?? { title: q.key, how: "" };
                const earned = !!q.earned_at;
                const ratio = ratioOf(q);
                const link = earned ? null : href(q.key);
                return (
                  <li
                    key={q.key}
                    className={cx(
                      "flex flex-col items-center gap-2 rounded-[18px] border border-border px-4 py-[22px] text-center",
                      earned ? "bg-surface" : "bg-surface/70",
                    )}
                  >
                    <BadgeMedal questKey={q.key} track={q.track} earned={earned} size={64} />
                    <p className={cx("text-[15px] font-bold", !earned && "text-text/70")}>{copy.title}</p>
                    <p className="text-[12.5px] leading-snug text-muted">{copy.how}</p>
                    {earned ? (
                      <p className="mt-auto rounded-full bg-good-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-good">
                        Earned {new Date(q.earned_at!).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" })}
                      </p>
                    ) : (
                      <div className="mt-auto flex w-full flex-col gap-1.5 pt-1">
                        {q.unit !== "done" && (
                          <>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                              <div className="h-full rounded-full bg-accent" style={{ width: `${ratio * 100}%` }} />
                            </div>
                            <p className="text-[11.5px] text-muted tabular-nums">
                              {fmtQuestValue(q, q.progress, currency)} / {fmtQuestValue(q, q.target, currency)}
                            </p>
                          </>
                        )}
                        {link && (
                          <Link
                            href={link}
                            className="inline-flex min-h-9 items-center justify-center text-[13px] font-semibold text-accent hover:underline"
                          >
                            Unlock it →
                          </Link>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
