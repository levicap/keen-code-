"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { trackSignup } from "@/lib/self-track";
import { useMilestones } from "@/lib/milestones";
import { BadgeMedal } from "@/components/badges/badge";
import { Alert, Spinner, cx } from "@/components/ui";
import { API_URL, type Site } from "@/lib/api";
import { useAllSites } from "@/lib/queries";
import { fmtCompact, useSitesSummary, useTimeseries } from "@/lib/stats";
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

type Summary = ReturnType<typeof useSitesSummary> extends Map<string, infer V> ? V : never;
type Sort = "recent" | "visitors" | "name";
type Filter = "all" | "live" | "waiting";

// "3 min ago", "2 h ago", "4 d ago".
function ago(iso: string | null): string {
  if (!iso) return "No activity yet";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

// Change against the previous period, as a whole percentage (null when there
// was nothing to compare with).
function change(cur: number | null, prev: number | null): number | null {
  if (cur === null || prev === null || prev === 0) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

function Delta({ pct }: { pct: number | null }) {
  if (pct === null) return null;
  const up = pct >= 0;
  return (
    <span className={cx("inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums", up ? "text-good" : "text-danger")}>
      {up ? "↑" : "↓"} {up ? "+" : ""}
      {pct}%
    </span>
  );
}

// /app lists every project (website) the user can access.
export default function ProjectsPage() {
  const { pending, error, sites, orgs } = useAllSites();
  const canAdd = orgs.some((o) => o.role === "owner" || o.role === "admin");
  const summary = useSitesSummary(sites.map((s) => s.id));
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [filter, setFilter] = useState<Filter>("all");

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = sites.filter((s) => {
      const sum = summary.get(s.id);
      if (filter === "live" && !sum?.live) return false;
      if (filter === "waiting" && sum?.live !== false) return false;
      return !q || s.name.toLowerCase().includes(q) || s.domains.some((d) => d.includes(q));
    });
    const by = (s: Site) => summary.get(s.id);
    return list.sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : sort === "visitors"
          ? (by(b)?.visitors ?? -1) - (by(a)?.visitors ?? -1)
          : (by(b)?.lastEvent ?? "").localeCompare(by(a)?.lastEvent ?? ""),
    );
  }, [sites, summary, search, sort, filter]);

  const all = [...summary.values()];
  const total = all.reduce((n, s) => n + (s.visitors ?? 0), 0);
  const prevTotal = all.reduce((n, s) => n + (s.previous ?? 0), 0);
  const latest = all.map((s) => s.lastEvent).filter((x): x is string => !!x).sort().pop() ?? null;
  const liveCount = all.filter((s) => s.live).length;

  return (
    <div className="flex flex-col gap-6">
      <Suspense>
        <DeletedNotice />
        <WelcomeTracker />
      </Suspense>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-6">
              <path d="M12 3l9 5-9 5-9-5 9-5zm-9 9l9 5 9-5M3 16l9 5 9-5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Projects</h1>
            <p className="mt-1 text-sm text-muted">Track performance, visitors and activity across your websites and apps.</p>
          </div>
        </div>
        {canAdd && (
          <Link
            href="/app/sites/new"
            className="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent shadow-md shadow-accent/20 transition-colors hover:bg-accent-strong"
          >
            <span aria-hidden className="text-lg leading-none">+</span>
            New project
          </Link>
        )}
      </div>

      {error && <Alert>{error.message}</Alert>}
      {pending ? (
        <Spinner />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:max-w-4xl">
            <StatTile icon="folder" tone="bg-accent-soft text-accent" value={String(sites.length)} label={`Projects · ${liveCount} live`}>
              Projects
            </StatTile>
            <StatTile icon="people" tone="bg-good/10 text-good" value={fmtCompact(total)} label="Visitors · 30 days" extra={<Delta pct={change(total, prevTotal)} />}>
              Total visitors
            </StatTile>
            <StatTile icon="bolt" tone="bg-series-2/10 text-series-2" value={latest ? ago(latest) : "—"} label="Last activity">
              Latest
            </StatTile>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="relative min-w-60 flex-1 sm:max-w-md">
              <span className="sr-only">Search projects</span>
              <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted">
                <path d="M11 19a8 8 0 100-16 8 8 0 000 16zm10 2l-4.3-4.3" strokeLinecap="round" />
              </svg>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search projects or domains…"
                className="h-10 w-full rounded-xl border border-border bg-surface pr-3 pl-10 text-sm outline-none placeholder:text-muted focus:border-accent"
              />
            </label>
            <div className="flex w-full gap-3 sm:ml-auto sm:w-auto">
              <Choice label="Sort by" value={sort} onChange={setSort} options={[["recent", "Recent activity"], ["visitors", "Most visitors"], ["name", "Name"]]} />
              <Choice label="Show" value={filter} onChange={setFilter} options={[["all", "All"], ["live", "Live"], ["waiting", "No data yet"]]} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {shown.map((s) => (
              <ProjectCard key={s.id} site={s} summary={summary.get(s.id)} />
            ))}
            {shown.length === 0 && sites.length > 0 && (
              <p className="col-span-full rounded-2xl border border-border bg-surface p-6 text-center text-sm text-muted">No projects match.</p>
            )}
            {canAdd && <CreateCard />}
          </div>
        </>
      )}
    </div>
  );
}

