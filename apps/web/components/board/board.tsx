"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { DimIcon } from "@/components/dim-icon";
import { Flag } from "@/components/flag";
import { avatarSvg } from "@/components/globe/avatar";
import { visitName } from "@/components/globe/live-visitors";
import { Spinner, cx } from "@/components/ui";
import type { Site } from "@/lib/api";
import {
  convertersQuery,
  peopleQuery,
  useConverters,
  useGoalSeries,
  usePeople,
  useTimeline,
  type GoalSeries,
  type Person,
  type TimelineEvent,
} from "@/lib/people";
import {
  countryName,
  fmtCompact,
  fmtMoney,
  goalsQuery,
  useFunnelStats,
  useFunnels,
  useGoals,
  useStatsParams,
  type FunnelStep,
  type GoalStat,
} from "@/lib/stats";
import { FunnelFlow, GoalLinesChart, GOAL_COLORS } from "./charts";
import { RevenueTab } from "./revenue-tab";
import { QuestToast } from "./quests-tab";
import { BoardShell, TRAFFIC_TABS } from "./shell";
import { TrafficTab } from "./traffic";
import { SearchTab } from "./search-tab";
import { useOrgs } from "@/lib/queries";
import { VisitReplay } from "./visit-replay";

// The shared traffic tabs first (same as the public dashboard and the landing
// demo), then the private ones.
export const PRIVATE_TABS = [
  ...TRAFFIC_TABS,
  { id: "goal", label: "Goal" },
  { id: "funnel", label: "Funnel" },
  { id: "user", label: "User" },
  { id: "journey", label: "Journey" },
  { id: "search", label: "Search" },
] as const;
export type BoardTab = (typeof PRIVATE_TABS)[number]["id"];

// The search box's placeholder per tab (null: no search).
export function searchPlaceholder(tab: BoardTab): string | null {
  if (tab === "funnel") return null;
  return tab === "goal" ? "Search goals" : tab === "search" ? "Search queries" : "Search";
}

// Board sits under the overview chart: goals over time, a funnel, and, for
// sites that show single visitors, the visitor list and who reached a goal.
export function Board({ site, query }: { site: Site; query: string }) {
  const [tab, setTab] = useState<BoardTab>("sources");
  const { addFilter } = useStatsParams();
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const perVisitor = site.k_threshold <= 1;
  const role = useOrgs().data?.find((o) => o.id === site.organization_id)?.role;
  const canManage = role === "owner" || role === "admin";
  const qc = useQueryClient();

  // Warm the User and Journey tabs in the background once the rest of the
  // overview has loaded, so opening them is instant instead of waiting on
  // goals, then the goal's visitors, then drawing.
  useEffect(() => {
    if (!perVisitor) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const goals = await qc.fetchQuery({ ...goalsQuery(site.id), staleTime: 60_000 });
        if (cancelled) return;
        await Promise.all([
          qc.prefetchQuery(peopleQuery(site.id, query)),
          goals[0] ? qc.prefetchQuery(convertersQuery(site.id, goals[0].id, query)) : null,
        ]);
      } catch {
        // The tabs load on their own if the prefetch fails.
      }
    }, 1200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [perVisitor, qc, site.id, query]);

  return (
    <BoardShell
      label="Board"
      tabs={[...PRIVATE_TABS]}
      tab={tab}
      onTab={setTab}
      search={search}
      onSearch={setSearch}
      searchPlaceholder={searchPlaceholder(tab)}
    >
      {tab === "sources" && <TrafficTab siteId={site.id} query={query} kind="source" search={search} onSelect={(v) => addFilter("source", v)} />}
      {tab === "pages" && <TrafficTab siteId={site.id} query={query} kind="page" search={search} onSelect={(v) => addFilter("page", v)} />}
      {tab === "countries" && (
        <TrafficTab siteId={site.id} query={query} kind="country" search={search} onSelect={(v) => addFilter("country", v)} />
      )}
      {tab === "devices" && <TrafficTab siteId={site.id} query={query} kind="device" search={search} onSelect={(v) => addFilter("device", v)} />}
      {tab === "goal" && <GoalTab site={site} query={query} search={search} />}
      {tab === "revenue" && <RevenueTab siteId={site.id} query={query} search={search} currency={site.currency} />}
      {tab === "funnel" && <FunnelTab siteId={site.id} query={query} />}
      {tab === "search" && <SearchTab siteId={site.id} query={query} search={search} canManage={canManage} />}
      {tab === "user" &&
        (perVisitor ? (
          <UserTab site={site} query={query} search={search} onOpen={setOpen} />
        ) : (
          <PerVisitorOff siteId={site.id} />
        ))}
      {tab === "journey" &&
        (perVisitor ? (
          <JourneyTab site={site} query={query} search={search} onOpen={setOpen} />
        ) : (
          <PerVisitorOff siteId={site.id} />
        ))}
      {open && <PersonSheet site={site} query={query} personKey={open} onClose={() => setOpen(null)} />}
      <QuestToast siteId={site.id} />
    </BoardShell>
  );
}

