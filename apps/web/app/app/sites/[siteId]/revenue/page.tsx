"use client";

import Link from "next/link";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { AreaChart } from "@/components/area-chart";
import { NotEnoughData } from "@/components/bar-list";
import { Kpi } from "@/components/kpi";
import { StatsToolbar } from "@/components/stats-toolbar";
import { Alert, Button, Card, Spinner, cx } from "@/components/ui";
import { useSite } from "@/lib/queries";
import {
  REVENUE_DIMENSIONS,
  countryName,
  fmtInt,
  fmtMoney,
  fmtMoneyTick,
  fmtPct,
  useRevenue,
  useRevenueBreakdown,
  useRevenueSeries,
  useStatsParams,
  useRevenueConnected,
  type RevenueDimension,
  type RevenueRow,
} from "@/lib/stats";

export default function RevenuePage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Revenue />
    </Suspense>
  );
}

function Revenue() {
  const { siteId } = useParams<{ siteId: string }>();
  const site = useSite(siteId).data;
  const revenueSource = useRevenueConnected(siteId);
  const { query } = useStatsParams();
  const overview = useRevenue(siteId, query);
  const series = useRevenueSeries(siteId, query);

  if (!site || revenueSource.isPending || overview.isPending) return <Spinner />;
  if (overview.error) return <Alert>{overview.error.message}</Alert>;
  const o = overview.data;
  const cur = o.current;
  const prev = o.previous;
  const money = (n: number | null) => (n === null ? null : fmtMoney(n, o.currency, true));
  const hasRevenue = (cur.payments ?? 0) > 0 || (prev.payments ?? 0) > 0;

  return (
    <>
      <StatsToolbar />
      {!revenueSource.connected && !hasRevenue && (
        <Card className="mb-6 flex flex-col items-start gap-3 border-accent p-6">
          <h2 className="font-medium">Connect Stripe to see which traffic makes money</h2>
          <p className="max-w-2xl text-sm text-muted">
            Keen Analytics links each payment to the visit that started it, using a short-lived token that identifies no one. You
            need a restricted key with read access; setup takes about two minutes.
          </p>
          <Link href={`/app/sites/${siteId}/settings#stripe`}>
            <Button>Connect Stripe</Button>
          </Link>
        </Card>
      )}
      {o.other_currency_payments > 0 && (
        <div className="mb-4">
          <Alert kind="info">
            {fmtInt(o.other_currency_payments)} payments settled in a currency other than {o.currency} are not included.
          </Alert>
        </div>
      )}
      <div className={cx("flex flex-col gap-6 transition-opacity", overview.isPlaceholderData && "opacity-60")}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <Kpi label="Revenue" value={money(cur.revenue)} current={cur.revenue} previous={prev.revenue} />
          <Kpi label="New customers" value={cur.new_customers === null ? null : fmtInt(cur.new_customers)} current={cur.new_customers} previous={prev.new_customers} />
          <Kpi
            label="Revenue per visitor"
            value={cur.revenue_per_visitor === null ? (cur.suppressed ? null : "—") : fmtMoney(Math.round(cur.revenue_per_visitor), o.currency)}
            current={cur.revenue_per_visitor}
            previous={prev.revenue_per_visitor}
          />
          <Kpi
            label="Conversion rate"
            value={cur.conversion_rate === null ? (cur.suppressed ? null : "—") : fmtPct(cur.conversion_rate)}
            current={cur.conversion_rate}
            previous={prev.conversion_rate}
          />
          <Kpi label="Refunds" value={money(cur.refunds)} current={cur.refunds} previous={prev.refunds} upIsGood={false} />
          <Kpi
            label={`MRR · ${o.subscribers === null ? "—" : fmtInt(o.subscribers)} subscribers`}
            value={o.mrr === null ? "—" : fmtMoney(o.mrr, o.currency, true)}
            current={null}
            previous={null}
          />
        </div>

        <Card className="p-4">
          <h2 className="mb-3 text-sm font-medium">Revenue</h2>
          {series.data ? (
            <AreaChart
              label="Revenue"
              interval="day"
              timezone={site.timezone}
              points={series.data.points.map((p) => ({ t: p.t, v: p.revenue }))}
              format={(v) => fmtMoney(v, o.currency)}
              formatTick={(v) => fmtMoneyTick(v, o.currency)}
            />
          ) : (
            <Spinner />
          )}
        </Card>

        <Attribution siteId={siteId} query={query} currency={o.currency} />
      </div>
    </>
  );
}

