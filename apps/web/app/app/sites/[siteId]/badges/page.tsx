"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { BadgeMedal } from "@/components/badges/badge";
import { ProgressRing, fmtQuestValue } from "@/components/board/quests-tab";
import { Alert, Card, Spinner, cx } from "@/components/ui";
import { QUEST_COPY, TRACKS, useMilestones } from "@/lib/milestones";
import { useSite } from "@/lib/queries";

// Every Milestone Quest badge for the site: unlocked ones in colour with the
// day they were earned, locked ones in grey with how to earn them.
export default function BadgesPage() {
  const { siteId } = useParams<{ siteId: string }>();
  const site = useSite(siteId).data;
  const m = useMilestones(siteId);

  if (m.isPending) return <Spinner />;
  if (m.error) return <Alert>{m.error.message}</Alert>;
  const { quests, level, done, total, currency } = m.data;
  const href = (key: string) => {
    if (key === "teammate") return site ? `/app/orgs/${site.organization_id}/members` : null;
    const h = QUEST_COPY[key]?.href;
    return h ? `/app/sites/${siteId}${h}` : null;
  };

  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-wrap items-center gap-5 rounded-3xl p-6">
        <ProgressRing value={done / total} size={72}>
          <span className="text-lg font-bold">{level}</span>
        </ProgressRing>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Badges</h1>
          <p className="mt-1 text-sm text-muted">
            Level {level} · {done} of {total} unlocked. Complete a quest to unlock its badge; every two badges earn a level.
          </p>
        </div>
      </Card>

      {TRACKS.map((t) => {
        const list = quests.filter((q) => q.track === t.id);
        const unlocked = list.filter((q) => q.earned_at).length;
        return (
          <section key={t.id} className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between px-1">
              <h2 className="text-lg font-semibold">
                {t.title} <span className="text-sm font-normal text-muted">· {t.blurb}</span>
              </h2>
              <span className="text-sm text-muted tabular-nums">
                {unlocked}/{list.length}
              </span>
            </div>
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              {list.map((q) => {
                const copy = QUEST_COPY[q.key] ?? { title: q.key, how: "" };
                const earned = !!q.earned_at;
                const ratio = q.target ? Math.min(1, q.progress / q.target) : 0;
                const link = earned ? null : href(q.key);
                return (
                  <li
                    key={q.key}
                    className={cx(
                      "flex flex-col items-center gap-2 rounded-2xl border p-4 text-center transition-colors",
                      earned ? "border-border bg-surface shadow-sm" : "border-dashed border-border/80 bg-surface-2/30",
                    )}
                  >
                    <BadgeMedal questKey={q.key} track={q.track} earned={earned} size={72} />
                    <p className={cx("text-sm font-semibold", !earned && "text-text/70")}>{copy.title}</p>
                    <p className="text-xs leading-snug text-muted">{copy.how}</p>
                    {earned ? (
                      <p className="mt-auto pt-1 text-[11px] font-medium text-good">
                        Unlocked {new Date(q.earned_at!).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" })}
                      </p>
                    ) : (
                      <div className="mt-auto flex w-full flex-col gap-1.5 pt-1">
                        {q.unit !== "done" && (
                          <>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-border">
                              <div className="h-full rounded-full bg-accent" style={{ width: `${ratio * 100}%` }} />
                            </div>
                            <p className="text-[11px] text-muted tabular-nums">
                              {fmtQuestValue(q, q.progress, currency)} / {fmtQuestValue(q, q.target, currency)}
                            </p>
                          </>
                        )}
                        {link && (
                          <Link href={link} className="text-xs font-semibold text-accent hover:underline">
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
