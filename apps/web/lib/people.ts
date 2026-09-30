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

export const useGoalSeries = (siteId: string, q: string) =>
  useQuery({
    queryKey: ["stats", siteId, "goals/series", q],
    queryFn: () => api<{ goals: GoalSeries[] }>("GET", `/api/v1/sites/${siteId}/stats/goals/series?${q}`),
    placeholderData: keepPreviousData,
  });

export const usePeople = (siteId: string, q: string, enabled = true) =>
  useQuery({
    queryKey: ["stats", siteId, "people", q],
    queryFn: () => api<People>("GET", `/api/v1/sites/${siteId}/stats/people?${q}`),
    placeholderData: keepPreviousData,
    enabled,
  });

export const useConverters = (siteId: string, goalId: string | null, q: string) =>
  useQuery({
    queryKey: ["stats", siteId, "converters", goalId, q],
    queryFn: () => api<People>("GET", `/api/v1/sites/${siteId}/stats/goals/${goalId}/people?${q}`),
    placeholderData: keepPreviousData,
    enabled: !!goalId,
  });

export const useTimeline = (siteId: string, key: string | null, q: string) =>
  useQuery({
    queryKey: ["stats", siteId, "timeline", key, q],
    queryFn: () => api<TimelineResponse>("GET", `/api/v1/sites/${siteId}/stats/people/${key}?${q}`),
    enabled: !!key,
  });
