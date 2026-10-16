"use client";

import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Alert, Button, Card, PageHeader, Segmented, Spinner, cx } from "@/components/ui";
import { PLAN_FEATURES, fmtPrice, price, useBilling, useCheckout, usePortal, type BillingState } from "@/lib/billing";
import { useOrgs } from "@/lib/queries";
import { fmtInt } from "@/lib/stats";

export default function BillingPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Billing />
    </Suspense>
  );
}

function Billing() {
  const { orgId } = useParams<{ orgId: string }>();
  const params = useSearchParams();
  const billing = useBilling(orgId);
  const role = useOrgs().data?.find((o) => o.id === orgId)?.role;
  const canManage = role === "owner" || role === "admin";
  const checkout = useCheckout(orgId);
  const portal = usePortal(orgId);
  const b = billing.data;
  const [interval, setInterval] = useState<"month" | "year">("month");
  const [currency, setCurrency] = useState<"eur" | "usd">(guessCurrency());

  if (billing.isPending) return <Spinner />;
  if (billing.error) return <Alert>{billing.error.message}</Alert>;
  if (!b) return null;

  if (!b.enabled) {
    return (
      <>
        <PageHeader title="Billing and plan" />
        <Card className="p-6">
          <p className="text-[14.5px] text-muted">Billing isn’t set up on this server, so every feature is available without limits.</p>
        </Card>
      </>
    );
  }

  const error = checkout.error?.message ?? portal.error?.message;
  const changing = b.status === "active" || b.status === "past_due";
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Billing and plan" description="Your plan, usage and invoices." />
      {params.get("checkout") === "success" && (
        <Alert kind="success">Thanks! Your plan is being activated. It can take a few seconds to appear here.</Alert>
      )}
      {error && <Alert>{error}</Alert>}

      <CurrentPlan b={b} canManage={canManage} onPortal={() => portal.mutate()} portalPending={portal.isPending} />

      <section className="mt-2 flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="flex-1 text-base font-semibold">{changing ? "Change plan" : "Choose a plan"}</h2>
          <Segmented
            label="Billing period"
            value={interval}
            onChange={setInterval}
            options={[
              { value: "month", label: "Monthly" },
              { value: "year", label: "Yearly · 2 months free" },
            ]}
          />
          <Segmented
            label="Currency"
            value={currency}
            onChange={setCurrency}
            options={[
              { value: "eur", label: "EUR" },
              { value: "usd", label: "USD" },
            ]}
          />
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-3.5">
          {b.plans.map((p) => {
            const current = b.plan === p.id;
            const available = b.prices.includes(`${p.id}_${interval}_${currency}`);
            const recommended = p.id === "growth";
            return (
              <Card key={p.id} className={cx("flex flex-col gap-2.5 p-5", recommended && "border-2! border-accent!")}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-bold tracking-[0.06em] text-muted uppercase">{p.name}</h3>
                  {current ? (
                    <span className="rounded-full bg-good-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-good">Current</span>
                  ) : (
                    recommended && <span className="rounded-full bg-accent px-2.5 py-0.5 text-[11.5px] font-semibold text-on-accent">Popular</span>
                  )}
                </div>
                <p>
                  <span className="text-[34px] font-bold tracking-[-0.03em] tabular-nums">{fmtPrice(price(p.id, currency, interval), currency)}</span>
                  <span className="text-[13px] text-muted"> / {interval === "year" ? "year" : "month"}</span>
                </p>
                <p className="text-[13.5px] text-muted">
                  {fmtInt(p.events)} events a month · {p.sites} {p.sites === 1 ? "site" : "sites"}
                </p>
                <ul className="mt-1 flex flex-1 flex-col gap-2 text-sm">
                  {PLAN_FEATURES[p.id].map((f) => (
                    <li key={f} className="flex gap-2">
                      <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 size-4 shrink-0 text-good">
                        <path d="M5 12l5 5L20 7" />
                      </svg>
                      {f}
                    </li>
                  ))}
                </ul>
                <Button
                  className="mt-3 h-[42px]!"
                  variant={recommended && !current ? "primary" : "secondary"}
                  disabled={!canManage || current || !available}
                  loading={checkout.isPending && checkout.variables?.plan === p.id}
                  onClick={() => (b.portal && changing ? portal.mutate() : checkout.mutate({ plan: p.id, interval, currency }))}
                  title={!available ? "Not available in this currency or billing period yet" : undefined}
                >
                  {current ? "Current plan" : changing ? `Switch to ${p.name}` : `Choose ${p.name}`}
                </Button>
              </Card>
            );
          })}
        </div>
        <p className="text-xs text-muted">
          Prices exclude VAT where it applies. Payments are handled by Stripe; cancel anytime from “Manage billing”.
          {!canManage && " Only workspace owners and admins can change the plan."}
        </p>
      </section>
    </div>
  );
}