function PerVisitorOff({ siteId }: { siteId: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
      <p className="font-semibold">Single visitors are hidden on this site</p>
      <p className="max-w-md text-sm text-muted">
        To protect privacy, groups smaller than the minimum group size are hidden, so reports never show one person. Set the minimum
        group size to 1 to see visitors one by one.
      </p>
      <Link href={`/app/sites/${siteId}/settings`} className="mt-1 text-sm font-semibold text-accent hover:underline">
        Open privacy settings
      </Link>
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="px-6 py-14 text-center text-sm text-muted">{children}</p>;
}

// --- Goal ---

function GoalTab({ site, query, search }: { site: Site; query: string; search: string }) {
  const series = useGoalSeries(site.id, query);
  // If the daily series can't be loaded (for example an API that predates
  // it), fall back to per-goal totals so goals never look missing.
  const totals = useQuery({
    queryKey: ["stats", site.id, "stats/goals", query],
    queryFn: () => api<{ goals: GoalStat[] }>("GET", `/api/v1/sites/${site.id}/stats/goals?${query}`),
    enabled: !!series.error,
  });
  const fallback = !!series.error;
  const all = useMemo(() => {
    const list: GoalSeries[] = fallback
      ? (totals.data?.goals ?? []).map((g) => ({ id: g.id, name: g.name, kind: g.kind, visitors: g.visitors, points: [] }))
      : (series.data?.goals ?? []);
    return [...list].sort((a, b) => (b.visitors ?? -1) - (a.visitors ?? -1));
  }, [fallback, series.data, totals.data]);
  if (series.isPending || (fallback && totals.isPending)) return <Spinner />;
  if (fallback && totals.error) return <Empty>Couldn&rsquo;t load goals: {totals.error.message}</Empty>;
  if (all.length === 0)
    return (
      <Empty>
        No goals yet.{" "}
        <Link href={`/app/sites/${site.id}/settings`} className="font-semibold text-accent hover:underline">
          Add a goal
        </Link>{" "}
        to track signups, purchases or any page.
      </Empty>
    );
  return <GoalPanel goals={all} timezone={site.timezone} search={search} noChart={fallback} fading={series.isPlaceholderData} />;
}

// GoalPanel draws the goals chart and ranked list from data (the landing
// page demo passes sample goals). goals must be sorted, most reached first.
export function GoalPanel({
  goals: all,
  timezone,
  search,
  noChart,
  fading,
}: {
  goals: GoalSeries[];
  timezone: string;
  search: string;
  noChart?: boolean;
  fading?: boolean;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const colorOf = (id: string) => {
    const i = all.findIndex((g) => g.id === id);
    return i >= 0 && i < GOAL_COLORS.length ? GOAL_COLORS[i] : null;
  };
  const shown = all.filter((g) => g.name.toLowerCase().includes(search.trim().toLowerCase()));
  const max = Math.max(1, ...all.map((g) => g.visitors ?? 0));

  return (
    <div className={cx("grid gap-4 lg:grid-cols-[1fr_22rem]", fading && "opacity-60")}>
      {noChart ? (
        <div className="flex min-h-[200px] items-center justify-center rounded-2xl border border-dashed border-border px-6 text-center text-sm text-muted">
          The daily goal chart needs the latest API version. Totals are shown on the right.
        </div>
      ) : (
        <GoalLinesChart goals={shown} colorOf={colorOf} highlight={hovered ?? picked} timezone={timezone} />
      )}
      <ul className="flex max-h-[300px] flex-col gap-1.5 overflow-y-auto rounded-2xl border border-border bg-surface-2/40 p-2">
        {shown.map((g) => {
          const color = colorOf(g.id);
          const active = picked === g.id;
          return (
            <li key={g.id}>
              <button
                onClick={() => setPicked(active ? null : g.id)}
                onMouseEnter={() => setHovered(g.id)}
                onMouseLeave={() => setHovered(null)}
                aria-pressed={active}
                className={cx(
                  "relative flex w-full items-center justify-between gap-3 overflow-hidden rounded-lg px-3 py-2 text-left text-sm",
                  active ? "ring-1 ring-accent" : "hover:bg-surface",
                )}
              >
                <span
                  aria-hidden
                  className="absolute inset-y-0 left-0 rounded-lg opacity-20"
                  style={{ width: `${((g.visitors ?? 0) / max) * 100}%`, background: color ?? "var(--muted)" }}
                />
                <span className="relative flex min-w-0 items-center gap-2">
                  <span aria-hidden className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: color ?? "var(--muted)" }} />
                  <span className="truncate font-medium">{g.name}</span>
                </span>
                <span className="relative shrink-0 font-semibold tabular-nums">
                  {g.visitors === null ? <span className="text-xs font-normal text-muted">Not enough data</span> : fmtCompact(g.visitors)}
                </span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">No goal matches.</li>}
      </ul>
    </div>
  );
}

// --- Funnel ---

export function Picker<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | null;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <label className="flex h-9 items-center gap-1.5 self-start rounded-xl border border-border bg-surface-2/60 pr-1 pl-3 text-sm">
      <span className="text-muted">{label}:</span>
      <select
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value as T)}
        className="max-w-48 truncate bg-transparent py-1 font-semibold outline-none"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function FunnelTab({ siteId, query }: { siteId: string; query: string }) {
  const funnels = useFunnels(siteId);
  const [id, setId] = useState<string | null>(null);
  const current = id ?? funnels.data?.[0]?.id ?? null;
  const stats = useFunnelStats(siteId, current, query);
  if (funnels.isPending) return <Spinner />;
  if (!funnels.data?.length)
    return (
      <Empty>
        No funnels yet.{" "}
        <Link href={`/app/sites/${siteId}/funnels`} className="font-semibold text-accent hover:underline">
          Create a funnel
        </Link>{" "}
        to see where visitors drop off.
      </Empty>
    );
  return (
    <FunnelPanel
      steps={stats.data?.steps ?? []}
      loading={stats.isPending}
      fading={stats.isPlaceholderData}
      picker={<Picker label="Funnel" value={current} options={funnels.data.map((f) => ({ value: f.id, label: f.name }))} onChange={setId} />}
    />
  );
}

// FunnelPanel draws a funnel from its steps, with the picker passed in.
export function FunnelPanel({ steps, picker, loading, fading }: { steps: FunnelStep[]; picker: ReactNode; loading?: boolean; fading?: boolean }) {
  const last = steps[steps.length - 1];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {picker}
        {last?.rate != null && <p className="text-right text-sm font-semibold">{(last.rate * 100).toFixed(1)}% conversion rate</p>}
      </div>
      <div className={cx("transition-opacity", fading && "opacity-60")}>{loading ? <Spinner /> : <FunnelFlow steps={steps} />}</div>
    </div>
  );
}

// --- User and Journey ---

function matches(p: Person, search: string) {
  const s = search.trim().toLowerCase();
  if (!s) return true;
  return [visitName(p.key), countryName(p.country), p.source, p.device, p.os, p.browser].some((v) => v.toLowerCase().includes(s));
}

function UserTab({ site, query, search, onOpen }: { site: Site; query: string; search: string; onOpen: (k: string) => void }) {
  const people = usePeople(site.id, query);
  const columns = ["Visitor", "Source", "Spent", "Last seen"];
  if (people.isPending) return <SkeletonTable columns={columns} />;
  if (!people.data?.enabled) return <PerVisitorOff siteId={site.id} />;
  return (
    <PeopleList
      kind="user"
      people={people.data.people ?? []}
      search={search}
      currency={people.data.currency ?? site.currency}
      timezone={site.timezone}
      loading={people.isPlaceholderData}
      onOpen={onOpen}
    />
  );
}

// PeopleList is the visitor table: "user" lists visitors, "journey" lists
// those who reached a goal. The landing page demo passes sample people and no
// onOpen (no timeline there).
export function PeopleList({
  kind,
  people,
  search,
  currency,
  timezone,
  loading,
  onOpen,
}: {
  kind: "user" | "journey";
  people: Person[];
  search: string;
  currency: string;
  timezone: string;
  loading?: boolean;
  onOpen?: (key: string) => void;
}) {
  const list = people.filter((p) => matches(p, search));
  const spent = (p: Person) => <span className="tabular-nums">{p.spent ? fmtMoney(p.spent, currency) : "–"}</span>;
  if (kind === "user")
    return (
      <PeopleTable
        loading={!!loading}
        columns={["Visitor", "Source", "Spent", "Last seen"]}
        empty="No visitors in this period."
        people={list}
        render={(p) => [
          <Who key="who" p={p} />,
          <Source key="src" source={p.source} />,
          <span key="spent">{spent(p)}</span>,
          <When key="when" iso={p.last_seen} timezone={timezone} active={p.active} />,
        ]}
        onOpen={onOpen}
      />
    );
  return (
    <PeopleTable
      loading={!!loading}
      columns={["Visitor", "Source", "Spent", "Time to complete", "Completed at"]}
      empty="Nobody reached this goal in this period."
      people={list}
      render={(p) => [
        <Who key="who" p={p} />,
        <Source key="src" source={p.source} />,
        <span key="spent">{spent(p)}</span>,
        <span key="ttc">{p.completed_at ? humanDuration(new Date(p.completed_at).getTime() - new Date(p.first_seen).getTime()) : "–"}</span>,
        <When key="when" iso={p.completed_at ?? p.last_seen} timezone={timezone} active={p.active} />,
      ]}
      onOpen={onOpen}
    />
  );
}

function JourneyTab({ site, query, search, onOpen }: { site: Site; query: string; search: string; onOpen: (k: string) => void }) {
  const goals = useGoals(site.id);
  const [id, setId] = useState<string | null>(null);
  const current = id ?? goals.data?.[0]?.id ?? null;
  const people = useConverters(site.id, current, query);
  const columns = ["Visitor", "Source", "Spent", "Time to complete", "Completed at"];
  if (goals.isPending) return <SkeletonTable columns={columns} />;
  if (!goals.data?.length)
    return (
      <Empty>
        Add a goal in{" "}
        <Link href={`/app/sites/${site.id}/settings`} className="font-semibold text-accent hover:underline">
          settings
        </Link>{" "}
        to see who reached it and how.
      </Empty>
    );
  return (
    <div className="flex flex-col gap-3">
      <Picker label="Goal" value={current} options={goals.data.map((g) => ({ value: g.id, label: g.name }))} onChange={setId} />
      {people.isPending ? (
        <SkeletonTable columns={columns} />
      ) : people.data && !people.data.enabled ? (
        <PerVisitorOff siteId={site.id} />
      ) : (
        <PeopleList
          kind="journey"
          people={people.data?.people ?? []}
          search={search}
          currency={people.data?.currency ?? site.currency}
          timezone={site.timezone}
          loading={people.isPlaceholderData}
          onOpen={onOpen}
        />
      )}
    </div>
  );
}

// Rows drawn at first; the rest appear with "Show more", which keeps the
// first paint quick (each row has an avatar and several icons).
const PAGE = 30;

function PeopleTable({
  columns,
  people,
  render,
  empty,
  loading,
  onOpen,
}: {
  columns: string[];
  people: Person[];
  render: (p: Person) => ReactNode[];
  empty: string;
  loading: boolean;
  onOpen?: (key: string) => void;
}) {
  const [shown, setShown] = useState(PAGE);
  if (people.length === 0) return <Empty>{empty}</Empty>;
  const rows = people.slice(0, shown).map((person) => ({ person, cells: render(person) }));
  return (
    <div className={cx("max-h-[440px] overflow-auto transition-opacity", loading && "opacity-60")}>
      {/* On phones each row is one block: the visitor, with the other
          columns tucked under the name. */}
      <table className="w-full text-sm sm:min-w-[640px]">
        <thead className="sticky top-0 z-10 bg-surface">
          <tr className="text-left text-xs font-semibold text-muted">
            {columns.map((c, i) => (
              <th
                key={c}
                className={cx("px-3 py-2 font-semibold", i === 0 && "sm:w-[45%]", i > 0 && "max-sm:hidden")}
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ person, cells }) => (
            <tr
              key={person.key}
              tabIndex={onOpen ? 0 : undefined}
              onClick={onOpen && (() => onOpen(person.key))}
              onKeyDown={onOpen && ((e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen(person.key)))}
              className={cx(
                "border-t border-border/60",
                onOpen && "cursor-pointer hover:bg-surface-2/60 focus-visible:bg-surface-2/60 focus-visible:outline-none",
              )}
            >
              {cells.map((c, i) => (
                <td
                  key={i}
                  className={cx("px-3 py-3 align-middle max-sm:px-2", i > 0 && "max-sm:hidden")}
                >
                  {c}
                  {i === 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 pl-14 text-xs sm:hidden">{cells.slice(1)}</div>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {people.length > shown && (
        <div className="flex justify-center py-3">
          <button
            type="button"
            onClick={() => setShown((n) => n + PAGE)}
            className="rounded-full border border-border px-4 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-text"
          >
            Show more ({people.length - shown} left)
          </button>
        </div>
      )}
    </div>
  );
}

// SkeletonTable holds the table's shape while it loads, so the card doesn't
// jump and it's clear something is coming.
function SkeletonTable({ columns }: { columns: string[] }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="overflow-hidden">
      <div className="flex gap-3 px-3 py-2">
        {columns.map((c, i) => (
          <span key={c} className={cx("text-xs font-semibold text-muted", i === 0 ? "w-[45%]" : "flex-1")}>
            {c}
          </span>
        ))}
      </div>
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="flex animate-pulse items-center gap-3 border-t border-border/60 px-3 py-3 motion-reduce:animate-none">
          <span className="flex w-[45%] items-center gap-3">
            <span className="size-11 shrink-0 rounded-full bg-surface-2" />
            <span className="flex flex-1 flex-col gap-2">
              <span className="h-3 w-28 rounded bg-surface-2" />
              <span className="h-2.5 w-48 max-w-full rounded bg-surface-2" />
            </span>
          </span>
          {columns.slice(1).map((c) => (
            <span key={c} className="h-3 flex-1 rounded bg-surface-2" />
          ))}
        </div>
      ))}
    </div>
  );
}

function Avatar({ seed, size = "size-11" }: { seed: string; size?: string }) {
  return (
    <span
      aria-hidden
      className={cx("block shrink-0 overflow-hidden rounded-full bg-surface-2 [&>svg]:size-full", size)}
      dangerouslySetInnerHTML={{ __html: avatarSvg(seed) }}
    />
  );
}

function Traits({ p }: { p: Person }) {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
      {p.country && (
        <span className="inline-flex items-center gap-1.5">
          <Flag code={p.country} />
          {countryName(p.country)}
        </span>
      )}
      {p.device && (
        <span className="inline-flex items-center gap-1.5 capitalize">
          <DimIcon dim="device" value={p.device} />
          {p.device}
        </span>
      )}
      {p.os && (
        <span className="inline-flex items-center gap-1.5 max-sm:hidden">
          <DimIcon dim="os" value={p.os} />
          {p.os}
        </span>
      )}
      {p.browser && (
        <span className="inline-flex items-center gap-1.5 max-sm:hidden">
          <DimIcon dim="browser" value={p.browser} />
          {p.browser}
        </span>
      )}
    </span>
  );
}