function Attribution({ siteId, query, currency }: { siteId: string; query: string; currency: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const dim = ((params.get("by") as RevenueDimension) in REVENUE_DIMENSIONS ? params.get("by") : "source") as RevenueDimension;
  const data = useRevenueBreakdown(siteId, dim, query, 50);
  const setDim = (d: RevenueDimension) => {
    const next = new URLSearchParams(params.toString());
    next.set("by", d);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };
  const label = (v: string) => (dim === "country" && v.length === 2 ? countryName(v) : v || "(none)");
  const hasTraffic = dim !== "product";

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div>
          <h2 className="text-sm font-medium">Revenue by first touch</h2>
          <p className="mt-0.5 text-xs text-muted">
            Each customer&rsquo;s revenue is credited to the visit that first brought them.
          </p>
        </div>
        <div role="tablist" aria-label="Group revenue by" className="flex flex-wrap gap-1.5">
          {(Object.keys(REVENUE_DIMENSIONS) as RevenueDimension[]).map((d) => (
            <button
              key={d}
              role="tab"
              aria-selected={d === dim}
              onClick={() => setDim(d)}
              className={cx(
                "rounded-full border px-3 py-1 text-sm",
                d === dim ? "border-accent bg-accent-soft font-medium" : "border-border text-muted hover:text-text",
              )}
            >
              {REVENUE_DIMENSIONS[d]}
            </button>
          ))}
        </div>
      </div>
      <div className={cx("overflow-x-auto transition-opacity", data.isPlaceholderData && "opacity-60")}>
        {!data.data && (
          <div className="p-4">
            <Spinner />
          </div>
        )}
        {data.data?.suppressed && <NotEnoughData />}
        {data.data && !data.data.suppressed && (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">{REVENUE_DIMENSIONS[dim]}</th>
                <th className="px-4 py-2 text-right font-medium">Revenue</th>
                <th className="px-4 py-2 text-right font-medium">Customers</th>
                {hasTraffic && <th className="px-4 py-2 text-right font-medium">Visitors</th>}
                {hasTraffic && <th className="px-4 py-2 text-right font-medium">Revenue / visitor</th>}
                {hasTraffic && <th className="px-4 py-2 text-right font-medium">Conversion</th>}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {data.data.rows.map((r) => (
                <Row key={r.value} r={r} label={label(r.value)} currency={currency} traffic={hasTraffic} muted={r.value === "Unattributed"} />
              ))}
              {data.data.other && (
                <Row
                  r={data.data.other}
                  label={`Other · ${data.data.other_groups} smaller groups`}
                  currency={currency}
                  traffic={hasTraffic}
                  muted
                />
              )}
              {data.data.rows.length === 0 && !data.data.other && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-muted">
                    No revenue in this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
      <p className="border-t border-border px-4 py-3 text-xs text-muted">
        Groups with fewer customers than the site&rsquo;s minimum group size are combined, so no row describes one
        person&rsquo;s purchases. &ldquo;Unattributed&rdquo; is revenue whose checkout didn&rsquo;t carry a Keen Analytics ref.
      </p>
    </Card>
  );
}

function Row({ r, label, currency, traffic, muted }: { r: RevenueRow; label: string; currency: string; traffic: boolean; muted?: boolean }) {
  return (
    <tr className={cx("border-b border-border last:border-0", muted && "text-muted")}>
      <td className="max-w-sm truncate px-4 py-2">{label}</td>
      <td className="px-4 py-2 text-right font-medium">{fmtMoney(r.revenue, currency)}</td>
      <td className="px-4 py-2 text-right">{fmtInt(r.customers)}</td>
      {traffic && <td className="px-4 py-2 text-right">{r.visitors ? fmtInt(r.visitors) : "—"}</td>}
      {traffic && (
        <td className="px-4 py-2 text-right">{r.visitors ? fmtMoney(Math.round(r.revenue / r.visitors), currency) : "—"}</td>
      )}
      {traffic && <td className="px-4 py-2 text-right">{r.visitors ? fmtPct(r.customers / r.visitors) : "—"}</td>}
    </tr>
  );
}
