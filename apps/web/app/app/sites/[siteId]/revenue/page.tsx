"use client";

import Link from "next/link";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { AreaChart } from "@/components/area-chart";
import { NotEnoughData } from "@/components/bar-list";
import { StatsToolbar } from "@/components/stats-toolbar";
import { Alert, Button, Card, Segmented, Spinner, cx } from "@/components/ui";
import { useSite } from "@/lib/queries";
import { comparisonLabel, comparisonQuery } from "@/lib/comparison";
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
  useRevenueCatStatus,
  useStripeStatus,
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
  const { query, compare, primaryRange } = useStatsParams();
  const overview = useRevenue(siteId, query);
  const series = useRevenueSeries(siteId, query);
  const comparisonInfo = overview.data?.compare;
  const comparisonSeries = useRevenueSeries(siteId, comparisonQuery(query, comparisonInfo), !!compare && comparisonInfo?.available === true);

  if (!site || revenueSource.isPending || overview.isPending) return <Spinner />;
  if (overview.error) return <Alert>{overview.error.message}</Alert>;
  const o = overview.data;
  const cur = o.current;
  const prev = compare && o.compare?.available !== false ? o.previous : undefined;
  const money = (n: number | null) => (n === null ? null : fmtMoney(n, o.currency, true));
  const hasRevenue = (cur.payments ?? 0) > 0 || (o.previous.payments ?? 0) > 0;

  return (
    <div className="flex flex-col gap-[18px] pb-16">
      <StatsToolbar compare />
      {compare && <p className="text-xs text-muted">Comparing with {comparisonLabel(o.compare)}</p>}
      {!revenueSource.connected && !hasRevenue && (
        <Card className="flex flex-col items-start gap-3 p-6">
          <h2 className="text-[16px] font-semibold">Connect a revenue source to see which traffic makes money</h2>
          <p className="max-w-2xl text-sm text-muted">
            Keen Analytics links each payment to the visit that started it, using a short-lived token that identifies no one. Setup
            takes about two minutes.
          </p>
          <Link href={`/app/sites/${siteId}/settings?tab=integrations`}>
            <Button>Connect</Button>
          </Link>
        </Card>
      )}
      {o.other_currency_payments > 0 && (
        <Alert kind="info">
          {fmtInt(o.other_currency_payments)} payments settled in a currency other than {o.currency} are not included.
        </Alert>
      )}
      <div className={cx("flex flex-col gap-[18px] transition-opacity", overview.isPlaceholderData && "opacity-60")}>
        <Card className="p-2">
          <div className="grid grid-cols-2 gap-0.5 md:grid-cols-3 xl:grid-cols-6">
            <Tile label="Revenue" value={money(cur.revenue)} current={cur.revenue} previous={prev?.revenue} highlight />
            <Tile
              label="New customers"
              value={cur.new_customers === null ? null : fmtInt(cur.new_customers)}
              current={cur.new_customers}
              previous={prev?.new_customers}
            />
            <Tile
              label="Revenue per visitor"
              value={cur.revenue_per_visitor === null ? (cur.suppressed ? null : "—") : fmtMoney(Math.round(cur.revenue_per_visitor), o.currency)}
              current={cur.revenue_per_visitor}
              previous={prev?.revenue_per_visitor}
            />
            <Tile
              label="Conversion rate"
              value={cur.conversion_rate === null ? (cur.suppressed ? null : "—") : fmtPct(cur.conversion_rate)}
              current={cur.conversion_rate}
              previous={prev?.conversion_rate}
            />
            <Tile label="Refunds" value={money(cur.refunds)} current={cur.refunds} previous={prev?.refunds} upIsGood={false} />
            <Tile
              label={`MRR · ${o.subscribers === null ? "—" : fmtInt(o.subscribers)} subscribers`}
              value={o.mrr === null ? "—" : fmtMoney(o.mrr, o.currency, true)}
              current={null}
              previous={null}
            />
          </div>

          <div className="px-3 pt-3.5 pb-2">
            <div className="mb-2.5 flex items-center gap-4 text-[13px] text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className="size-2.5 rounded-[3px] bg-series-3" />
                Revenue ({o.currency})
              </span>
            </div>
            {series.data ? (
              <AreaChart
                label="Revenue"
                interval="day"
                timezone={site.timezone}
                color="series-3"
                points={series.data.points.map((p) => ({ t: p.t, v: p.revenue }))}
                comparison={compare && comparisonInfo?.available && !comparisonSeries.isPlaceholderData && comparisonSeries.data ? comparisonSeries.data.points.map((p) => ({ t: p.t, v: p.revenue })) : null}
                primaryLabel={primaryRange ? `${primaryRange.from} – ${primaryRange.to}` : "Selected period"}
                comparisonLabel={comparisonLabel(comparisonInfo)}
                format={(v) => fmtMoney(v, o.currency)}
                formatTick={(v) => fmtMoneyTick(v, o.currency)}
              />
            ) : (
              <div className="flex h-60 items-center justify-center">
                <Spinner />
              </div>
            )}
            {compare && comparisonSeries.isFetching && <p role="status" className="mt-2 text-xs text-muted">Loading comparison chart…</p>}
            {compare && comparisonSeries.error && <Alert>{comparisonSeries.error.message}</Alert>}
            {compare && comparisonInfo?.available === false && <p className="mt-2 text-xs text-muted">{comparisonInfo.note ?? "Comparison unavailable for these filters."}</p>}
          </div>
        </Card>

        <div className="flex flex-wrap items-start gap-5">
          <Attribution siteId={siteId} query={query} currency={o.currency} />
          <RevenueSources siteId={siteId} />
        </div>
      </div>
    </div>
  );
}