function Who({ p }: { p: Person }) {
  return (
    <span className="flex items-center gap-3">
      <Avatar seed={p.key} />
      <span className="min-w-0">
        <span className="flex items-center gap-2">
          <span className="truncate font-semibold text-text lowercase">{visitName(p.key)}</span>
          {p.customer && (
            <span className="rounded border border-series-3/50 px-1.5 py-0.5 text-[11px] font-medium text-series-3">Customer</span>
          )}
        </span>
        <Traits p={p} />
      </span>
    </span>
  );
}

function Source({ source }: { source: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <DimIcon dim="source" value={source} />
      {source}
    </span>
  );
}

function when(iso: string, timezone: string) {
  const d = new Date(iso);
  const day = (x: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(x);
  const time = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", timeZone: timezone }).format(d);
  const today = day(new Date());
  const yesterday = day(new Date(Date.now() - 86_400_000));
  if (day(d) === today) return `Today at ${time}`;
  if (day(d) === yesterday) return `Yesterday at ${time}`;
  return `${new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: timezone }).format(d)} at ${time}`;
}

function When({ iso, timezone, active }: { iso: string; timezone: string; active: boolean[] }) {
  return (
    <span className="flex flex-col gap-1.5">
      <span className="whitespace-nowrap">{when(iso, timezone)}</span>
      <span className="flex gap-1" aria-label={`Active ${active.filter(Boolean).length} of the last 7 days`}>
        {active.map((a, i) => (
          <span key={i} aria-hidden className={cx("size-2 rounded-full", a ? "bg-series-1" : "bg-border")} />
        ))}
      </span>
    </span>
  );
}

function humanDuration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} seconds`;
  const m = Math.round(s / 60);
  if (m < 60) return m === 1 ? "1 minute" : `${m} minutes`;
  const h = Math.round(m / 60);
  if (h < 48) return h === 1 ? "1 hour" : `${h} hours`;
  return `${Math.round(h / 24)} days`;
}

// --- Visitor timeline ---

function PersonSheet({ site, query, personKey, onClose }: { site: Site; query: string; personKey: string; onClose: () => void }) {
  const tl = useTimeline(site.id, personKey, query);
  const dialog = useRef<HTMLDialogElement>(null);
  const [newestFirst, setNewestFirst] = useState(false);
  const [view, setView] = useState<"timeline" | "replay">("timeline");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const t = tl.data?.timeline;
  const events = t ? (newestFirst ? [...t.events].reverse() : t.events) : [];
  const currency = tl.data?.currency ?? site.currency;

  const dayOf = (iso: string) =>
    new Intl.DateTimeFormat("en", { weekday: "long", month: "short", day: "numeric", year: "numeric", timeZone: site.timezone }).format(
      new Date(iso),
    );
  const timeOf = (iso: string) =>
    new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", timeZone: site.timezone }).format(new Date(iso));

  const copy = () => {
    if (!t) return;
    const text = t.events.map((e) => `${dayOf(e.ts)} ${timeOf(e.ts)}  ${describe(e).text}`).join("\n");
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current?.close()}
      aria-label="Visitor timeline"
      className="mx-auto mt-auto mb-0 h-[85vh] w-full max-w-6xl rounded-t-3xl border-0 bg-surface p-0 text-text shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-sm"
    >
      <div className="flex h-full flex-col">
        <div className="flex justify-center pt-3">
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()} className="h-1.5 w-12 rounded-full bg-border" />
        </div>
        {tl.isPending ? (
          <Spinner />
        ) : !t ? (
          <Empty>This visitor has no activity in the selected period.</Empty>
        ) : (
          <div className="grid min-h-0 flex-1 gap-6 p-6 md:grid-cols-[18rem_1fr]">
            <aside className="flex flex-col gap-4">
              <Avatar seed={t.person.key} size="size-24" />
              <div>
                <p className="flex items-center gap-2 text-lg font-bold lowercase">
                  {visitName(t.person.key)}
                  {t.person.customer && (
                    <span className="rounded border border-series-3/50 px-1.5 py-0.5 text-[11px] font-medium text-series-3 normal-case">
                      Customer
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted">Name generated from an anonymous ID; it changes when the visitor&rsquo;s ID does.</p>
              </div>
              <ul className="flex flex-col gap-2.5 text-sm">
                {t.person.country && (
                  <li className="flex items-center gap-2.5">
                    <Flag code={t.person.country} />
                    {countryName(t.person.country)}
                    {t.person.region && `, ${t.person.region}`}
                  </li>
                )}
                {t.person.device && (
                  <li className="flex items-center gap-2.5 capitalize">
                    <DimIcon dim="device" value={t.person.device} />
                    {t.person.device}
                  </li>
                )}
                {t.person.os && (
                  <li className="flex items-center gap-2.5">
                    <DimIcon dim="os" value={t.person.os} />
                    {t.person.os}
                  </li>
                )}
                {t.person.browser && (
                  <li className="flex items-center gap-2.5">
                    <DimIcon dim="browser" value={t.person.browser} />
                    {t.person.browser}
                  </li>
                )}
              </ul>
              <dl className="grid grid-cols-2 gap-y-1.5 text-sm">
                <dt className="text-muted">Pages viewed</dt>
                <dd className="text-right tabular-nums">{t.person.pageviews}</dd>
                <dt className="text-muted">Spent</dt>
                <dd className="text-right tabular-nums">{t.person.spent ? fmtMoney(t.person.spent, currency) : "–"}</dd>
                <dt className="text-muted">First seen</dt>
                <dd className="text-right">{when(t.person.first_seen, site.timezone)}</dd>
              </dl>
            </aside>
            <section className="flex min-h-0 flex-col">
              <div className="mb-2 flex items-center justify-end gap-4 text-xs font-semibold tracking-wide text-muted uppercase">
                <div className="mr-auto flex rounded-lg bg-surface-2 p-0.5 normal-case" role="tablist" aria-label="View">
                  {(["timeline", "replay"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      role="tab"
                      aria-selected={view === v}
                      onClick={() => setView(v)}
                      className={cx("rounded-md px-3 py-1 capitalize", view === v ? "bg-surface text-text shadow-sm" : "hover:text-text")}
                    >
                      {v}
                    </button>
                  ))}
                </div>
                {view === "timeline" && (
                  <>
                <button type="button" onClick={() => setNewestFirst((v) => !v)} className="hover:text-text">
                  ⇅ {newestFirst ? "Newest first" : "Oldest first"}
                </button>
                <button type="button" onClick={copy} className="hover:text-text">
                  {copied ? "Copied" : "Copy"}
                </button>
                  </>
                )}
              </div>
              {view === "replay" ? (
                <VisitReplay siteId={site.id} events={t.events} timezone={site.timezone} />
              ) : (
              <ol className="min-h-0 flex-1 overflow-y-auto pr-2">
                {events.map((e, i) => {
                  const newDay = i === 0 || dayOf(events[i - 1].ts) !== dayOf(e.ts);
                  return (
                    <li key={i}>
                      {newDay && (
                        <p className="sticky top-0 z-10 my-2 rounded-xl bg-surface-2 py-2.5 text-center text-sm font-semibold">{dayOf(e.ts)}</p>
                      )}
                      <EventRow e={e} time={timeOf(e.ts)} />
                    </li>
                  );
                })}
              </ol>
              )}
            </section>
          </div>
        )}
      </div>
    </dialog>
  );
}

function describe(e: TimelineEvent): { icon: string; text: string; code?: string } {
  if (e.name === "pageview") return { icon: "view", text: `Viewed page ${e.path}`, code: e.path };
  if (e.name === "$scroll") return { icon: "scroll", text: `Scrolled ${e.props?.depth ?? "?"}% of ${e.path}`, code: e.path };
  if (e.name === "$purchase") return { icon: "buy", text: "Made a purchase" };
  return { icon: "event", text: `Triggered event ${e.name}`, code: e.name };
}

const EVENT_ICONS: Record<string, string> = {
  found: "M11 19a8 8 0 100-16 8 8 0 000 16zm10 2l-4.3-4.3",
  view: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zm10 3a3 3 0 100-6 3 3 0 000 6z",
  event: "M12 22a10 10 0 100-20 10 10 0 000 20zm0-4a6 6 0 100-12 6 6 0 000 12zm0-4a2 2 0 100-4 2 2 0 000 4z",
  scroll: "M12 3v18m-5-5l5 5 5-5M7 8l5-5 5 5",
  buy: "M3 3h2l2.4 12.2a2 2 0 002 1.8h8.2a2 2 0 002-1.6L21 8H6m3 13a1 1 0 100-2 1 1 0 000 2zm9 0a1 1 0 100-2 1 1 0 000 2z",
};

function EventIcon({ name }: { name: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0 text-muted">
      <path d={EVENT_ICONS[name]} />
    </svg>
  );
}

function EventRow({ e, time }: { e: TimelineEvent; time: string }) {
  const [open, setOpen] = useState(false);
  const d = describe(e);
  const props = Object.entries(e.props ?? {}).filter(([k]) => !(e.name === "$scroll" && k === "depth"));
  return (
    <>
      {e.landing && (
        <div className="flex items-center gap-3 px-2 py-3 text-sm">
          <EventIcon name="found" />
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-muted">
            Arrived via
            <span className="inline-flex items-center gap-1.5 rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-xs text-text">
              <DimIcon dim="source" value={e.source ?? "Direct"} />
              {e.referrer || e.source || "Direct"}
            </span>
          </span>
          <span className="shrink-0 text-muted">{time}</span>
        </div>
      )}
      <div className="flex items-start gap-3 px-2 py-3 text-sm">
        <span className="pt-0.5">
          <EventIcon name={d.icon} />
        </span>
        <div className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5 text-muted">
            {e.name === "pageview" ? "Viewed page" : e.name === "$scroll" ? `Scrolled ${e.props?.depth ?? "?"}% of` : e.name === "$purchase" ? "Made a purchase" : "Triggered event"}
            {d.code && <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-xs text-text">{d.code}</code>}
            {props.length > 0 && (
              <button type="button" onClick={() => setOpen((v) => !v)} className="font-medium text-text hover:text-accent" aria-expanded={open}>
                ({props.length}) {props.length === 1 ? "parameter" : "parameters"} {open ? "▴" : "▾"}
              </button>
            )}
          </span>
          {open && (
            <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 rounded-lg bg-surface-2/60 p-2.5 font-mono text-xs">
              {props.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted">{k}</dt>
                  <dd className="break-all">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <span className="shrink-0 text-muted">{time}</span>
      </div>
    </>
  );
}
