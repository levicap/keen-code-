"use client";

import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useContext, useMemo } from "react";
import { api } from "./api";

export type Period = "today" | "yesterday" | "7d" | "30d" | "90d" | "12m";
export const PERIODS: { value: Period; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "12m", label: "Last 12 months" },
];

export const DIMENSIONS = {
  source: "Source",
  medium: "Medium",
  campaign: "Campaign",
  referrer: "Referrer",
  landing_page: "Landing page",
  page: "Page",
  country: "Country",
  region: "Region",
  device: "Device",
  browser: "Browser",
  os: "OS",
} as const;
export type Dimension = keyof typeof DIMENSIONS;

export type Totals = {
  visitors: number | null;
  sessions: number | null;
  pageviews: number | null;
  bounce_rate: number | null;
  avg_duration: number | null;
  views_per_session: number | null;
  suppressed: boolean;
};
export type Overview = { current: Totals; previous: Totals };
export type Point = { t: number; visitors: number | null; pageviews: number | null };
export type Timeseries = { interval: "hour" | "day"; points: Point[] };
export type Row = { value: string; visitors: number; sessions: number; pageviews: number };
export type Breakdown<R = Row> = { rows: R[]; other?: R; other_groups?: number; suppressed: boolean };
export type PageRow = { value: string; visitors: number; pageviews: number; entries: number; exits: number; scroll_depth: number | null };
export type GeoLocation = { country: string; region?: string; visitors: number };
export type Realtime = {
  visitors: number;
  pages: Breakdown;
  sources: Breakdown;
  devices: Breakdown;
  geo: { locations: GeoLocation[]; other_visitors: number | null };
  at: string;
};

// useStatsParams reads and updates ?period= and f.<dimension>= in the URL.
export function useStatsParams() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const period = (params.get("period") as Period) || "30d";
  const filters = useMemo(() => {
    const f: Partial<Record<Dimension, string>> = {};
    params.forEach((v, k) => {
      const dim = k.startsWith("f.") ? (k.slice(2) as Dimension) : null;
      if (dim && dim in DIMENSIONS) f[dim] = v;
    });
    return f;
  }, [params]);

  const update = (fn: (p: URLSearchParams) => void) => {
    const next = new URLSearchParams(params.toString());
    fn(next);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };

  return {
    period,
    filters,
    query: queryString(period, filters),
    setPeriod: (p: Period) => update((q) => q.set("period", p)),
    addFilter: (d: Dimension, v: string) => update((q) => q.set(`f.${d}`, v)),
    removeFilter: (d: Dimension) => update((q) => q.delete(`f.${d}`)),
  };
}

export function queryString(period: Period, filters: Partial<Record<Dimension, string>>): string {
  const q = new URLSearchParams({ period });
  for (const [k, v] of Object.entries(filters)) q.set(`f.${k}`, v);
  return q.toString();
}

// StatsBase switches the stats hooks to another API base, e.g. a public
// dashboard's /api/v1/share/<token>. Unset, they read /api/v1/sites/<id>.
const StatsBase = createContext<string | null>(null);
export const StatsBaseProvider = StatsBase.Provider;
function useStatsBase(siteId: string) {
  return useContext(StatsBase) ?? `/api/v1/sites/${siteId}`;
}

function useStat<T>(siteId: string, path: string, query: string, opts: { refetchInterval?: number; enabled?: boolean } = {}) {
  const base = useStatsBase(siteId);
  return useQuery({
    queryKey: ["stats", siteId, path, query, base],
    queryFn: () => api<T>("GET", `${base}/${path}${query ? `?${query}` : ""}`),
    placeholderData: keepPreviousData, // refetch keeps the previous frame
    ...opts,
  });
}

export const useOverview = (siteId: string, q: string) => useStat<Overview>(siteId, "stats/overview", q);
export const useTimeseries = (siteId: string, q: string) => useStat<Timeseries>(siteId, "stats/timeseries", q);
export const useBreakdown = (siteId: string, dim: Dimension, q: string, limit = 10, enabled = true) =>
  useStat<Breakdown>(siteId, `stats/breakdown/${dim}`, `${q}&limit=${limit}`, { enabled });
