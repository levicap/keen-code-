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
      <div className="mb-8 flex flex-wrap items-center justify-center gap-3">
        <Switch
          value={interval}
          onChange={setInterval}
          options={[
            { value: "month", label: "Monthly" },
            { value: "year", label: "Yearly · 2 months free" },
          ]}
        />
        <Switch
          value={currency}
          onChange={setCurrency}
          options={[
            { value: "eur", label: "€ EUR" },
            { value: "usd", label: "$ USD" },
          ]}
        />
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {ORDER.map((id) => {
          const p = PLAN_LIMITS[id];
          const featured = id === "growth";
          return (
            <div
              key={id}
              className={`flex flex-col rounded-2xl border bg-surface p-6 ${featured ? "border-accent shadow-lg shadow-accent/10" : "border-border/70"}`}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">{p.name}</h3>
                {featured && <span className="rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-semibold text-accent">Most popular</span>}
              </div>
              <p className="mt-3">
                <span className="text-4xl font-extrabold tracking-tight">{fmtPrice(price(id, currency, interval), currency)}</span>
                <span className="text-sm text-muted"> / {interval === "year" ? "year" : "month"}</span>
              </p>
              <p className="mt-1 text-sm text-muted">
                {compact(p.events)} events a month · {p.sites} {p.sites === 1 ? "site" : "sites"}
              </p>
              <ul className="mt-5 flex flex-1 flex-col gap-2 text-sm">
                {PLAN_FEATURES[id].map((f) => (
                  <li key={f} className="flex gap-2">
                    <span aria-hidden className="text-good">
                      ✓
                    </span>
                    {f}
                  </li>
                ))}
              </ul>
              <Link
                href="/signup"
                className={`mt-6 rounded-full px-5 py-2.5 text-center text-sm font-semibold transition-colors ${
                  featured ? "bg-accent text-on-accent hover:bg-accent-strong" : "border border-border hover:bg-surface-2"
                }`}
              >
                Start free trial
              </Link>
            </div>
          );
        })}
      </div>
      <p className="mt-6 text-center text-sm text-muted">14-day free trial with everything in Pro. No card needed. Prices exclude VAT.</p>
    </div>
  );
}

function Switch<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div role="radiogroup" className="inline-flex rounded-full border border-border bg-surface p-1 text-sm font-semibold">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-full px-4 py-1.5 transition-colors ${value === o.value ? "bg-accent text-on-accent" : "text-muted hover:text-text"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
