"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export type AIStatus = {
  configured: boolean;
  enabled: boolean;
  daily_limit: number;
  used_today: number;
  model?: string;
};

export type Statement = {
  text: string;
  verified: boolean;
  problems?: string[];
};
export type Fact = Statement & { evidence: string[] };
export type Calculation = {
  description: string;
  formula: string;
  result: string;
  verified: boolean;
  problems?: string[];
};
export type Answer = {
  headline: Statement;
  facts: Fact[];
  calculations: Calculation[];
  assumptions: string[];
  recommendations: Statement[];
  verified: boolean;
  refused?: boolean;
  message?: string;
};
export type ToolCall = {
  id: string;
  name: string;
  input: Record<string, unknown>;
  result?: unknown;
  error?: string;
};
export type Exchange = {
  id: string;
  question: string;
  answer: Answer;
  tool_calls: ToolCall[];
  model: string;
  created_at: string;
};
export type Conversation = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

export type Insight = {
  id: string;
  kind: string;
  severity: "positive" | "info" | "warning";
  title: string;
  body: string;
  evidence: Record<string, unknown>;
  period_start: string;
  period_end: string;
  created_at: string;
};

const aiKeys = {
  status: (siteId: string) => ["ai", siteId, "status"] as const,
  conversations: (siteId: string) => ["ai", siteId, "conversations"] as const,
  conversation: (siteId: string, id: string) => ["ai", siteId, "conversation", id] as const,
  insights: (siteId: string) => ["insights", siteId] as const,
};

export const useAIStatus = (siteId: string) =>
  useQuery({
    queryKey: aiKeys.status(siteId),
    queryFn: () => api<AIStatus>("GET", `/api/v1/sites/${siteId}/ai/status`),
  });

export const useConversations = (siteId: string) =>
  useQuery({
    queryKey: aiKeys.conversations(siteId),
    queryFn: async () =>
      (await api<{ conversations: Conversation[] }>("GET", `/api/v1/sites/${siteId}/ai/conversations`)).conversations,
  });

export const useConversation = (siteId: string, id: string | null) =>
  useQuery({
    queryKey: aiKeys.conversation(siteId, id ?? ""),
    queryFn: () =>
      api<{ conversation: Conversation; exchanges: Exchange[] }>("GET", `/api/v1/sites/${siteId}/ai/conversations/${id}`),
    enabled: !!id,
  });

export function useAsk(siteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { question: string; conversationId: string | null }) =>
      api<{ conversation_id: string; exchange: Exchange }>("POST", `/api/v1/sites/${siteId}/ai/ask`, {
        question: v.question,
        conversation_id: v.conversationId ?? undefined,
      }),
    onSuccess: (res, v) => {
      // Append to the cached conversation so the answer shows without a refetch.
      qc.setQueryData<{ conversation: Conversation; exchanges: Exchange[] }>(
        aiKeys.conversation(siteId, res.conversation_id),
        (old) =>
          old
            ? { ...old, exchanges: [...old.exchanges, res.exchange] }
            : {
                conversation: {
                  id: res.conversation_id,
                  title: v.question,
                  created_at: res.exchange.created_at,
                  updated_at: res.exchange.created_at,
                },
                exchanges: [res.exchange],
              },
      );
      qc.invalidateQueries({ queryKey: aiKeys.conversations(siteId) });
      qc.invalidateQueries({ queryKey: aiKeys.status(siteId) });
    },
  });
}

export function useDeleteConversation(siteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>("DELETE", `/api/v1/sites/${siteId}/ai/conversations/${id}`),
    onSuccess: (_, id) => {
      qc.removeQueries({ queryKey: aiKeys.conversation(siteId, id) });
      qc.invalidateQueries({ queryKey: aiKeys.conversations(siteId) });
    },
  });
}

export const useInsights = (siteId: string, limit = 30) =>
  useQuery({
    queryKey: [...aiKeys.insights(siteId), limit],
    queryFn: async () => (await api<{ insights: Insight[] }>("GET", `/api/v1/sites/${siteId}/insights?limit=${limit}`)).insights,
  });

export function useRefreshInsights(siteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ created: number }>("POST", `/api/v1/sites/${siteId}/insights/refresh`),
    onSuccess: () => qc.invalidateQueries({ queryKey: aiKeys.insights(siteId) }),
  });
}

// Human labels for the analyst's tools.
export const TOOL_LABELS: Record<string, string> = {
  get_overview: "Traffic overview",
  get_revenue: "Revenue",
  get_sources: "Traffic sources",
  get_pages: "Pages",
  get_conversion: "Conversion by segment",
  compare_periods: "Period comparison",
  get_funnel: "Funnel",
  get_goals: "Goals",
  get_core_web_vitals: "Core Web Vitals",
  detect_anomalies: "Automated checks",
};

export function describeToolCall(call: ToolCall): string {
  const label = TOOL_LABELS[call.name] ?? call.name;
  const parts = ["period", "dimension", "metric", "funnel", "by"]
    .map((k) => call.input?.[k])
    .filter((v): v is string => typeof v === "string" && v !== "" && v !== "none");
  return parts.length ? `${label} · ${parts.join(" · ")}` : label;
}
