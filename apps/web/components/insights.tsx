"use client";

import Link from "next/link";
import { Card, cx } from "@/components/ui";
import { useInsights, type Insight } from "@/lib/ai";

const SEVERITY: Record<Insight["severity"], { label: string; icon: string; dot: string; text: string }> = {
  positive: {
    label: "Good news",
    icon: "▲",
    dot: "bg-good",
    text: "text-good",
  },
  warning: {
    label: "Needs attention",
    icon: "!",
    dot: "bg-warning",
    text: "text-warning",
  },
  info: {
    label: "Worth knowing",
    icon: "i",
    dot: "bg-accent",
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

export function InsightCard({ insight, timezone, compact }: { insight: Insight; timezone: string; compact?: boolean }) {
  const sev = SEVERITY[insight.severity];
  return (
    <Card className="flex gap-3 p-4">
      <span
        aria-hidden
        className={cx(
          "mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white",
          sev.dot,
        )}
      >
        {sev.icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-xs">
          <span className={cx("font-medium", sev.text)}>{sev.label}</span>
          <span className="text-muted">{fmtPeriod(insight.period_start, insight.period_end, timezone)}</span>
        </p>
        <h3 className="mt-0.5 font-medium">{insight.title}</h3>
        <p className="mt-1 text-sm text-muted">{insight.body}</p>
        {!compact && (
          <details className="mt-2">
            <summary className="cursor-pointer text-xs text-muted hover:text-text">Evidence</summary>
            <pre className="mt-1 max-h-56 overflow-auto rounded bg-surface-2 p-2 text-[11px] leading-snug">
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
        <h2 className="text-sm font-medium">Insights</h2>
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
