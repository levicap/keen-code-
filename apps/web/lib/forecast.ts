"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

// Forecast Duel: members predict the site's week; Keen Analytics plays too.

export type ForecastNumbers = { visitors: number; revenue: number | null };
export type ForecastEntry = ForecastNumbers & { user_id: string; name: string; me: boolean; score?: number; hidden?: boolean };
export type ForecastState = {
  week_start: string;
  week_end: string;
  locks_at: string;
  open: boolean;
  currency: string;
  revenue_connected: boolean;
  so_far: ForecastNumbers;
  keen: ForecastNumbers | null;
  entries: ForecastEntry[];
  next_week_start: string;
  my_next: ForecastNumbers | null;
  last_week: {
    week_start: string;
    actual: ForecastNumbers;
    keen: ForecastNumbers | null;
    keen_score: number | null;
    entries: ForecastEntry[];
    winner: string;
  } | null;
  leaderboard: { user_id: string; name: string; me: boolean; weeks: number; avg_score: number; wins: number }[];
};

const key = (siteId: string) => ["forecast", siteId];

export const useForecast = (siteId: string) =>
  useQuery({ queryKey: key(siteId), queryFn: () => api<ForecastState>("GET", `/api/v1/sites/${siteId}/forecast`) });

export function usePredict(siteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (n: { visitors: number; revenue: number | null }) => api<ForecastState>("PUT", `/api/v1/sites/${siteId}/forecast`, n),
    onSuccess: (st) => qc.setQueryData(key(siteId), st),
  });
}
