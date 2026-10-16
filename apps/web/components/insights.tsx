"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Card, cx } from "@/components/ui";
import { useInsights, type Insight } from "@/lib/ai";
import { fmtInt, fmtMoney, fmtPct } from "@/lib/stats";

const SEVERITY: Record<Insight["severity"], { label: string; icon: ReactNode; tile: string; text: string }> = {
  positive: {
    label: "Good news",
    icon: <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />,
    tile: "bg-good-soft text-good",
    text: "text-good",
  },
  warning: {
    label: "Needs attention",
    icon: <path d="M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" />,
    tile: "bg-warning-soft text-warning",
    text: "text-warning",
  },
  info: {
    label: "Worth knowing",
    icon: <path d="M9 18h6M10 22h4M12 2a7 7 0 00-4 12.7V17h8v-2.3A7 7 0 0012 2z" />,
    tile: "bg-accent-soft text-accent",
    text: "text-accent",
  },
};

// Periods are stored as [start, end) instants; show them as local calendar days.
export function fmtPeriod(start: string, end: string, timezone: string) {
  const s = new Date(start);
  const e = new Date(new Date(end).getTime() - 1);
  const day = new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    timeZone: timezone,
  });
  const a = day.format(s);
  const b = day.format(e);
  return a === b ? a : `${a} – ${b}`;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

// Comparison figures pulled from an insight's evidence, when its kind has them.
function comparison(i: Insight): { label: string; value: string }[] {
  const e = i.evidence;
  const out: { label: string; value: string }[] = [];
  const push = (label: string, v: number | null, f: (n: number) => string) => {
    if (v !== null) out.push({ label, value: f(v) });
  };
  const currency = typeof e.currency === "string" ? e.currency : null;
  switch (i.kind) {
    case "revenue_change":
      if (currency) {
        push("Before", num(e.previous_revenue), (v) => fmtMoney(v, currency));
        push("Now", num(e.revenue), (v) => fmtMoney(v, currency));
      }
      break;
    case "conversion_shift":
      push("Before", num(e.previous), fmtPct);
      push("Now", num(e.current), fmtPct);
      push("p-value", num(e.p_value), (p) => (p < 0.001 ? "< 0.001" : p.toFixed(3)));
      break;
    case "high_value_source":
      if (currency) {
        push("Site average", num(e.site_revenue_per_visitor), (v) => `${fmtMoney(Math.round(v), currency)} / visitor`);
        push("This source", num(e.revenue_per_visitor), (v) => `${fmtMoney(Math.round(v), currency)} / visitor`);
      }
      break;
    case "visitors_anomaly":
      push("Typical", num(e.baseline_median), (v) => fmtInt(Math.round(v)));
      push("That day", num(e.value), (v) => fmtInt(Math.round(v)));
      break;
    case "leaky_page":
      push("Site average", num(e.site_conversion_rate), fmtPct);
      push("This page", num(e.conversion_rate), fmtPct);
      break;
    case "slow_pages":
      push("Fast loads", num(e.good_rate), fmtPct);
      push("Slow loads", num(e.poor_rate), fmtPct);
      break;
  }
  return out;
}

// Where to look further for each kind of insight, relative to the site.
function nextStep(kind: string): { label: string; href: string } | null {
  if (kind === "revenue_change" || kind === "high_value_source" || kind === "revenue_anomaly")
    return { label: "Open in Revenue", href: "/revenue" };
  if (kind === "conversion_shift") return { label: "Open in Traffic", href: "/traffic" };
  if (kind === "leaky_page") return { label: "Open in Pages", href: "/pages" };
  if (kind === "slow_pages") return { label: "See Web Vitals", href: "/performance" };
  if (kind === "visitors_anomaly") return { label: "Open overview", href: "" };
  return null;
}

const action =
  "inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-surface px-3 text-[13px] font-semibold text-text transition-colors hover:bg-surface-2";

export function InsightCard({
  insight,
  timezone,
  compact,
  siteId,
}: {
  insight: Insight;
  timezone: string;
  compact?: boolean;
  /** When set, the card links to related reports and to Ask AI. */
  siteId?: string;
}) {
  const sev = SEVERITY[insight.severity];
  const figures = compact ? [] : comparison(insight);
  const next = siteId && !compact ? nextStep(insight.kind) : null;
  return (
    <Card className={cx("flex items-start", compact ? "gap-3 p-4" : "gap-4 p-5")}>
      <span
        aria-hidden
        className={cx(
          "inline-flex shrink-0 items-center justify-center",
          compact ? "size-8 rounded-[10px]" : "size-10 rounded-xl",
          sev.tile,
        )}
      >
        <svg
          width={compact ? 15 : 18}
          height={compact ? 15 : 18}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {sev.icon}
        </svg>
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="flex flex-wrap items-center gap-x-2 text-xs">
          <span className={cx("font-bold tracking-[0.05em] uppercase", sev.text)}>{sev.label}</span>
          <span className="text-muted">· {fmtPeriod(insight.period_start, insight.period_end, timezone)}</span>
        </p>
        <h3 className={cx("font-bold", compact ? "text-[15px]" : "text-[17px]")}>{insight.title}</h3>
        <p className="text-sm leading-normal text-muted">{insight.body}</p>
        {figures.length > 0 && (
          <dl className="mt-1.5 flex flex-wrap gap-x-[18px] gap-y-1 text-[13px]">
            {figures.map((f) => (
              <div key={f.label} className="flex gap-1.5">
                <dt className="text-muted">{f.label}</dt>
                <dd className="font-semibold tabular-nums">{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {siteId && !compact && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {next && (
              <Link href={`/app/sites/${siteId}${next.href}`} className={action}>
                {next.label}
              </Link>
            )}
            <Link href={`/app/sites/${siteId}/ask`} className={action}>
              <svg aria-hidden width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-accent">
                <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
              </svg>
              Ask AI why
            </Link>
          </div>
        )}
        {!compact && (
          <details className="mt-1">
            <summary className="cursor-pointer text-xs text-muted hover:text-text">Evidence</summary>
            <pre className="mt-1.5 max-h-56 overflow-auto rounded-xl bg-surface-2 p-3 text-[11px] leading-snug">
              {JSON.stringify(insight.evidence, null, 2)}
            </pre>
          </details>
        )}
      </div>
    </Card>
  );
}

// InsightsPanel shows the latest few insights on the overview.
export function InsightsPanel({ siteId, timezone }: { siteId: string; timezone: string }) {
  const insights = useInsights(siteId, 3);
  if (!insights.data?.length) return null;
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-[15px] font-semibold">Insights</h2>
        <Link href={`/app/sites/${siteId}/insights`} className="text-xs text-muted hover:text-text">
          All insights
        </Link>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {insights.data.map((i) => (
          <InsightCard key={i.id} insight={i} timezone={timezone} compact />
        ))}
      </div>
    </div>
  );
}
