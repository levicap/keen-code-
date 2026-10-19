"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { API_URL, api } from "./api";

export type Export = {
  id: string;
  status: "pending" | "running" | "ready" | "failed" | "expired";
  size_bytes: number;
  error?: string;
  created_at: string;
  completed_at: string | null;
  expires_at: string | null;
};

export type APIKey = { id: string; name: string; scope: "site" | "crawler_ingest"; prefix: string; created_at: string; last_used_at: string | null };

export type DeletionRequest = {
  id: string;
  site_id: string | null;
  scope: "site_data" | "site" | "org";
  status: "pending" | "running" | "done" | "failed";
  steps_done: string[];
  created_at: string;
  completed_at: string | null;
};

export type AuditEntry = {
  id: number;
  action: string;
  actor_email: string | null;
  target_type: string;
  target_id: string;
  metadata: Record<string, unknown>;
  created_at: string;
};

export function useExports(siteId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["exports", siteId],
    queryFn: () => api<{ exports: Export[]; ttl_hours: number }>("GET", `/api/v1/sites/${siteId}/exports`),
    enabled,
    // Poll while an export is being prepared.
    refetchInterval: (q) => (q.state.data?.exports.some((e) => e.status === "pending" || e.status === "running") ? 2000 : false),
  });
}

export function useCreateExport(siteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ id: string }>("POST", `/api/v1/sites/${siteId}/exports`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["exports", siteId] }),
  });
}

export const exportDownloadURL = (siteId: string, id: string) => `${API_URL}/api/v1/sites/${siteId}/exports/${id}/download`;

export function useAPIKeys(siteId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["api-keys", siteId],
    queryFn: async () => (await api<{ keys: APIKey[] }>("GET", `/api/v1/sites/${siteId}/api-keys`)).keys,
    enabled,
  });
}

export function useDeletions(orgId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["deletions", orgId],
    queryFn: async () => (await api<{ deletions: DeletionRequest[] }>("GET", `/api/v1/orgs/${orgId}/deletions`)).deletions,
    enabled,
    refetchInterval: (q) => (q.state.data?.some((d) => d.status !== "done") ? 2000 : false),
  });
}

export function useAuditLog(orgId: string, before: number | null, enabled: boolean) {
  return useQuery({
    queryKey: ["audit", orgId, before],
    queryFn: async () =>
      (
        await api<{ entries: AuditEntry[] }>(
          "GET",
          `/api/v1/orgs/${orgId}/audit-log?limit=50${before ? `&before=${before}` : ""}`,
        )
      ).entries,
    enabled,
  });
}

export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function fmtDateTime(iso: string) {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
}
