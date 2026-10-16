"use client";

import Link from "next/link";
import { useState } from "react";
import { PLAN_FEATURES, PLAN_LIMITS, fmtPrice, price, type PlanId } from "@/lib/plans";

const ORDER: PlanId[] = ["starter", "growth", "pro"];

function compact(n: number) {
  return new Intl.NumberFormat("en", { notation: "compact" }).format(n);
}

// Pricing on the landing page. Every plan starts with a 14-day free trial.
export function LandingPricing() {
  const [interval, setInterval] = useState<"month" | "year">("month");
  const [currency, setCurrency] = useState<"eur" | "usd">("eur");
  return (
    <div>
      <div className="mx-auto mb-[18px] flex max-w-[980px] flex-wrap items-center justify-center gap-3 rounded-[20px] border border-border bg-surface px-5 py-4">
        <Switch
          label="Billing period"
          value={interval}
          onChange={setInterval}
          options={[
            { value: "month", label: "Monthly" },
            { value: "year", label: "Yearly · 2 months free" },
          ]}
        />
        <Switch
          label="Currency"
          value={currency}
          onChange={setCurrency}
          options={[
            { value: "eur", label: "€ EUR" },
            { value: "usd", label: "$ USD" },
          ]}
        />
      </div>
      <div className="mx-auto grid max-w-[980px] grid-cols-1 gap-4 md:grid-cols-3">
        {ORDER.map((id) => {
          const p = PLAN_LIMITS[id];
          const featured = id === "growth";
          return (
            <div
              key={id}
              className={`flex flex-col gap-3 rounded-[20px] bg-surface p-[26px] ${featured ? "border-2 border-accent shadow-[0_20px_50px_-24px_rgba(80,72,229,0.45)]" : "border border-border"}`}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-bold tracking-[0.06em] text-muted uppercase">{p.name}</h3>
                {featured && <span className="rounded-full bg-accent px-2.5 py-1 text-xs font-bold text-on-accent">Most popular</span>}
              </div>
              <p>
                <span className="text-[44px] leading-none font-extrabold tracking-[-0.03em]">{fmtPrice(price(id, currency, interval), currency)}</span>
                <span className="text-sm text-muted"> / {interval === "year" ? "year" : "month"}</span>
              </p>
              <p className="text-sm text-muted">
                {compact(p.events)} events a month · {p.sites} {p.sites === 1 ? "site" : "sites"}
              </p>
              <ul className="mt-1 flex flex-1 flex-col gap-2.5 text-sm">
                {PLAN_FEATURES[id].map((f) => (
                  <li key={f} className="flex gap-2.5">
                    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" className="mt-0.5 size-4 shrink-0 text-good">
                      <path d="M5 12l5 5L20 7" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    {f}
                  </li>
                ))}
              </ul>
              <Link
                href="/signup"
                className={`mt-3 flex h-[46px] items-center justify-center rounded-xl text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--ring) ${
                  featured ? "bg-accent text-on-accent hover:bg-accent-strong" : "bg-surface-2 text-text hover:bg-border/60"
                }`}
              >
                Start free trial
              </Link>
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-center text-[13.5px] text-muted">14-day free trial with everything in Pro. No card needed. Prices exclude VAT.</p>
    </div>
  );
}

function Switch<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full gap-0.5 rounded-[10px] bg-surface-2 p-[3px] text-[13.5px] font-semibold">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`h-[34px] rounded-lg px-3.5 transition-colors ${
            value === o.value ? "bg-surface text-text shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-text"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
