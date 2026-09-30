"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "./api";
export { PLAN_FEATURES, PRICES, fmtPrice, price } from "./plans";
import type { PlanId } from "./plans";
export type { PlanId } from "./plans";

export type Plan = { id: PlanId; name: string; events: number; sites: number; features: string[] };
export type BillingState = {
  enabled: boolean;
  plan: PlanId | "trial" | "none";
  status: "active" | "past_due" | "trial" | "expired";
  trial_ends_at: string;
  trial_days_left: number;
  interval?: "month" | "year";
  currency?: "eur" | "usd";
  period_end?: string;
  tracking: boolean;
  features: string[];
  limits: { events: number; sites: number };
  usage: { events: number; sites: number };
  over_limit: boolean;
  plans: Plan[];
  prices: string[];
  portal: boolean;
};

export const useBilling = (orgId: string | undefined) =>
  useQuery({
    queryKey: ["billing", orgId],
    queryFn: () => api<BillingState>("GET", `/api/v1/orgs/${orgId}/billing`),
    enabled: !!orgId,
    staleTime: 60_000,
  });

export function useCheckout(orgId: string | undefined) {
  return useMutation({
    mutationFn: (v: { plan: PlanId; interval: "month" | "year"; currency: "eur" | "usd" }) =>
      api<{ url: string }>("POST", `/api/v1/orgs/${orgId}/billing/checkout`, v),
    onSuccess: ({ url }) => window.location.assign(url),
  });
}

export function usePortal(orgId: string | undefined) {
  return useMutation({
    mutationFn: () => api<{ url: string }>("POST", `/api/v1/orgs/${orgId}/billing/portal`),
    onSuccess: ({ url }) => window.location.assign(url),
  });
}