// Tile is one headline figure with its change against the previous period.
// The sign carries direction; colour says whether that's good.
function Tile({
  label,
  value,
  current,
  previous,
  upIsGood = true,
  highlight,
}: {
  label: ReactNode;
  value: string | null;
  current: number | null;
  previous?: number | null;
  upIsGood?: boolean;
  highlight?: boolean;
}) {
  let delta: number | null = null;
  if (current !== null && previous != null && previous > 0) delta = (current - previous) / previous;
  const good = delta !== null && delta > 0 === upIsGood;
  return (
    <div className={cx("flex flex-col gap-1 rounded-[14px] px-[18px] py-4", highlight && "bg-surface-2/70 shadow-[inset_0_-2px_0_var(--series-3)]")}>
      <span className="truncate text-[13px] text-muted">{label}</span>
      <span className={cx("text-[26px] leading-tight font-semibold tracking-[-0.02em] tabular-nums", (value === null || value === "—") && "text-muted")}>
        {value ?? "—"}
      </span>
      {value === null ? (
        <span className="text-xs text-muted">Not enough data</span>
      ) : previous === undefined || (current === null && previous === null) ? null : !previous ? (
        <span className="text-xs text-muted">No data in comparison period</span>
      ) : delta === null || Math.abs(delta) < 0.005 ? (
        <span className="text-xs text-muted">No change</span>
      ) : (
        <span className={cx("text-[12.5px] font-semibold tabular-nums", good ? "text-good" : "text-danger")}>
          {delta > 0 ? "+" : "−"}
          {Math.abs(delta * 100).toFixed(Math.abs(delta) < 0.1 ? 1 : 0)}%<span className="font-normal text-muted"> vs selected period</span>
        </span>
      )}
    </div>
  );
}

