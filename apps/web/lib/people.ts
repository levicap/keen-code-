"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "./api";

// Per-visitor reports (the board's User and Journey tabs and the visitor
// timeline). The API serves them only when the site owner turned small-group
// hiding off; otherwise they come back with enabled: false.

export type GoalSeries = {
  id: string;
  name: string;
  kind: string;
  visitors: number | null;
  points: { t: number; visitors: number | null }[];
};

export type Person = {
  key: string;
  country: string;
  region: string;
  device: string;
  os: string;
  browser: string;
  source: string;
  pageviews: number;
  first_seen: string;
  last_seen: string;
  spent: number; // minor units of the site currency
  customer: boolean;
  active: boolean[]; // last 7 days, oldest first
  completed_at?: string;
};

export type TimelineEvent = {
  ts: string;
  name: string;
  path: string;
  props?: Record<string, string>;
  source?: string;
  referrer?: string;
  landing?: boolean;
};

type People = { enabled: boolean; currency?: string; people?: Person[] };
type TimelineResponse = { enabled: boolean; currency?: string; timeline?: { person: Person; events: TimelineEvent[] } };

// Whether visit replays can show the site's live pages (the API checks the
// site's framing headers) and from which domain.
export const useReplayFrame = (siteId: string) =>
  useQuery({
    queryKey: ["replay-frame", siteId],
    queryFn: () => api<{ frameable: boolean; domain: string | null; reason: "" | "blocked" | "unreachable" | "error" | "no_domain" }>("GET", `/api/v1/sites/${siteId}/replay/frame`),
    staleTime: 60 * 60 * 1000,
  });

export const useGoalSeries = (siteId: string, q: string) =>
  useQuery({
    queryKey: ["stats", siteId, "goals/series", q],
    queryFn: () => api<{ goals: GoalSeries[] }>("GET", `/api/v1/sites/${siteId}/stats/goals/series?${q}`),
    placeholderData: keepPreviousData,
  });

// Query definitions shared by the hooks and the board's prefetch, so a
// prefetched result is exactly what the tab reads.
export const peopleQuery = (siteId: string, q: string) => ({
  queryKey: ["stats", siteId, "people", q],
  queryFn: () => api<People>("GET", `/api/v1/sites/${siteId}/stats/people?${q}`),
});

export const convertersQuery = (siteId: string, goalId: string, q: string) => ({
  queryKey: ["stats", siteId, "converters", goalId, q],
  queryFn: () => api<People>("GET", `/api/v1/sites/${siteId}/stats/goals/${goalId}/people?${q}`),
});

export const usePeople = (siteId: string, q: string, enabled = true) =>
  useQuery({ ...peopleQuery(siteId, q), placeholderData: keepPreviousData, enabled });

export const useConverters = (siteId: string, goalId: string | null, q: string) =>
  useQuery({ ...convertersQuery(siteId, goalId ?? "", q), placeholderData: keepPreviousData, enabled: !!goalId });

export const useTimeline = (siteId: string, key: string | null, q: string) =>
  useQuery({
    queryKey: ["stats", siteId, "timeline", key, q],
    queryFn: () => api<TimelineResponse>("GET", `/api/v1/sites/${siteId}/stats/people/${key}?${q}`),
    enabled: !!key,
  });
