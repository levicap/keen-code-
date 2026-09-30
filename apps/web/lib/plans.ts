// Plans as shown to people. Limits and features are enforced by the API;
// amounts charged come from Stripe (keep these display prices in sync).

export type PlanId = "starter" | "growth" | "pro";

export const PLAN_LIMITS: Record<PlanId, { name: string; events: number; sites: number }> = {
  starter: { name: "Starter", events: 10_000, sites: 1 },
  growth: { name: "Growth", events: 100_000, sites: 5 },
  pro: { name: "Pro", events: 1_000_000, sites: 20 },
};

// Display prices. The amounts charged come from Stripe; keep these in sync
// with the Stripe prices (yearly = 10 months).
export const PRICES: Record<PlanId, Record<"eur" | "usd", number>> = {
  starter: { eur: 9, usd: 9 },
  growth: { eur: 29, usd: 29 },
  pro: { eur: 79, usd: 79 },
};

export const PLAN_FEATURES: Record<PlanId, string[]> = {
  starter: ["Traffic, pages & realtime globe", "Goals & scroll depth", "Bot filtering"],
  growth: ["Everything in Starter", "Stripe revenue attribution", "Funnels & journeys", "Public dashboards"],
  pro: ["Everything in Growth", "Automatic insights", "Server-side events API", "Team members"],
};

export function price(plan: PlanId, currency: "eur" | "usd", interval: "month" | "year") {
  const monthly = PRICES[plan][currency];
  return interval === "year" ? monthly * 10 : monthly;
}

export function fmtPrice(amount: number, currency: "eur" | "usd") {
  return new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase(), maximumFractionDigits: 0 }).format(
    amount,
  );
}


// Pricing and billing stay hidden until billing launches. Flip to show the
// landing pricing section and the Billing links again.
export const SHOW_PRICING = false;