function CurrentPlan({ b, canManage, onPortal, portalPending }: { b: BillingState; canManage: boolean; onPortal: () => void; portalPending: boolean }) {
  const planName = b.plans.find((p) => p.id === b.plan)?.name;
  const eventsPct = b.limits.events ? Math.min(100, (b.usage.events / b.limits.events) * 100) : 0;
  const sitesPct = b.limits.sites ? Math.min(100, (b.usage.sites / b.limits.sites) * 100) : 0;
  return (
    <Card className="flex flex-col gap-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 flex-[1_1_240px]">
          <p className="text-[13px] text-muted">Current plan</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[22px] font-bold tracking-[-0.01em]">
            {b.status === "trial" ? "Free trial (Pro)" : b.status === "expired" ? "No plan" : planName}
            {b.status === "trial" && (
              <span className="rounded-full bg-warning-soft px-2.5 py-0.5 text-[13px] font-semibold text-warning">
                {b.trial_days_left} {b.trial_days_left === 1 ? "day" : "days"} left
              </span>
            )}
            {b.status === "past_due" && <span className="rounded-full bg-warning-soft px-2.5 py-0.5 text-[13px] font-semibold text-warning">Payment issue</span>}
            {b.status === "expired" && <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-[13px] font-semibold text-danger">Tracking paused</span>}
          </p>
          <p className="mt-1 text-[13.5px] leading-relaxed text-muted">
            {b.status === "trial" && "No card needed until you choose a plan."}
            {b.status === "expired" && "Your trial has ended and tracking is paused. Choose a plan to start recording again; your data is safe."}
            {b.status === "active" && b.period_end && `Renews on ${new Date(b.period_end).toLocaleDateString()}.`}
            {b.status === "past_due" && "Your last payment didn’t go through. Update your card to keep your plan."}
          </p>
        </div>
        {b.portal && canManage && (
          <Button variant="secondary" loading={portalPending} onClick={onPortal}>
            Manage billing
          </Button>
        )}
      </div>
      {b.limits.events > 0 && (
        <div className="grid gap-5 border-t border-border/60 pt-5 sm:grid-cols-2">
          <Usage label="Events this month" used={b.usage.events} limit={b.limits.events} pct={eventsPct} warn={b.over_limit} />
          <Usage label="Sites" used={b.usage.sites} limit={b.limits.sites} pct={sitesPct} warn={b.usage.sites >= b.limits.sites} />
        </div>
      )}
      {b.over_limit && (
        <p className="rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning">
          You’re over this month’s event limit. Tracking continues, nothing is lost, but please move to a bigger plan.
        </p>
      )}
    </Card>
  );
}

function Usage({ label, used, limit, pct, warn }: { label: string; used: number; limit: number; pct: number; warn: boolean }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[13px]">
        <span className="text-muted">{label}</span>
        <span className="font-semibold tabular-nums">
          {fmtInt(used)} / {fmtInt(limit)}
        </span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
        className="h-2 overflow-hidden rounded-full bg-surface-2"
      >
        <div className={cx("h-full rounded-full", warn ? "bg-warning" : "bg-accent")} style={{ width: `${Math.max(pct, used ? 1 : 0)}%` }} />
      </div>
    </div>
  );
}

// Dollars for visitors whose browser is set to a US-style locale, euros otherwise.
function guessCurrency(): "eur" | "usd" {
  if (typeof navigator === "undefined") return "eur";
  return /^en-(US|CA)|es-US/.test(navigator.language) ? "usd" : "eur";
}