export type LiveVisit = {
  key: string;
  country: string;
  region: string;
  device: string;
  page: string;
  source: string;
  pageviews: number;
  started: string;
  last_seen: string;
};
// Visits active right now, one per row, refreshed with the globe (5 s). Only enabled when the site shows
// small groups (minimum group size 1); otherwise { enabled: false }.
export const useLiveVisits = (siteId: string) =>
  useStat<{ enabled: boolean; visits: LiveVisit[] }>(siteId, "stats/realtime/visits", "", { refetchInterval: 5_000 });

// A realtime snapshot, polled (the dashboard itself uses the live stream).
export const useRealtimeSnapshot = (siteId: string) =>
  useStat<Realtime>(siteId, "stats/realtime", "", { refetchInterval: 5_000 });
export const usePages = (siteId: string, q: string, limit = 25, enabled = true) =>
  useStat<Breakdown<PageRow>>(siteId, "stats/pages", `${q}&limit=${limit}`, { enabled });
export const useInstallStatus = (siteId: string, poll: boolean) =>
  useStat<{ has_events: boolean; last_event_at: string | null }>(siteId, "install-status", "", {
    refetchInterval: poll ? 3000 : undefined,
  });

// useSitesSummary reads each site's 30-day overview and install status with
// the same query keys as useOverview / useInstallStatus, so the projects list
// and its cards share one request per site.
export function useSitesSummary(siteIds: string[]) {
  const overview = useQueries({
    queries: siteIds.map((id) => ({
      queryKey: ["stats", id, "stats/overview", "period=30d", `/api/v1/sites/${id}`],
      queryFn: () => api<Overview>("GET", `/api/v1/sites/${id}/stats/overview?period=30d`),
    })),
  });
  const status = useQueries({
    queries: siteIds.map((id) => ({
      queryKey: ["stats", id, "install-status", "", `/api/v1/sites/${id}`],
      queryFn: () => api<{ has_events: boolean; last_event_at: string | null }>("GET", `/api/v1/sites/${id}/install-status`),
    })),
  });
  return new Map(
    siteIds.map((id, i) => [
      id,
      {
        visitors: overview[i].data?.current.visitors ?? null,
        previous: overview[i].data?.previous.visitors ?? null,
        live: status[i].data?.has_events ?? null,
        lastEvent: status[i].data?.last_event_at ?? null,
      },
    ]),
  );
}

// Formatting helpers.
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("en");
export const fmtCompact = (n: number) => (n < 10_000 ? full.format(n) : compact.format(n));
export const fmtInt = (n: number) => full.format(n);
export const fmtPct = (n: number) => `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}%`;
export function fmtDuration(s: number) {
  if (s < 60) return `${Math.round(s)}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${Math.round(s % 60)}s`;
}

// Keen Analytics shows the land the IL code covers as Palestine. New data is
// stored as PS by the collector; older rows may still say IL, so every
// country code shown passes through here.
export function canonicalCountry(code: string): string {
  return code === "IL" ? "PS" : code;
}
// Region codes under IL aren't shown (new data never has them).
export function canonicalRegion(region: string | null | undefined): string | null {
  return region && !region.startsWith("IL-") ? region : null;
}

let regionNames: Intl.DisplayNames | undefined;
export function countryName(code: string) {
  if (!code) return "Unknown";
  code = canonicalCountry(code);
  if (code === "PS") return "Palestine";
  try {
    regionNames ??= new Intl.DisplayNames(["en"], { type: "region" });
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
}

export function flag(code: string) {
  code = canonicalCountry(code);
  if (!/^[A-Z]{2}$/.test(code)) return "🌐";
  return String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0)));
}

// ---- Revenue, goals and funnels ----

