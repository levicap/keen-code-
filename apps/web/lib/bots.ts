"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import type { Breakdown, Period, ComparisonRange } from "./stats";
import { writePrimaryRange } from "./comparison";

export const BOT_CATEGORIES: Record<string, string> = {
  ai_training: "AI training", ai_search: "AI search", ai_assistant: "AI assistants",
  search: "Search engines", social: "Social previews", seo: "SEO tools",
  monitoring: "Monitoring", automation: "Other automation", suspected: "Suspected data-center traffic",
};
export type BotCrawler = { crawler: string; category: string; verified: boolean; requests: number };
export type BotPage = { path: string; requests: number };
export type BotReport = {
  requests: number | null; ai_requests: number | null; verified_requests: number | null;
  crawlers: Breakdown<BotCrawler>; pages: Breakdown<BotPage>;
  series: { time: string; requests: number | null }[]; suppressed: boolean;
};

export function useBotTraffic(siteId: string, period: Period, category: string, verification: string, page: string, primaryRange?: ComparisonRange) {
  const params = new URLSearchParams({ period });
  if (period === "custom" && primaryRange) writePrimaryRange(params, primaryRange);
  if (category) params.set("category", category);
  if (verification) params.set("verification", verification);
  if (page) params.set("page", page);
  return useQuery({
    queryKey: ["bots", siteId, params.toString()],
    queryFn: () => api<BotReport>("GET", `/api/v1/sites/${siteId}/stats/bots?${params}`),
    staleTime: 30_000,
  });
}
