"use client";

import Link from "next/link";
import { Kpi } from "@/components/kpi";
import { Card, Spinner } from "@/components/ui";
import { fmtInt, fmtMoney, fmtPct, useGoalStats, useRevenue, useStripeStatus } from "@/lib/stats";

// RevenueKpis shows headline revenue metrics on the overview once Stripe is connected.
export function RevenueKpis({ siteId, query }: { siteId: string; query: string }) {
  const stripe = useStripeStatus(siteId);
  const rev = useRevenue(siteId, query, !!stripe.data?.connected);
  if (!stripe.data?.connected || !rev.data) return null;
  const { current: c, previous: p, currency } = rev.data;
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-sm font-medium">Revenue</h2>
        <Link href={`/app/sites/${siteId}/revenue?${query}`} className="text-xs text-muted hover:text-text">
          Details
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Revenue" value={c.revenue === null ? null : fmtMoney(c.revenue, currency, true)} current={c.revenue} previous={p.revenue} />
        <Kpi label="New customers" value={c.new_customers === null ? null : fmtInt(c.new_customers)} current={c.new_customers} previous={p.new_customers} />
        <Kpi
          label="Revenue per visitor"
          value={c.revenue_per_visitor === null ? (c.suppressed ? null : "—") : fmtMoney(Math.round(c.revenue_per_visitor), currency)}
          current={c.revenue_per_visitor}
          previous={p.revenue_per_visitor}
        />
        <Kpi
          label="Conversion rate"
          value={c.conversion_rate === null ? (c.suppressed ? null : "—") : fmtPct(c.conversion_rate)}
          current={c.conversion_rate}
          previous={p.conversion_rate}
        />
      </div>
    </div>
  );
}

export function GoalsPanel({ siteId, query }: { siteId: string; query: string }) {
  const stats = useGoalStats(siteId, query);
  if (stats.data && stats.data.goals.length === 0) return null;
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-sm font-medium">Goals</h2>
        <Link href={`/app/sites/${siteId}/settings?tab=goals`} className="text-xs text-muted hover:text-text">
          Manage
        </Link>
      </div>
      {!stats.data ? (
        <Spinner />
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted">
            <tr>
              <th className="py-1 font-medium">Goal</th>
              <th className="py-1 text-right font-medium">Visitors</th>
              <th className="py-1 text-right font-medium">Conversion</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {stats.data.goals.map((g) => (
              <tr key={g.id} className="border-t border-border">
                <td className="py-1.5">{g.name}</td>
                {g.visitors === null ? (
                  <td colSpan={2} className="py-1.5 text-right text-muted">
                    Not enough data
                  </td>
                ) : (
                  <>
                    <td className="py-1.5 text-right font-medium">{fmtInt(g.visitors)}</td>
                    <td className="py-1.5 text-right">{g.rate === null ? "—" : fmtPct(g.rate)}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