export type RevenueTotals = {
  revenue: number | null;
  refunds: number | null;
  payments: number | null;
  customers: number | null;
  new_customers: number | null;
  visitors: number | null;
  revenue_per_visitor: number | null;
  conversion_rate: number | null;
  suppressed: boolean;
};
export type RevenueOverview = {
  currency: string;
  current: RevenueTotals;
  previous: RevenueTotals;
  subscribers: number | null;
  mrr: number | null;
  other_currency_payments: number;
};
export type RevenueRow = { value: string; revenue: number; customers: number; payments: number; visitors: number };
export type RevenueSeries = { currency: string; points: { t: number; revenue: number | null }[] };
export type Matcher = { kind: "event" | "page" | "purchase" | "scroll"; match: string; depth?: number };
export type Goal = Matcher & { id: string; name: string; created_at: string };
export type GoalStat = {
  id: string;
  name: string;
  kind: Matcher["kind"];
  visitors: number | null;
  completions: number | null;
  rate: number | null;
};
export type Funnel = {
  id: string;
  name: string;
  steps: (Matcher & { name: string })[];
  window_seconds: number;
  created_at: string;
};
export type FunnelStep = { name: string; visitors: number | null; rate: number | null; step_rate: number | null };
export type FunnelStats = { funnel: { id: string; name: string; window_seconds: number }; steps: FunnelStep[] };
export const FUNNEL_WINDOWS: { seconds: number; label: string }[] = [
  { seconds: 1800, label: "30 minutes" },
  { seconds: 3600, label: "1 hour" },
  { seconds: 86400, label: "24 hours" },
  { seconds: 604800, label: "7 days" },
];

export type JourneyKind = "page" | "event" | "exit" | "start" | "other";
export type JourneyNode = { id: string; column: number; label: string; kind: JourneyKind; sessions: number; converted: number | null };
export type JourneyLink = { source: string; target: string; sessions: number };
export type JourneyStep = { label: string; kind: JourneyKind };
export type JourneyPath = { steps: JourneyStep[]; sessions: number; converted: number | null; rate: number | null };
export type JourneyExit = { label: string; kind: JourneyKind; column: number; exits: number; sessions: number; share: number };
export type Journeys = {
  direction: "after" | "before";
  columns: number;
  sessions: number;
  converted: number | null;
  rate: number | null;
  nodes: JourneyNode[];
  links: JourneyLink[];
  paths: JourneyPath[];
  exits: JourneyExit[];
  hidden: number;
  suppressed: boolean;
};
export type JourneyParams = {
  anchor: Matcher | null;
  direction: "after" | "before";
  depth: number;
  goal: string | null;
  outcome: "all" | "converted" | "not_converted";
};
export type StripeStatus = {
  connected: boolean;
  livemode?: boolean;
  key_hint?: string;
  webhook?: "managed" | "manual";
  connected_at?: string;
  last_event_at?: string | null;
  webhook_url: string;
};

export const REVENUE_DIMENSIONS = {
  source: "Source",
  medium: "Medium",
  campaign: "Campaign",
  landing_page: "Landing page",
  country: "Country",
  device: "Device",
  product: "Product",
} as const;
export type RevenueDimension = keyof typeof REVENUE_DIMENSIONS;

export const useStripeStatus = (siteId: string) =>
  useQuery({ queryKey: ["stripe", siteId], queryFn: () => api<StripeStatus>("GET", `/api/v1/sites/${siteId}/stripe`) });

export type RevenueCatStatus = {
  connected: boolean;
  sandbox: boolean;
  webhook_url: string;
  authorization?: string; // shown to admins only
  connected_at?: string;
  last_event_at?: string | null;
};

export const useRevenueCatStatus = (siteId: string) =>
  useQuery({
    queryKey: ["revenuecat", siteId],
    queryFn: () => api<RevenueCatStatus>("GET", `/api/v1/sites/${siteId}/revenuecat`),
  });

