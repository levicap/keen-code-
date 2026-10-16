"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { trackSignup } from "@/lib/self-track";
import { useMilestones } from "@/lib/milestones";
import { BadgeMedal } from "@/components/badges/badge";
import { Alert, Card, Mascot, Segmented, Spinner, cx } from "@/components/ui";
import { API_URL, type Site } from "@/lib/api";
import { useAllSites } from "@/lib/queries";
import { fmtCompact, fmtMoney, useRevenue, useRevenueConnected, useSitesSummary, useTimeseries } from "@/lib/stats";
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
  const waitingCount = all.filter((s) => s.live === false).length;

  return (
    <div className="flex flex-col gap-6">
      <Suspense>
        <DeletedNotice />
        <WelcomeTracker />
      </Suspense>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[28px] font-bold tracking-[-0.02em]">Projects</h1>
          <p className="mt-1 text-[14.5px] text-muted">Every website you can access, last 30 days.</p>
        </div>
        {canAdd && (
          <Link
            href="/app/sites/new"
            className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-text px-4 text-sm font-semibold text-bg transition-opacity hover:opacity-90"
          >
            <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" className="size-3.5">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Add website
          </Link>
        )}
      </div>

      {error && <Alert>{error.message}</Alert>}
      {pending ? (
        <Spinner />
      ) : (
        <>
          <Card className="flex flex-wrap p-1.5">
            <Stat label="Visitors · 30 days">
              {fmtCompact(total)} <Delta pct={change(total, prevTotal)} />
            </Stat>
            <Stat label="Sites">
              {sites.length}{" "}
              <span className="text-[13px] font-medium text-muted">
                {liveCount} live
                {waitingCount > 0 && <span className="text-warning"> · {waitingCount} needs setup</span>}
              </span>
            </Stat>
            <Stat label="Last activity">
              {latest ? (
                <span className="flex items-center gap-2.5">
                  <span aria-hidden className="size-2 rounded-full bg-good shadow-[0_0_0_4px_var(--color-good-soft)]" />
                  {ago(latest)}
                </span>
              ) : (
                "—"
              )}
            </Stat>
          </Card>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="relative min-w-0 flex-[1_1_280px] sm:max-w-[380px]">
              <span className="sr-only">Search projects</span>
              <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted">
                <path d="M11 19a8 8 0 100-16 8 8 0 000 16zm10 2l-4.3-4.3" strokeLinecap="round" />
              </svg>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search projects or domains…"
                className="h-10 w-full rounded-[11px] border border-border bg-surface pr-3 pl-9 text-sm outline-none placeholder:text-muted focus:border-accent focus:ring-2 focus:ring-(--ring)"
              />
            </label>
            <Segmented
              label="Show"
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: "All" },
                { value: "live", label: "Live" },
                { value: "waiting", label: "Needs setup" },
              ]}
            />
            <label className="ml-auto inline-flex items-center gap-2 text-[13px] text-muted">
              Sort
              <span className="relative">
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as Sort)}
                  className="h-9 appearance-none rounded-[10px] border border-border bg-surface pr-8 pl-3 text-[13px] font-medium text-text outline-none focus:border-accent"
                >
                  <option value="recent">Recent activity</option>
                  <option value="visitors">Most visitors</option>
                  <option value="name">Name</option>
                </select>
                <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-muted">
                  <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            </label>
          </div>

          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,340px),1fr))] gap-[18px]">
            {shown.map((s) => (
              <ProjectCard key={s.id} site={s} summary={summary.get(s.id)} />
            ))}
            {shown.length === 0 && sites.length > 0 && (
              <p className="col-span-full rounded-[18px] border border-border bg-surface p-6 text-center text-sm text-muted">No projects match.</p>
            )}
            {canAdd && <CreateCard />}
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 flex-[1_1_200px] border-border/60 px-5 py-4 sm:[&:not(:first-child)]:border-l">
      <p className="text-[13px] text-muted">{label}</p>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2 text-2xl font-semibold tracking-[-0.02em] tabular-nums">{children}</div>
    </div>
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

// Sparkline: the project's daily visitors over the last 30 days. A site
// still waiting for its first event gets a dashed baseline.
function Sparkline({ siteId, waiting, name }: { siteId: string; waiting: boolean; name: string }) {
  const series = useTimeseries(siteId, "period=30d&interval=day");
  const values = (series.data?.points ?? []).map((p) => p.visitors ?? 0);
  const max = Math.max(1, ...values);
  const W = 300;
  const H = 64;
  const xy = values.map((v, i) => ({ x: values.length > 1 ? (i / (values.length - 1)) * W : W / 2, y: H - 2 - (v / max) * (H - 8) }));
  const line = waiting ? "" : monotonePath(xy);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-16 w-full" role="img" aria-label={`${name} visitors trend`}>
      {line ? (
        <>
          <path d={`${line}L${W},${H}L0,${H}Z`} className="fill-series-1-soft" />
          <path d={line} fill="none" className="stroke-series-1" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        (series.data || waiting) && (
          <line
            x1={0}
            x2={W}
            y1={H - 6}
            y2={H - 6}
            className="stroke-border"
            strokeWidth={2}
            strokeDasharray={waiting ? "4 4" : undefined}
            vectorEffect="non-scaling-stroke"
          />
        )
      )}
    </svg>
  );
}

