"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PLAN_REQUIRED_EVENT } from "@/lib/api";
import { useBilling } from "@/lib/billing";

// BillingBanner warns about the workspace's plan: trial ending or ended, a
// failed payment, or going over the monthly event limit. Nothing shows when
// billing isn't configured or all is well.
export function BillingBanner({ orgId }: { orgId: string | undefined }) {
  const b = useBilling(orgId).data;
  if (!b?.enabled) return null;
  const href = `/app/orgs/${orgId}/billing`;

  let tone: "info" | "warn" | "danger" = "info";
  let text: string | null = null;
  let cta = "Choose a plan";
  if (b.status === "expired") {
    tone = "danger";
    text = "Your free trial has ended, so new visits aren’t being recorded. Your data is safe.";
  } else if (b.status === "past_due") {
    tone = "warn";
    text = "Your last payment didn’t go through. Update your card to keep your plan.";
    cta = "Update payment";
  } else if (b.over_limit) {
    tone = "warn";
    text = "You’re over this month’s event limit. Tracking continues, but please move to a bigger plan.";
    cta = "See plans";
  } else if (b.status === "trial" && b.trial_days_left <= 7) {
    text = `Your free trial ends in ${b.trial_days_left} ${b.trial_days_left === 1 ? "day" : "days"}.`;
  }
  if (!text) return null;

  const colors = {
    info: "border-accent/30 bg-accent/8 text-text",
    warn: "border-warning/40 bg-warning/10 text-text",
    danger: "border-danger/40 bg-danger/10 text-text",
  }[tone];
  return (
    <div role="status" className={`border-b ${colors}`}>
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
        <span>{text}</span>
        <Link href={href} className="font-semibold text-accent hover:underline">
          {cta} →
        </Link>
      </div>
    </div>
  );
}

// PlanRequiredPrompt appears when an action needs a higher plan (the API
// answered 402), with a link to the plans.
export function PlanRequiredPrompt({ orgId }: { orgId: string | undefined }) {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setMessage((e as CustomEvent<string>).detail || "This needs a higher plan.");
    window.addEventListener(PLAN_REQUIRED_EVENT, on);
    return () => window.removeEventListener(PLAN_REQUIRED_EVENT, on);
  }, []);
  if (!message || !orgId) return null;
  return (
    <div
      role="alertdialog"
      aria-label="Upgrade"
      className="fixed right-4 bottom-24 z-50 flex max-w-sm items-start gap-3 rounded-2xl border border-border bg-surface p-4 shadow-2xl"
    >
      <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent/10 text-accent">
        ✦
      </span>
      <div className="min-w-0 text-sm">
        <p className="font-semibold">Upgrade to unlock this</p>
        <p className="mt-0.5 text-muted">{message}</p>
        <div className="mt-2 flex gap-3">
          <Link href={`/app/orgs/${orgId}/billing`} onClick={() => setMessage(null)} className="font-semibold text-accent hover:underline">
            See plans
          </Link>
          <button onClick={() => setMessage(null)} className="text-muted hover:text-text">
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}
