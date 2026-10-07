"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Alert, Card, Spinner, cx } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { fmtCompact, fmtInt } from "@/lib/stats";

// Platform admin: Keen Analytics' own numbers (users, organizations, sites,
// plans, traffic), for the accounts in KEEN_PLATFORM_ADMINS. Others get a 404.

type Stats = {
  totals: { users: number; verified: number; google_users: number; orgs: number; sites: number; trialing: number; paying: number };
  new_users: { day: number; week: number; month: number; previous_month: number };
  days: { day: string; users: number; sites: number }[];
  plans: { plan: string; status: string; orgs: number }[];
  recent_users: { email: string; name: string; created_at: string; google: boolean; verified: boolean; sites: number }[];
  activity: {
    active_sites_7d: number;
    events_7d: number;
    pageviews_7d: number;
    days: { day: string; events: number; sites: number }[] | null;
  };
  top_sites: { site_id: string; name: string; domain: string; events: number }[] | null;
  activity_error?: string;
};

export default function AdminPage() {
  const stats = useQuery({
    queryKey: ["admin-stats"],
    queryFn: () => api<Stats>("GET", "/api/v1/admin/stats"),
    retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 2,
    refetchInterval: 60_000,
  });

  if (stats.isPending) return <Spinner />;
  if (stats.error) {
    return stats.error instanceof ApiError && stats.error.status === 404 ? (
      <Card className="mx-auto max-w-md p-8 text-center">
        <p className="font-semibold">Page not found</p>
        <Link href="/app" className="mt-3 inline-block text-sm text-accent underline">
          Back to projects
        </Link>
      </Card>
    ) : (
      <Alert>{stats.error.message}</Alert>
    );
  }
  const s = stats.data;
  const growth =
    s.new_users.previous_month > 0
      ? Math.round(((s.new_users.month - s.new_users.previous_month) / s.new_users.previous_month) * 100)
      : null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Platform admin</h1>
        <p className="mt-1 text-sm text-muted">Keen Analytics&rsquo; own users, workspaces and traffic. Refreshes every minute.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        <Tile label="Users" value={fmtInt(s.totals.users)} note={`${fmtInt(s.totals.verified)} verified`} tone="bg-accent-soft/60" />
        <Tile label="New today" value={fmtInt(s.new_users.day)} tone="bg-good/5" />
        <Tile label="New, 7 days" value={fmtInt(s.new_users.week)} tone="bg-good/5" />
        <Tile
          label="New, 30 days"
          value={fmtInt(s.new_users.month)}
          note={growth === null ? "no previous month" : `${growth >= 0 ? "↑" : "↓"} ${Math.abs(growth)}% vs previous 30 days`}
          noteTone={growth === null ? undefined : growth >= 0 ? "text-good" : "text-danger"}
          tone="bg-good/5"
        />
        <Tile label="Workspaces" value={fmtInt(s.totals.orgs)} note={`${s.totals.trialing} trialing · ${s.totals.paying} paying`} tone="bg-sky-500/5" />
        <Tile label="Sites" value={fmtInt(s.totals.sites)} note={`${s.activity.active_sites_7d} active in 7 days`} tone="bg-sky-500/5" />
        <Tile label="Events, 7 days" value={fmtCompact(s.activity.events_7d)} tone="bg-warning/5" />
        <Tile label="Pageviews, 7 days" value={fmtCompact(s.activity.pageviews_7d)} tone="bg-warning/5" />
      </div>

      {s.activity_error && <Alert kind="info">{s.activity_error}</Alert>}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title="New users per day" note="Last 30 days, UTC. Darker: sites created.">
          <Bars
            points={s.days.map((d) => ({ day: d.day, a: d.users, b: d.sites }))}
            labelA="users"
            labelB="sites"
          />
        </Panel>
        <Panel title="Events collected per day" note="Every site, last 30 days.">
          <Bars points={(s.activity.days ?? []).map((d) => ({ day: d.day, a: d.events, b: null }))} labelA="events" />
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Panel title="Recent sign-ups" className="lg:col-span-2">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-2 pr-3 font-medium">User</th>
                  <th className="py-2 pr-3 font-medium">Signed up</th>
                  <th className="py-2 pr-3 font-medium">Method</th>
                  <th className="py-2 text-right font-medium">Sites</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {s.recent_users.map((u) => (
                  <tr key={u.email}>
                    <td className="max-w-64 py-2 pr-3">
                      <span className="block truncate font-medium">{u.name || u.email}</span>
                      {u.name && <span className="block truncate text-xs text-muted">{u.email}</span>}
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap text-muted">{when(u.created_at)}</td>
                    <td className="py-2 pr-3">
                      <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-xs">{u.google ? "Google" : "Email"}</span>
                      {!u.verified && !u.google && <span className="ml-1.5 text-xs text-warning">unverified</span>}
                    </td>
                    <td className="py-2 text-right tabular-nums">{u.sites}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <div className="flex flex-col gap-5">
          <Panel title="Plans">
            <ul className="divide-y divide-border/70 text-sm">
              {s.plans.map((p) => (
                <li key={`${p.plan}-${p.status}`} className="flex items-center justify-between py-2">
                  <span className="capitalize">
                    {p.plan}
                    {p.status !== p.plan && <span className="text-xs text-muted"> · {p.status.replace("_", " ")}</span>}
                  </span>
                  <span className="font-semibold tabular-nums">{fmtInt(p.orgs)}</span>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Busiest sites" note="Events in the last 7 days.">
            {(s.top_sites ?? []).length === 0 ? (
              <p className="py-4 text-center text-xs text-muted">No traffic yet.</p>
            ) : (
              <ul className="divide-y divide-border/70 text-sm">
                {s.top_sites!.map((t) => (
                  <li key={t.site_id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{t.name}</span>
                      {t.domain && <span className="block truncate text-xs text-muted">{t.domain}</span>}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">{fmtCompact(t.events)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

function when(iso: string) {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

function Tile({ label, value, note, noteTone, tone }: { label: string; value: string; note?: string; noteTone?: string; tone: string }) {
  return (
    <div className={cx("rounded-2xl border border-border/70 p-4 shadow-sm", tone)}>
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-1 text-2xl font-extrabold tracking-tight tabular-nums">{value}</p>
      {note && <p className={cx("mt-0.5 truncate text-[11px]", noteTone ?? "text-muted")}>{note}</p>}
    </div>
  );
}

function Panel({ title, note, className, children }: { title: string; note?: string; className?: string; children: ReactNode }) {
  return (
    <Card className={cx("rounded-3xl p-5 shadow-sm", className)}>
      <h2 className="text-sm font-bold tracking-tight">{title}</h2>
      {note && <p className="mt-0.5 text-xs text-muted">{note}</p>}
      <div className="mt-3">{children}</div>
    </Card>
  );
}

// Bars: one bar per day (a), with an optional darker overlay (b).
function Bars({ points, labelA, labelB }: { points: { day: string; a: number; b: number | null }[]; labelA: string; labelB?: string }) {
  if (points.length === 0) return <p className="py-10 text-center text-xs text-muted">No data yet.</p>;
  const max = Math.max(1, ...points.map((p) => p.a));
  const fmtDay = (d: string) => new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(d));
  return (
    <div>
      <div className="flex h-40 items-end gap-[3px] border-b border-border">
        {points.map((p) => (
          <div
            key={p.day}
            title={`${fmtDay(p.day)}: ${fmtInt(p.a)} ${labelA}${p.b !== null && labelB ? `, ${fmtInt(p.b)} ${labelB}` : ""}`}
            className="group relative flex h-full flex-1 items-end"
          >
            <div className="w-full rounded-t-[3px] bg-series-1/70 group-hover:bg-series-1" style={{ height: `${(p.a / max) * 100}%` }} />
            {p.b !== null && p.b > 0 && (
              <div className="absolute bottom-0 w-full rounded-t-[3px] bg-accent-strong" style={{ height: `${(Math.min(p.b, p.a || p.b) / max) * 100}%` }} />
            )}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[10px] text-muted">
        <span>{fmtDay(points[0].day)}</span>
        <span>
          peak {fmtInt(max)} {labelA}
        </span>
        <span>{fmtDay(points[points.length - 1].day)}</span>
      </div>
    </div>
  );
}
