"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Card, cx } from "@/components/ui";
import { fmtInt, fmtPct } from "@/lib/stats";

// Pieces of the site dashboard shared by the private dashboard, the public
// dashboard and the landing page's demo, so all three look the same.

export const ICONS = {
  people: "M16 19v-1a4 4 0 00-4-4H8a4 4 0 00-4 4v1M10 10a3 3 0 100-6 3 3 0 000 6zm10 9v-1a4 4 0 00-3-3.9M16 4.1a3 3 0 010 5.8",
  bag: "M6 7h12l1 13H5L6 7zm3 0V6a3 3 0 016 0v1",
  target: "M12 21a9 9 0 100-18 9 9 0 000 18zm0-4a5 5 0 100-10 5 5 0 000 10zm0-4a1 1 0 100-2 1 1 0 000 2z",
  coins: "M12 8c-3.3 0-6-1.1-6-2.5S8.7 3 12 3s6 1.1 6 2.5S15.3 8 12 8zm-6-2.5v6C6 12.9 8.7 14 12 14s6-1.1 6-2.5v-6M6 11.5v6C6 18.9 8.7 20 12 20s6-1.1 6-2.5v-6",
  percent: "M19 5L5 19M7 9a2 2 0 100-4 2 2 0 000 4zm10 10a2 2 0 100-4 2 2 0 000 4z",
  clock: "M12 21a9 9 0 100-18 9 9 0 000 18zm0-13v4l3 2",
  trend: "M3 17l6-6 4 4 8-8m0 0h-5m5 0v5",
  down: "M3 7l6 6 4-4 8 8m0 0h-5m5 0v-5",
  link: "M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1",
  bulb: "M9 18h6M10 22h4M12 2a7 7 0 00-4 12.7V17h8v-2.3A7 7 0 0012 2z",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3zm7 12l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z",
} as const;

