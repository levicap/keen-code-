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

  const dot = { info: "bg-accent", warn: "bg-warning", danger: "bg-danger" }[tone];
  return (
    <div role="status" className="bg-text text-bg">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-[13px]">
        <span className="flex items-center gap-2">
          <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${dot}`} />
          {text}
        </span>
        <Link href={href} className="font-semibold underline decoration-bg/40 underline-offset-2 hover:decoration-bg">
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
      className="fixed right-4 bottom-6 z-50 flex max-w-sm items-start gap-3 rounded-[18px] border border-border bg-surface p-4 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.25)]"
    >
      <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
          <path d="M12 19V5M5 12l7-7 7 7" />
        </svg>
      </span>
      <div className="min-w-0 text-sm">
        <p className="font-semibold">Upgrade to unlock this</p>
        <p className="mt-0.5 text-muted">{message}</p>
        <div className="mt-2 flex gap-3">
          <Link href={`/app/orgs/${orgId}/billing`} onClick={() => setMessage(null)} className="font-semibold text-accent hover:underline">
            See plans
          </Link>
          <button type="button" onClick={() => setMessage(null)} className="text-muted hover:text-text">
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}
