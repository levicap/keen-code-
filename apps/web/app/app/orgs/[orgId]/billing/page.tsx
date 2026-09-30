"use client";

import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Alert, Button, Card, Spinner, cx } from "@/components/ui";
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
      <Card className="p-6">
        <h1 className="text-xl font-bold tracking-tight">Billing</h1>
        <p className="mt-2 text-sm text-muted">Billing isn’t set up on this server, so every feature is available without limits.</p>
      </Card>
    );
  }

  const error = checkout.error?.message ?? portal.error?.message;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Billing</h1>
        <p className="mt-1 text-sm text-muted">Your plan, usage and invoices.</p>
      </div>
      {params.get("checkout") === "success" && (
        <Alert kind="success">Thanks! Your plan is being activated. It can take a few seconds to appear here.</Alert>
      )}
      {error && <Alert>{error}</Alert>}

      <CurrentPlan b={b} canManage={canManage} onPortal={() => portal.mutate()} portalPending={portal.isPending} />

      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold tracking-tight">{b.status === "active" || b.status === "past_due" ? "Change plan" : "Choose a plan"}</h2>
          <div className="flex gap-2">
            <Toggle
              value={interval}
              onChange={setInterval}
              options={[
                { value: "month", label: "Monthly" },
                { value: "year", label: "Yearly · 2 months free" },
              ]}
            />
            <Toggle
              value={currency}
              onChange={setCurrency}
              options={[
                { value: "eur", label: "EUR" },
                { value: "usd", label: "USD" },
              ]}
            />
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {b.plans.map((p) => {
            const current = b.plan === p.id;
            const available = b.prices.includes(`${p.id}_${interval}_${currency}`);
            return (
              <Card key={p.id} className={cx("flex flex-col p-5", p.id === "growth" && "ring-2 ring-accent/40")}>
                <div className="flex items-baseline justify-between">
                  <h3 className="text-lg font-bold">{p.name}</h3>
                  {p.id === "growth" && <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-semibold text-accent">Popular</span>}
                </div>
                <p className="mt-2">
                  <span className="text-3xl font-extrabold tracking-tight">{fmtPrice(price(p.id, currency, interval), currency)}</span>
                  <span className="text-sm text-muted"> / {interval === "year" ? "year" : "month"}</span>
                </p>
                <p className="mt-1 text-sm text-muted">
                  {fmtInt(p.events)} events a month · {p.sites} {p.sites === 1 ? "site" : "sites"}
                </p>
                <ul className="mt-4 flex flex-1 flex-col gap-1.5 text-sm">
                  {PLAN_FEATURES[p.id].map((f) => (
                    <li key={f} className="flex gap-2">
                      <span aria-hidden className="text-good">✓</span>
                      {f}
                    </li>
                  ))}
                </ul>
                <Button
                  className="mt-5"
                  variant={current ? "secondary" : "primary"}
                  disabled={!canManage || current || !available}
                  loading={checkout.isPending && checkout.variables?.plan === p.id}
                  onClick={() => (b.portal && (b.status === "active" || b.status === "past_due") ? portal.mutate() : checkout.mutate({ plan: p.id, interval, currency }))}
                  title={!available ? "Not available in this currency or billing period yet" : undefined}
                >
                  {current ? "Current plan" : b.status === "active" || b.status === "past_due" ? `Switch to ${p.name}` : `Choose ${p.name}`}
                </Button>
              </Card>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-muted">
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
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">Current plan</p>
          <p className="mt-1 text-xl font-bold">
            {b.status === "trial" ? "Free trial (Pro)" : b.status === "expired" ? "No plan" : planName}
            {b.status === "past_due" && <span className="ml-2 rounded-full bg-warning/15 px-2 py-0.5 text-xs font-semibold text-warning">Payment issue</span>}
          </p>
          <p className="mt-1 text-sm text-muted">
            {b.status === "trial" && `${b.trial_days_left} ${b.trial_days_left === 1 ? "day" : "days"} left. No card needed until you choose a plan.`}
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
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <Usage label="Events this month" used={b.usage.events} limit={b.limits.events} pct={eventsPct} warn={b.over_limit} />
          <Usage label="Sites" used={b.usage.sites} limit={b.limits.sites} pct={sitesPct} warn={b.usage.sites >= b.limits.sites} />
        </div>
      )}
      {b.over_limit && (
        <p className="mt-3 text-sm text-warning">
          You’re over this month’s event limit. Tracking continues, nothing is lost, but please move to a bigger plan.
        </p>
      )}
    </Card>
  );
}

function Usage({ label, used, limit, pct, warn }: { label: string; used: number; limit: number; pct: number; warn: boolean }) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums text-muted">
          {fmtInt(used)} / {fmtInt(limit)}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-2">
        <div className={cx("h-full rounded-full", warn ? "bg-warning" : "bg-accent")} style={{ width: `${Math.max(pct, used ? 1 : 0)}%` }} />
      </div>
    </div>
  );
}

function Toggle<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div role="radiogroup" className="inline-flex rounded-lg bg-surface-2 p-0.5 text-xs font-semibold">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx("rounded-md px-3 py-1.5", value === o.value ? "bg-surface text-text shadow-sm" : "text-muted hover:text-text")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// Dollars for visitors whose browser is set to a US-style locale, euros otherwise.
function guessCurrency(): "eur" | "usd" {
  if (typeof navigator === "undefined") return "eur";
  return /^en-(US|CA)|es-US/.test(navigator.language) ? "usd" : "eur";
}