// RevenueSources lists the payment integrations and whether each is connected.
function RevenueSources({ siteId }: { siteId: string }) {
  const stripe = useStripeStatus(siteId).data;
  const rc = useRevenueCatStatus(siteId).data;
  const href = `/app/sites/${siteId}/settings?tab=integrations`;
  const items = [
    { name: "Stripe", status: stripe },
    { name: "RevenueCat", status: rc },
  ];
  return (
    <Card className="flex min-w-0 flex-[1_1_300px] flex-col gap-2.5 p-4">
      <h2 className="text-[15px] font-semibold">Revenue sources</h2>
      {items.map(({ name, status }) => (
        <div
          key={name}
          className={cx(
            "flex min-h-[52px] items-center gap-2.5 rounded-xl p-2.5",
            status?.connected ? "bg-surface-2/60" : "border border-dashed border-border",
          )}
        >
          <span aria-hidden className="flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-surface-2 text-sm font-bold text-muted">
            {name.charAt(0)}
          </span>
          <span className="flex-1 text-sm font-semibold">{name}</span>
          {status === undefined ? (
            <span className="text-xs text-muted">…</span>
          ) : status.connected ? (
            <span className="text-right text-xs font-semibold text-good">
              Connected
              {status.last_event_at && (
                <span className="block font-normal text-muted">Last event {new Date(status.last_event_at).toLocaleString()}</span>
              )}
            </span>
          ) : (
            <Link href={href} className="text-[13px] font-semibold text-accent hover:text-accent-strong">
              Connect
            </Link>
          )}
        </div>
      ))}
      <Link href={href} className="text-[13px] text-muted hover:text-text">
        Manage integrations
      </Link>
    </Card>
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
  const max = Math.max(1, ...(data.data?.rows ?? []).map((r) => r.revenue));
  const th = "px-3 py-2.5 text-right text-xs font-medium tracking-[0.04em] whitespace-nowrap text-muted uppercase";

  return (
    <Card className="flex min-w-0 flex-[999_1_640px] flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex-1">
          <h2 className="text-[15px] font-semibold">Revenue by first touch</h2>
          <p className="mt-0.5 text-[13px] text-muted">Each customer&rsquo;s revenue is credited to the visit that first brought them.</p>
        </div>
        <Segmented
          label="Group revenue by"
          value={dim}
          onChange={setDim}
          options={(Object.keys(REVENUE_DIMENSIONS) as RevenueDimension[]).map((d) => ({ value: d, label: REVENUE_DIMENSIONS[d] }))}
        />
      </div>
      <div className={cx("overflow-x-auto transition-opacity", data.isPlaceholderData && "opacity-60")}>
        {!data.data && (
          <div className="py-4">
            <Spinner />
          </div>
        )}
        {data.data?.suppressed && <NotEnoughData />}
        {data.data && !data.data.suppressed && (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border/60">
                <th className={cx(th, "text-left")}>{REVENUE_DIMENSIONS[dim]}</th>
                {hasTraffic && <th className={th}>Visitors</th>}
                <th className={th}>Customers</th>
                <th className={th}>Revenue</th>
                {hasTraffic && <th className={th}>Conversion</th>}
                {hasTraffic && <th className={th}>Rev. / visitor</th>}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {data.data.rows.map((r) => (
                <Row
                  key={r.value}
                  r={r}
                  label={label(r.value)}
                  currency={currency}
                  traffic={hasTraffic}
                  muted={r.value === "Unattributed"}
                  share={Math.max(0, r.revenue / max)}
                />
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
                  <td colSpan={6} className="px-3 py-6 text-center text-muted">
                    No revenue in this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
      <p className="text-[13px] text-muted">
        Groups with fewer customers than the site&rsquo;s minimum group size are combined, so no row describes one
        person&rsquo;s purchases. &ldquo;Unattributed&rdquo; is revenue whose checkout didn&rsquo;t carry a Keen Analytics ref.
      </p>
    </Card>
  );
}

function Row({
  r,
  label,
  currency,
  traffic,
  muted,
  share,
}: {
  r: RevenueRow;
  label: string;
  currency: string;
  traffic: boolean;
  muted?: boolean;
  share?: number;
}) {
  const td = "h-11 px-3 text-right whitespace-nowrap";
  return (
    <tr className={cx("border-b border-border/60 last:border-0", muted && "text-muted")}>
      <td className="h-11 max-w-sm px-3">
        <span className="relative flex min-w-[200px] items-center py-2.5">
          {share !== undefined && (
            <span
              aria-hidden
              className="absolute inset-y-[3px] -left-2 rounded-[7px] bg-series-3-soft"
              style={{ width: `calc(${share * 100}% + 0.5rem)` }}
            />
          )}
          <span className="relative truncate font-medium">{label}</span>
        </span>
      </td>
      {traffic && <td className={td}>{r.visitors ? fmtInt(r.visitors) : "—"}</td>}
      <td className={td}>{fmtInt(r.customers)}</td>
      <td className={cx(td, "font-semibold")}>{fmtMoney(r.revenue, currency)}</td>
      {traffic && <td className={td}>{r.visitors ? fmtPct(r.customers / r.visitors) : "—"}</td>}
      {traffic && <td className={td}>{r.visitors ? fmtMoney(Math.round(r.revenue / r.visitors), currency) : "—"}</td>}
    </tr>
  );
}