const STAT_ICONS = {
  folder: "M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z",
  people: "M16 19v-1a4 4 0 00-4-4H8a4 4 0 00-4 4v1M10 10a3 3 0 100-6 3 3 0 000 6zm10 9v-1a4 4 0 00-3-3.9M16 4.1a3 3 0 010 5.8",
  bolt: "M13 2L4 14h7l-1 8 9-12h-7l1-8z",
};

function StatTile({
  icon,
  tone,
  value,
  label,
  extra,
  children,
}: {
  icon: keyof typeof STAT_ICONS;
  tone: string;
  value: string;
  label: string;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-border/70 bg-surface p-3 pr-4">
      <span aria-hidden className={cx("flex size-12 shrink-0 items-center justify-center rounded-xl", tone)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-5">
          <path d={STAT_ICONS[icon]} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <div className="min-w-0 flex-1">
        <p className="sr-only">{children}</p>
        <p className="truncate text-lg font-extrabold tracking-tight tabular-nums">{value}</p>
        <p className="truncate text-xs text-muted">{label}</p>
      </div>
      {extra}
    </div>
  );
}

function Choice<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <label className="relative min-w-0 flex-1 sm:flex-none">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="h-10 w-full appearance-none truncate rounded-xl border border-border bg-surface pr-9 pl-3.5 text-sm font-medium outline-none focus:border-accent"
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {label}: {l}
          </option>
        ))}
      </select>
      <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted">
        <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </label>
  );
}

// LevelStrip: the project's Milestone Quest level and its unlocked badges.
// It links to the full badge page.
const STRIP_MAX = 5;
function LevelStrip({ siteId }: { siteId: string }) {
  const m = useMilestones(siteId).data;
  if (!m) return <div className="h-6" />;
  // Most recently unlocked first.
  const earned = m.quests.filter((q) => q.earned_at).sort((a, b) => b.earned_at!.localeCompare(a.earned_at!));
  return (
    <Link
      href={`/app/sites/${siteId}/badges`}
      title={`Level ${m.level}: ${m.done} of ${m.total} badges unlocked`}
      className="relative z-10 flex h-6 w-fit max-w-full items-center gap-2 text-xs font-medium text-muted transition-colors hover:text-text"
    >
      <span>Level {m.level}</span>
      <span className="flex -space-x-1">
        {earned.length ? (
          earned.slice(0, STRIP_MAX).map((q) => <BadgeMedal key={q.key} questKey={q.key} track={q.track} earned size={20} />)
        ) : (
          <BadgeMedal questKey="install" track="setup" earned={false} size={20} />
        )}
      </span>
      <span className="tabular-nums">
        {m.done}/{m.total}
      </span>
    </Link>
  );
}

// Sparkline: the project's daily visitors over the last 30 days.
function Sparkline({ siteId }: { siteId: string }) {
  const series = useTimeseries(siteId, "period=30d&interval=day");
  const values = (series.data?.points ?? []).map((p) => p.visitors ?? 0);
  const max = Math.max(1, ...values);
  const W = 300;
  const H = 64;
  const xy = values.map((v, i) => ({ x: values.length > 1 ? (i / (values.length - 1)) * W : W / 2, y: H - 2 - (v / max) * (H - 8) }));
  const line = monotonePath(xy);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-16 min-w-0 flex-1" aria-hidden>
      <defs>
        <linearGradient id={`spark-${siteId}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" className="[stop-color:var(--series-1)] [stop-opacity:0.22]" />
          <stop offset="1" className="[stop-color:var(--series-1)] [stop-opacity:0]" />
        </linearGradient>
      </defs>
      {line ? (
        <>
          <path d={`${line}L${W},${H}L0,${H}Z`} fill={`url(#spark-${siteId})`} />
          <path d={line} fill="none" className="stroke-series-1" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
        </>
      ) : (
        series.data && <line x1={0} x2={W} y1={H - 2} y2={H - 2} className="stroke-border" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      )}
    </svg>
  );
}

const TONES = ["bg-accent-soft text-accent", "bg-sky-500/10 text-sky-600", "bg-good/10 text-good", "bg-warning/10 text-warning", "bg-series-2/10 text-series-2"];