export function PanelIcon({ d, tone, big = false }: { d: string; tone: string; big?: boolean }) {
  return (
    <span aria-hidden className={cx("flex shrink-0 items-center justify-center", big ? "size-10 rounded-2xl" : "size-8 rounded-xl", tone)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={big ? "size-5" : "size-4"}>
        <path d={d} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

// The KPI cards' icons and tints, by metric.
export const KPI_STYLE = {
  visitors: { icon: "people", bg: "bg-accent-soft/60", tone: "bg-accent-soft text-accent" },
  revenue: { icon: "bag", bg: "bg-sky-500/5", tone: "bg-sky-500/10 text-sky-600" },
  conversion: { icon: "target", bg: "bg-good/5", tone: "bg-good/10 text-good" },
  rpv: { icon: "coins", bg: "bg-warning/5", tone: "bg-warning/10 text-warning" },
  bounce: { icon: "percent", bg: "bg-danger/5", tone: "bg-danger/10 text-danger" },
  session: { icon: "clock", bg: "bg-sky-500/5", tone: "bg-sky-500/10 text-sky-600" },
  online: { icon: "live", bg: "bg-good/5", tone: "bg-good/10 text-good" },
} as const;

// KpiCard: one headline metric in its own tinted card, with an icon.
export function KpiCard({ kind, children }: { kind: keyof typeof KPI_STYLE; children: ReactNode }) {
  const st = KPI_STYLE[kind];
  return (
    <div className={cx("rounded-2xl border border-border/70 p-4 shadow-sm", st.bg)}>
      <span aria-hidden className={cx("mb-3 flex size-8 items-center justify-center rounded-lg", st.tone)}>
        {st.icon === "live" ? (
          <span className="size-3 animate-pulse rounded-full bg-good motion-reduce:animate-none" />
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-4">
            <path d={ICONS[st.icon]} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
      {children}
    </div>
  );
}

// The KPI cards' grid: 7 across on wide screens (4 without revenue).
export function KpiGrid({ wide = true, fading, children }: { wide?: boolean; fading?: boolean; children: ReactNode }) {
  return (
    <div
      className={cx(
        "grid grid-cols-2 gap-3 transition-opacity sm:grid-cols-4",
        wide ? "xl:grid-cols-7" : "xl:grid-cols-4",
        fading && "opacity-60",
      )}
    >
      {children}
    </div>
  );
}

export type InsightPoint = { t: number; visitors: number | null };

export type KeyInsightInput = {
  visitors: number | null;
  previous: number | null;
  bounce: number | null;
  points: InsightPoint[];
  interval: "day" | "hour";
  timezone: string;
  topSource?: { value: string; visitors: number } | null;
};

type Item = { d: string; tone: string; title: string; body: string };

// keyInsights turns a period's numbers into plain-language takeaways: the
// change against the previous period, the peak, the top source and the
// bounce rate. Each one appears only when the numbers support it.
export function keyInsights(x: KeyInsightInput): Item[] {
  const items: Item[] = [];
  if (x.visitors !== null && x.previous !== null && x.previous > 0 && x.visitors !== x.previous) {
    const pct = Math.round(((x.visitors - x.previous) / x.previous) * 100);
    const up = pct >= 0;
    items.push({
      d: up ? ICONS.trend : ICONS.down,
      tone: up ? "bg-good/10 text-good" : "bg-danger/10 text-danger",
      title: `Traffic ${up ? "increased" : "decreased"} by ${Math.abs(pct)}%`,
      body: `${fmtInt(x.visitors)} visitors in this period, ${up ? "up" : "down"} from ${fmtInt(x.previous)} in the previous one.`,
    });
  }
  const peak = x.points.reduce<InsightPoint | null>((best, p) => ((p.visitors ?? 0) > (best?.visitors ?? 0) ? p : best), null);
  if (peak && (peak.visitors ?? 0) > 0) {
    const when = new Intl.DateTimeFormat("en", {
      month: "short",
      day: "numeric",
      ...(x.interval === "hour" ? { hour: "numeric" } : {}),
      timeZone: x.timezone,
    }).format(new Date(peak.t * 1000));
    items.push({
      d: ICONS.clock,
      tone: "bg-accent-soft text-accent",
      title: `Peak activity on ${when}`,
      body: `${fmtInt(peak.visitors!)} visitors in a single ${x.interval === "hour" ? "hour" : "day"}, the most in this period.`,
    });
  }
  if (x.topSource && x.visitors) {
    items.push({
      d: ICONS.link,
      tone: "bg-sky-500/10 text-sky-600",
      title: `${x.topSource.value || "Direct"} is your top source`,
      body: `${fmtInt(x.topSource.visitors)} visitors (${fmtPct(x.topSource.visitors / x.visitors)} of the total) came from it.`,
    });
  }
  if (x.bounce !== null && x.visitors) {
    const high = x.bounce >= 0.6;
    items.push({
      d: ICONS.target,
      tone: high ? "bg-warning/10 text-warning" : "bg-good/10 text-good",
      title: `Bounce rate is ${fmtPct(x.bounce)}`,
      body: high
        ? "Most visits see a single page. Clearer next steps and calls to action on landing pages can keep people reading."
        : "Most visitors look at more than one page: your pages lead people on.",
    });
  }
  return items;
}

export function KeyInsightsCard({ input, seeAll }: { input: KeyInsightInput; seeAll?: string }) {
  const items = keyInsights(input);
  return (
    <Card className="flex flex-col rounded-3xl p-5 shadow-sm xl:col-span-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="flex items-center gap-2.5 text-sm font-bold tracking-tight">
          <PanelIcon d={ICONS.bulb} tone="bg-warning/10 text-warning" />
          Key insights
        </h2>
        {seeAll && (
          <Link href={seeAll} className="text-xs font-medium text-accent hover:text-accent-strong">
            See all
          </Link>
        )}
      </div>
      {items.length === 0 ? (
        <p className="py-8 text-center text-xs font-medium text-muted">Takeaways appear here once there&rsquo;s some traffic in this period.</p>
      ) : (
        <ul className="divide-y divide-border/70">
          {items.map((it) => (
            <li key={it.title} className="flex gap-3.5 py-3.5">
              <PanelIcon d={it.d} tone={it.tone} big />
              <div className="min-w-0">
                <p className="text-sm font-semibold">{it.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">{it.body}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// The chart card's title row.
export function ChartTitle() {
  return <h2 className="text-base font-bold tracking-tight">Traffic overview</h2>;
}