// useRevenueConnected reports whether any revenue source (Stripe or
// RevenueCat) is connected, which is what turns on the revenue reports.
export function useRevenueConnected(siteId: string) {
  const stripe = useStripeStatus(siteId);
  const rc = useRevenueCatStatus(siteId);
  return {
    isPending: stripe.isPending || rc.isPending,
    connected: !!stripe.data?.connected || !!rc.data?.connected,
  };
}
export function useRevenue(siteId: string, q: string, enabled = true) {
  const base = useStatsBase(siteId);
  return useQuery({
    queryKey: ["stats", siteId, "stats/revenue", q, base],
    queryFn: () => api<RevenueOverview>("GET", `${base}/stats/revenue?${q}`),
    placeholderData: keepPreviousData,
    enabled,
  });
}
export const useRevenueSeries = (siteId: string, q: string, enabled = true) =>
  useStat<RevenueSeries>(siteId, "stats/revenue/timeseries", q, { enabled });
export function useRevenueBreakdown(siteId: string, dim: RevenueDimension, q: string, limit = 10, enabled = true) {
  // Follows the stats base, so the public dashboard can use it too.
  const base = useStatsBase(siteId);
  return useQuery({
    queryKey: ["stats", siteId, `stats/revenue/breakdown/${dim}`, q, limit, base],
    queryFn: () => api<Breakdown<RevenueRow>>("GET", `${base}/stats/revenue/breakdown/${dim}?${q}&limit=${limit}`),
    placeholderData: keepPreviousData,
    enabled,
  });
}
export const goalsQuery = (siteId: string) => ({
  queryKey: ["goals", siteId],
  queryFn: async () => (await api<{ goals: Goal[] }>("GET", `/api/v1/sites/${siteId}/goals`)).goals,
});
export const useGoals = (siteId: string) => useQuery(goalsQuery(siteId));
export const useGoalStats = (siteId: string, q: string) =>
  useStat<{ goals: GoalStat[] }>(siteId, "stats/goals", q);
export const useFunnels = (siteId: string) =>
  useQuery({
    queryKey: ["funnels", siteId],
    queryFn: async () => (await api<{ funnels: Funnel[] }>("GET", `/api/v1/sites/${siteId}/funnels`)).funnels,
  });
export const useFunnelStats = (siteId: string, funnelId: string | null, q: string) =>
  useQuery({
    queryKey: ["stats", siteId, "funnel", funnelId, q],
    queryFn: () => api<FunnelStats>("GET", `/api/v1/sites/${siteId}/stats/funnels/${funnelId}?${q}`),
    enabled: !!funnelId,
    placeholderData: keepPreviousData,
  });

export function useJourneys(siteId: string, q: string, p: JourneyParams) {
  const extra = new URLSearchParams({ direction: p.direction, depth: String(p.depth), outcome: p.outcome });
  if (p.anchor) {
    extra.set("anchor_kind", p.anchor.kind);
    extra.set("anchor", p.anchor.match);
  }
  if (p.goal) extra.set("goal", p.goal);
  const qs = `${q}&${extra.toString()}`;
  return useQuery({
    queryKey: ["stats", siteId, "journeys", qs],
    queryFn: () => api<Journeys>("GET", `/api/v1/sites/${siteId}/stats/journeys?${qs}`),
    placeholderData: keepPreviousData,
  });
}

const moneyFormats = new Map<string, Intl.NumberFormat>();
function moneyFormat(currency: string, compact: boolean) {
  const key = currency + compact;
  let f = moneyFormats.get(key);
  if (!f) {
    f = new Intl.NumberFormat("en", {
      style: "currency",
      currency,
      ...(compact ? { notation: "compact", maximumFractionDigits: 1 } : {}),
    });
    moneyFormats.set(key, f);
  }
  return f;
}

const wholeFormats = new Map<string, Intl.NumberFormat>();
function wholeMoneyFormat(currency: string) {
  let f = wholeFormats.get(currency);
  if (!f) {
    f = new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 0 });
    wholeFormats.set(currency, f);
  }
  return f;
}