// Revenue over the last 30 days, once Stripe or RevenueCat is connected.
function RevenueValue({ siteId }: { siteId: string }) {
  const { connected } = useRevenueConnected(siteId);
  const rev = useRevenue(siteId, "period=30d", connected);
  const c = rev.data?.current.revenue;
  if (!connected || c === null || c === undefined || !rev.data) return <span className="text-muted">—</span>;
  return <>{fmtMoney(c, rev.data.currency, true)}</>;
}

const TONES = [
  "bg-accent-soft text-accent",
  "bg-series-1-soft text-series-1",
  "bg-series-3-soft text-series-3",
  "bg-good-soft text-good",
  "bg-surface-2 text-muted",
];

function ProjectCard({ site, summary }: { site: Site; summary: Summary | undefined }) {
  const live = summary?.live;
  const waiting = live === false;
  const tone = TONES[[...site.id].reduce((n, c) => n + c.charCodeAt(0), 0) % TONES.length];
  return (
    <article className="group relative flex flex-col gap-4 rounded-[18px] border border-border bg-surface p-5 transition-[border-color,box-shadow] hover:border-muted/40 hover:shadow-[0_6px_20px_-8px_rgba(0,0,0,0.12)]">
      <div className="flex items-center gap-3">
        <SiteIcon site={site} tone={tone} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[15.5px] font-semibold">
            {/* The whole card links to the project's dashboard. */}
            <Link href={`/app/sites/${site.id}`} className="after:absolute after:inset-0 after:rounded-[18px] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-(--ring)">
              {site.name}
            </Link>
          </h3>
          <p className="truncate text-[12.5px] text-muted">
            {waiting ? "Script not installed yet" : summary?.lastEvent ? `Last visit ${ago(summary.lastEvent)}` : site.domains.join(", ") || "No domain yet"}
          </p>
        </div>
        {live !== null && live !== undefined && (
          <span
            className={cx(
              "relative z-10 inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
              live ? "bg-good-soft text-good" : "bg-warning-soft text-warning",
            )}
          >
            {live && <span aria-hidden className="size-1.5 rounded-full bg-good" />}
            {live ? "Live" : "Needs setup"}
          </span>
        )}
        <CardMenu site={site} />
      </div>

      <Sparkline siteId={site.id} waiting={waiting} name={site.name} />

      <LevelStrip siteId={site.id} />

      <div className="flex items-end gap-5 border-t border-border/60 pt-3.5">
        <div>
          <p className="text-xs text-muted">Visitors</p>
          <p className="mt-0.5 text-lg font-semibold tabular-nums">
            {summary?.visitors !== null && summary?.visitors !== undefined ? fmtCompact(summary.visitors) : <span className="text-muted">—</span>}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted">Revenue</p>
          <p className="mt-0.5 text-lg font-semibold tabular-nums">
            <RevenueValue siteId={site.id} />
          </p>
        </div>
        <div className="ml-auto text-right">
          {waiting ? (
            <p className="text-sm font-semibold text-accent">Finish setup →</p>
          ) : (
            <>
              <p className="text-xs text-muted">vs prev. 30 days</p>
              <p className="mt-0.5 text-sm">
                <Delta pct={change(summary?.visitors ?? null, summary?.previous ?? null)} />
                {change(summary?.visitors ?? null, summary?.previous ?? null) === null && <span className="text-muted">—</span>}
              </p>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

// SiteIcon: the website's own icon (fetched by the API), or its first
// letter when it has none.
function SiteIcon({ site, tone }: { site: Site; tone: string }) {
  const [failed, setFailed] = useState(site.domains.length === 0);
  return (
    <span aria-hidden className={cx("flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-[10px] text-[15px] font-bold uppercase", failed ? tone : "border border-border bg-surface")}>
      {failed ? (
        site.name.charAt(0)
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- a small icon from the API, no optimisation needed
        <img src={`${API_URL}/api/v1/sites/${site.id}/favicon`} alt="" className="size-5 object-contain" onError={() => setFailed(true)} />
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
      <summary aria-label={`More for ${site.name}`} className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-text">
        <svg aria-hidden viewBox="0 0 24 24" className="size-4 fill-current">
          <circle cx="12" cy="5" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="12" cy="19" r="1.8" />
        </svg>
      </summary>
      <div className="absolute right-0 mt-1 w-52 rounded-xl border border-border bg-surface p-1 shadow-[0_12px_32px_-12px_rgba(0,0,0,0.25)]">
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
    <Link
      href="/app/sites/new"
      className="flex min-h-[220px] flex-col items-center justify-center gap-2.5 rounded-[18px] border-[1.5px] border-dashed border-border p-5 text-center transition-colors hover:border-muted/50 hover:bg-surface/60"
    >
      <Mascot className="w-24" />
      <span className="font-semibold">Add a website</span>
      <span className="max-w-60 text-[13px] text-muted">Set up in about two minutes. One script, no cookies.</span>
    </Link>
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
