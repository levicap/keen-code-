"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { trackSignup } from "@/lib/self-track";
import { useMilestones } from "@/lib/milestones";
import { BadgeMedal } from "@/components/badges/badge";
import { Alert, Spinner, cx } from "@/components/ui";
import type { Site } from "@/lib/api";
import { useAllSites } from "@/lib/queries";
import { fmtCompact, useInstallStatus, useOverview, useTimeseries } from "@/lib/stats";
import { monotonePath } from "@/components/traffic-revenue-chart";

// A new Google sign-up lands on /app?welcome=google: count it once, then drop
// the flag from the address so a reload doesn't count it again.
let welcomed = false;
function WelcomeTracker() {
  const router = useRouter();
  const welcome = useSearchParams().get("welcome");
  useEffect(() => {
    if (welcome !== "google") return;
    if (!welcomed) {
      welcomed = true;
      trackSignup("google");
    }
    router.replace("/app");
  }, [welcome, router]);
  return null;
}

// /app lists every project (website) the user can access.
export default function ProjectsPage() {
  const { pending, error, sites, orgs } = useAllSites();
  const canAdd = orgs.some((o) => o.role === "owner" || o.role === "admin");

  return (
    <div className="flex flex-col gap-6">
      <Suspense>
        <DeletedNotice />
        <WelcomeTracker />
      </Suspense>
      <div>
        <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Projects</h1>
        <p className="mt-1 text-sm text-muted">Manage all your projects in one place.</p>
      </div>
      {error && <Alert>{error.message}</Alert>}
      {pending ? (
        <Spinner />
      ) : (
        <div className="grid grid-cols-1 gap-6 pt-2 md:grid-cols-2 lg:grid-cols-3">
          {sites.map((s) => (
            <ProjectCard key={s.id} site={s} />
          ))}
          {canAdd && (
            <Link
              href="/app/sites/new"
              className="group flex h-[17.5rem] flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-border bg-surface/60 p-6 text-center transition-all hover:border-accent/50 hover:bg-surface"
            >
              <span className="flex size-10 items-center justify-center rounded-full bg-surface-2 text-muted transition-colors group-hover:bg-accent-soft group-hover:text-accent">
                <svg className="size-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                  <path d="M12 4v16m8-8H4" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
                </svg>
              </span>
              <span>
                <span className="block text-sm font-semibold transition-colors group-hover:text-accent">Create new project</span>
                <span className="mt-0.5 block text-xs text-muted">Track and analyze another website or app</span>
              </span>
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

// QuestLevel: the project's Milestone Quest level, as a small ring.
// BadgeStrip: the badges the project has unlocked, on top of its card. It
// links to the full badge page.
const STRIP_MAX = 6;
function BadgeStrip({ siteId }: { siteId: string }) {
  const m = useMilestones(siteId).data;
  if (!m) return <div className="h-7" />;
  // Most recently unlocked first.
  const earned = m.quests.filter((q) => q.earned_at).sort((a, b) => b.earned_at!.localeCompare(a.earned_at!));
  return (
    <Link
      href={`/app/sites/${siteId}/badges`}
      title={`Level ${m.level}: ${m.done} of ${m.total} badges unlocked`}
      className="relative z-10 flex h-7 w-fit max-w-full items-center gap-2 rounded-full pr-2 text-[11px] font-medium text-muted transition-colors hover:text-text"
    >
      {earned.length ? (
        <span className="flex -space-x-1.5">
          {earned.slice(0, STRIP_MAX).map((q) => (
            <BadgeMedal key={q.key} questKey={q.key} track={q.track} earned size={28} className="drop-shadow-sm" />
          ))}
        </span>
      ) : (
        <BadgeMedal questKey="install" track="setup" earned={false} size={28} />
      )}
      <span className="whitespace-nowrap">
        {earned.length > STRIP_MAX && `+${earned.length - STRIP_MAX} · `}Level {m.level} · {m.done}/{m.total}
      </span>
    </Link>
  );
}

// Sparkline: the project's daily visitors over the last 30 days.
function Sparkline({ siteId }: { siteId: string }) {
  const series = useTimeseries(siteId, "period=30d&interval=day");
  // Unique visitors over the whole period, as on the dashboard: summing the
  // daily counts would count a returning visitor once per day.
  const overview = useOverview(siteId, "period=30d");
  const points = series.data?.points ?? [];
  const values = points.map((p) => p.visitors ?? 0);
  const total = overview.data?.current.visitors ?? 0;
  const max = Math.max(1, ...values);
  const W = 300;
  const H = 56;
  const xy = values.map((v, i) => ({ x: values.length > 1 ? (i / (values.length - 1)) * W : W / 2, y: H - 2 - (v / max) * (H - 6) }));
  const line = monotonePath(xy);
  return (
    <div className="flex items-end gap-3">
      <div className="shrink-0">
        <p className="text-lg font-bold tracking-tight tabular-nums">{overview.data ? fmtCompact(total) : "–"}</p>
        <p className="text-[11px] text-muted">visitors · 30 days</p>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-14 min-w-0 flex-1" aria-hidden>
        {line && (
          <>
            <path d={`${line}L${W},${H}L0,${H}Z`} className="fill-series-1/12" />
            <path d={line} fill="none" className="stroke-series-1" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
          </>
        )}
        {!line && series.data && <line x1={0} x2={W} y1={H - 2} y2={H - 2} className="stroke-border" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
      </svg>
    </div>
  );
}

function ProjectCard({ site }: { site: Site }) {
  const status = useInstallStatus(site.id, false);
  const live = status.data?.has_events;
  const [copied, setCopied] = useState(false);

  return (
    <article className="group relative flex h-[17.5rem] flex-col justify-between rounded-3xl border border-border bg-surface p-6 shadow-[0_2px_8px_rgba(0,0,0,0.02)] transition-all hover:border-accent/40 hover:shadow-md">
      <div>
        <BadgeStrip siteId={site.id} />
        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden
              className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-sm font-semibold text-accent uppercase"
            >
              {site.name.charAt(0)}
            </span>
            <h3 className="truncate text-base font-semibold tracking-tight transition-colors group-hover:text-accent">
              {/* The whole card links to the project's dashboard. */}
              <Link href={`/app/sites/${site.id}`} className="after:absolute after:inset-0 after:rounded-3xl">
                {site.name}
              </Link>
            </h3>
          </div>
          {status.data && (
            <span
              className={cx(
                "relative z-10 inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
                live ? "border-good/30 bg-good/10 text-good" : "border-warning/30 bg-warning/10 text-warning",
              )}
            >
              <span className={cx("size-1.5 rounded-full", live ? "bg-good" : "bg-warning")} />
              {live ? "Live" : "No data"}
            </span>
          )}
        </div>
        <p className="mt-2 truncate text-sm text-muted">{site.domains.join(", ")}</p>
      </div>
      <Sparkline siteId={site.id} />
      <div className="flex items-center justify-between border-t border-border/60 pt-2 font-mono text-xs text-muted">
        <span className="tracking-wider" title="Site ID used in the install snippet">
          {site.public_id}
        </span>
        <button
          type="button"
          title={copied ? "Copied" : "Copy site ID"}
          aria-label="Copy site ID"
          className="relative z-10 rounded p-1 transition-colors hover:text-text"
          onClick={() => navigator.clipboard.writeText(site.public_id).then(() => setCopied(true))}
        >
          {copied ? (
            <svg className="size-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
              <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
            </svg>
          ) : (
            <svg className="size-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
              <path
                d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
              />
            </svg>
          )}
        </button>
      </div>
    </article>
  );
}

// After a project is deleted, say what happens next.
function DeletedNotice() {
  const deleted = useSearchParams().get("deleted");
  if (!deleted) return null;
  return (
    <Alert kind="success">
      “{deleted}” was deleted. It no longer collects data, and everything stored about it is being removed; progress is shown in
      Settings.
    </Alert>
  );
}