// fmtMoney formats an amount in minor units (cents), honouring zero-decimal
// currencies such as JPY.
export function fmtMoney(minor: number, currency: string, compact = false) {
  try {
    const digits = moneyFormat(currency, false).resolvedOptions().maximumFractionDigits ?? 2;
    const major = minor / 10 ** digits;
    if (compact && Math.abs(major) >= 10_000) return moneyFormat(currency, true).format(major);
    // Headline amounts in the thousands drop the cents ("$7,610").
    if (compact && Math.abs(major) >= 1_000) return wholeMoneyFormat(currency).format(major);
    return moneyFormat(currency, false).format(major);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`;
  }
}

// fmtMoneyTick formats axis ticks: whole units, compact ("€3K").
export function fmtMoneyTick(minor: number, currency: string) {
  try {
    const digits = moneyFormat(currency, false).resolvedOptions().maximumFractionDigits ?? 2;
    return new Intl.NumberFormat("en", { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(
      minor / 10 ** digits,
    );
  } catch {
    return String(Math.round(minor / 100));
  }
}

// ---- Core Web Vitals ----

export type VitalKey = "lcp" | "inp" | "cls" | "fcp" | "ttfb";
export type Rating = "good" | "needs_improvement" | "poor";
export type MetricSummary = {
  p75: number | null;
  good: number | null;
  needs_improvement: number | null;
  poor: number | null;
  samples: number;
};
export type VitalsResponse = {
  summary: { sessions: number; page_loads: number; metrics: Record<VitalKey, MetricSummary>; suppressed: boolean };
  thresholds: Record<VitalKey, [number, number]>;
};
export type VitalsRow = { value: string; page_loads: number; sessions: number } & Record<VitalKey, number | null>;
export type VitalsConversion = {
  metric: VitalKey;
  conversion: string;
  ratings: { rating: Rating; sessions: number | null; conversions: number | null; rate: number | null }[];
};

export const VITALS: { key: VitalKey; name: string; label: string; help: string }[] = [
  { key: "lcp", name: "LCP", label: "Largest Contentful Paint", help: "When the main content appeared." },
  { key: "inp", name: "INP", label: "Interaction to Next Paint", help: "How quickly the page responded to input." },
  { key: "cls", name: "CLS", label: "Cumulative Layout Shift", help: "How much the layout jumped around." },
  { key: "fcp", name: "FCP", label: "First Contentful Paint", help: "When anything first appeared." },
  { key: "ttfb", name: "TTFB", label: "Time to First Byte", help: "How quickly the server responded." },
];

export type HeatDevice = "desktop" | "tablet" | "mobile";
export type HeatCell = { col: number; row: number; clicks: number };
export type Heatmap = {
  page: string;
  device: HeatDevice;
  clicks: number;
  sessions: number;
  width: number; // typical window width, px
  height: number; // typical page height, px
  cols: number;
  row_h: number;
  cells: HeatCell[];
  hidden: number; // clicks in spots below the minimum group size
  scroll: number[] | null; // share of visits reaching each 10% of the page
};
export const useHeatmapPages = (siteId: string, q: string, device: HeatDevice) =>
  useStat<{ enabled: boolean; pages: { page: string; clicks: number }[] }>(siteId, "stats/heatmap/pages", `${q}&device=${device}`);
export const useHeatmap = (siteId: string, q: string, page: string | null, device: HeatDevice) =>
  useStat<Heatmap>(siteId, "stats/heatmap", `${q}&device=${device}&page=${encodeURIComponent(page ?? "")}`, { enabled: !!page });

export const useVitals = (siteId: string, q: string) => useStat<VitalsResponse>(siteId, "stats/vitals", q);
export const useVitalsBreakdown = (siteId: string, dim: "page" | "device" | "country", q: string, limit = 25) =>
  useStat<Breakdown<VitalsRow>>(siteId, `stats/vitals/breakdown/${dim}`, `${q}&limit=${limit}`);
export const useVitalsConversion = (siteId: string, q: string, metric: VitalKey, goal: string) =>
  useStat<VitalsConversion>(siteId, "stats/vitals/conversion", `${q}&metric=${metric}${goal ? `&goal=${goal}` : ""}`);

export function rate(key: VitalKey, v: number, thresholds: Record<VitalKey, [number, number]>): Rating {
  const [good, poor] = thresholds[key];
  return v <= good ? "good" : v <= poor ? "needs_improvement" : "poor";
}

export function fmtVital(key: VitalKey, v: number) {
  if (key === "cls") return v.toFixed(2);
  return v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`;
}
