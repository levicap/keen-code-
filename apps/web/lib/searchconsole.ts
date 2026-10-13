"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { API_URL, api } from "./api";

// Google Search Console: a site's connection, and the search queries and
// pages that brought people to it (Google's own aggregate data).

export type SearchConsoleStatus = {
  available: boolean; // the server has a Google OAuth client configured
  status: { connected: boolean; property: string; properties?: string[]; since?: string; error?: string };
};

export type SearchRow = { key: string; clicks: number; impressions: number; ctr: number; position: number };

export type SearchReport = {
  connected: boolean;
  start: string;
  end: string;
  totals?: SearchRow;
  rows?: SearchRow[];
  error?: "reconnect" | "unavailable";
};

export const searchConsoleKey = (siteId: string) => ["search-console", siteId];

export const useSearchConsole = (siteId: string) =>
  useQuery({
    queryKey: searchConsoleKey(siteId),
    queryFn: () => api<SearchConsoleStatus>("GET", `/api/v1/sites/${siteId}/search-console`),
  });

export const useSearchReport = (siteId: string, q: string, dim: "query" | "page") =>
  useQuery({
    queryKey: ["stats", siteId, "search", q, dim],
    queryFn: () => api<SearchReport>("GET", `/api/v1/sites/${siteId}/stats/search?${q}&dim=${dim}&limit=100`),
    placeholderData: keepPreviousData,
  });

// The browser goes to the API, which sends it on to Google's consent screen.
export const searchConsoleConnectURL = (siteId: string) => `${API_URL}/api/v1/sites/${siteId}/search-console/connect`;

// "sc-domain:example.com" -> "example.com (all of it)"; URL properties as is.
export function propertyLabel(p: string) {
  return p.startsWith("sc-domain:") ? `${p.slice("sc-domain:".length)} (domain)` : p;
}
