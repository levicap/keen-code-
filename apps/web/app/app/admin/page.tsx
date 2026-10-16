"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Alert, Card, Mascot, Spinner, cx } from "@/components/ui";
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
      <Card className="mx-auto flex max-w-md flex-col items-center p-8 text-center">
        <Mascot className="mb-3 w-24" />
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
    <div className="flex flex-col gap-[18px]">
      <div>
        <h1 className="text-[28px] font-bold tracking-[-0.02em]">Platform admin</h1>
        <p className="mt-1 text-[14.5px] text-muted">Keen Analytics&rsquo; own users, workspaces and traffic. Refreshes every minute.</p>
      </div>

      <Card className="grid grid-cols-2 p-1.5 sm:grid-cols-4 xl:grid-cols-8">
        <Tile label="Users" value={fmtInt(s.totals.users)} note={`${fmtInt(s.totals.verified)} verified`} />
        <Tile label="New today" value={fmtInt(s.new_users.day)} />
        <Tile label="New, 7 days" value={fmtInt(s.new_users.week)} />
        <Tile
          label="New, 30 days"
          value={fmtInt(s.new_users.month)}
          note={growth === null ? "no previous month" : `${growth >= 0 ? "↑" : "↓"} ${Math.abs(growth)}% vs previous 30 days`}
          noteTone={growth === null ? undefined : growth >= 0 ? "text-good" : "text-danger"}
        />
        <Tile label="Workspaces" value={fmtInt(s.totals.orgs)} note={`${s.totals.trialing} trialing · ${s.totals.paying} paying`} />
        <Tile label="Sites" value={fmtInt(s.totals.sites)} note={`${s.activity.active_sites_7d} active in 7 days`} />
        <Tile label="Events, 7 days" value={fmtCompact(s.activity.events_7d)} />
        <Tile label="Pageviews, 7 days" value={fmtCompact(s.activity.pageviews_7d)} />
      </Card>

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
              <thead className="text-xs tracking-[0.04em] text-muted uppercase">
                <tr className="border-b border-border/60">
                  <th className="py-2 pr-3 font-medium">User</th>
                  <th className="py-2 pr-3 font-medium whitespace-nowrap">Signed up</th>
                  <th className="py-2 pr-3 font-medium">Method</th>
                  <th className="py-2 text-right font-medium">Sites</th>
                </tr>
              </thead>
              <tbody>
                {s.recent_users.map((u) => (
                  <tr key={u.email} className="border-b border-border/60 last:border-0">
                    <td className="h-12 max-w-64 py-1.5 pr-3">
                      <span className="block truncate font-medium">{u.name || u.email}</span>
                      {u.name && <span className="block truncate text-xs text-muted">{u.email}</span>}
                    </td>
                    <td className="pr-3 whitespace-nowrap text-muted tabular-nums">{when(u.created_at)}</td>
                    <td className="pr-3 whitespace-nowrap">
                      <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-medium">{u.google ? "Google" : "Email"}</span>
                      {!u.verified && !u.google && (
                        <span className="ml-1.5 rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-semibold text-warning">unverified</span>
                      )}
                    </td>
                    <td className="text-right tabular-nums">{u.sites}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <div className="flex flex-col gap-5">
          <Panel title="Plans">
            <ul className="divide-y divide-border/60 text-sm">
              {s.plans.map((p) => (
                <li key={`${p.plan}-${p.status}`} className="flex h-11 items-center justify-between">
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
              <ul className="divide-y divide-border/60 text-sm">
                {s.top_sites!.map((t) => (
                  <li key={t.site_id} className="flex min-h-12 items-center justify-between gap-3 py-1.5">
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

function Tile({ label, value, note, noteTone }: { label: string; value: string; note?: string; noteTone?: string }) {
  return (
    <div className="min-w-0 px-4 py-4">
      <p className="truncate text-[13px] text-muted">{label}</p>
      <p className="mt-1 text-[26px] font-semibold tracking-[-0.02em] tabular-nums">{value}</p>
      {note && <p className={cx("mt-0.5 truncate text-[11.5px]", noteTone ?? "text-muted")}>{note}</p>}
    </div>
  );
}

function Panel({ title, note, className, children }: { title: string; note?: string; className?: string; children: ReactNode }) {
  return (
    <Card className={cx("min-w-0 p-5", className)}>
      <h2 className="text-[15px] font-semibold">{title}</h2>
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
            <div className="w-full rounded-t-[3px] bg-series-1/60 group-hover:bg-series-1" style={{ height: `${(p.a / max) * 100}%` }} />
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