function ProjectCard({ site, summary }: { site: Site; summary: Summary | undefined }) {
  const live = summary?.live;
  const tone = TONES[[...site.id].reduce((n, c) => n + c.charCodeAt(0), 0) % TONES.length];
  return (
    <article className="group relative flex flex-col gap-4 rounded-3xl border border-border bg-surface p-5 shadow-[0_2px_8px_rgba(0,0,0,0.02)] transition-all hover:border-accent/40 hover:shadow-md">
      <div className="flex items-start gap-3">
        <SiteIcon site={site} tone={tone} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-bold tracking-tight transition-colors group-hover:text-accent">
            {/* The whole card links to the project's dashboard. */}
            <Link href={`/app/sites/${site.id}`} className="after:absolute after:inset-0 after:rounded-3xl">
              {site.name}
            </Link>
          </h3>
          <p className="truncate text-xs text-muted">{site.domains.join(", ") || "No domain yet"}</p>
        </div>
        {live !== null && live !== undefined && (
          <span
            className={cx(
              "relative z-10 inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
              live ? "bg-good/10 text-good" : "bg-warning/10 text-warning",
            )}
          >
            <span className={cx("size-1.5 rounded-full", live ? "bg-good" : "bg-warning")} />
            {live ? "Live" : "No data"}
          </span>
        )}
        <CardMenu site={site} />
      </div>

      <LevelStrip siteId={site.id} />

      <div className="flex items-end gap-4">
        <div className="shrink-0">
          <p className="text-3xl font-extrabold tracking-tight tabular-nums">{summary?.visitors !== null && summary?.visitors !== undefined ? fmtCompact(summary.visitors) : "–"}</p>
          <p className="text-xs text-muted">Visitors</p>
          <p className="mt-1.5 flex flex-col">
            <Delta pct={change(summary?.visitors ?? null, summary?.previous ?? null)} />
            <span className="text-[11px] text-muted">last 30 days</span>
          </p>
        </div>
        <Sparkline siteId={site.id} />
      </div>

      <div className="flex items-center justify-between border-t border-border/60 pt-3 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5">
            <path d="M12 21a9 9 0 100-18 9 9 0 000 18zm0-13v4l3 2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {summary?.lastEvent ? `Last activity ${ago(summary.lastEvent)}` : "No activity yet"}
        </span>
        <span className="font-semibold text-text">View details ›</span>
      </div>
    </article>
  );
}

// SiteIcon: the website's own icon (fetched by the API), or its first
// letter when it has none.
function SiteIcon({ site, tone }: { site: Site; tone: string }) {
  const [failed, setFailed] = useState(site.domains.length === 0);
  return (
    <span aria-hidden className={cx("flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl text-lg font-bold uppercase", failed ? tone : "border border-border bg-surface")}>
      {failed ? (
        site.name.charAt(0)
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- a small icon from the API, no optimisation needed
        <img src={`${API_URL}/api/v1/sites/${site.id}/favicon`} alt="" className="size-7 object-contain" onError={() => setFailed(true)} />
      )}
    </span>
  );
}

// The ⋮ menu: dashboard, settings and the site ID for the install snippet.
function CardMenu({ site }: { site: Site }) {
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);
  const item = "block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2";
  return (
    <details ref={ref} className="relative z-20 [&_summary::-webkit-details-marker]:hidden">
      <summary aria-label={`More for ${site.name}`} className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-text">
        <svg aria-hidden viewBox="0 0 24 24" className="size-4 fill-current">
          <circle cx="12" cy="5" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="12" cy="19" r="1.8" />
        </svg>
      </summary>
      <div className="absolute right-0 mt-1 w-48 rounded-xl border border-border bg-surface p-1 shadow-xl">
        <Link href={`/app/sites/${site.id}`} className={item}>
          Open dashboard
        </Link>
        <Link href={`/app/sites/${site.id}/settings`} className={item}>
          Settings
        </Link>
        <button type="button" className={item} onClick={() => navigator.clipboard.writeText(site.public_id).then(() => setCopied(true))}>
          {copied ? "Copied" : "Copy site ID"} <span className="font-mono text-xs text-muted">{site.public_id}</span>
        </button>
      </div>
    </details>
  );
}

function CreateCard() {
  return (
    <div className="flex flex-col items-center gap-6 rounded-3xl border-2 border-dashed border-border bg-surface/60 p-6 sm:flex-row sm:justify-around md:col-span-2">
      <div className="flex max-w-xs flex-col items-center gap-3 text-center">
        <span aria-hidden className="flex size-12 items-center justify-center rounded-full bg-accent-soft text-2xl text-accent">
          +
        </span>
        <div>
          <p className="font-bold">Create your next project</p>
          <p className="mt-1 text-xs text-muted">Track another website or app, and see what brings visitors and revenue.</p>
        </div>
        <Link
          href="/app/sites/new"
          className="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent shadow-md shadow-accent/20 hover:bg-accent-strong"
        >
          + Create project
        </Link>
      </div>
      <ul className="flex flex-col gap-2.5 text-sm text-muted">
        {["Website analytics", "Revenue attribution", "Heatmaps & replays", "Real-time globe"].map((t) => (
          <li key={t} className="flex items-center gap-2.5">
            <span aria-hidden className="flex size-5 items-center justify-center rounded-full bg-accent-soft text-[11px] text-accent">
              ✓
            </span>
            {t}
          </li>
        ))}
      </ul>
    </div>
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
