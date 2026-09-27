"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, type SessionResponse, type User } from "./api";

export const meKey = ["me"] as const;

// useSession returns the signed-in user, or null when signed out.
export function useSession() {
  return useQuery<User | null>({
    queryKey: meKey,
    queryFn: async () => {
      try {
        const res = await api<SessionResponse>("GET", "/api/v1/auth/me");
        return res.user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
    retry: (count, e) => !(e instanceof ApiError && e.status === 401) && count < 2,
  });
}

// useSetSession stores a freshly obtained session (login, signup, reset).
export function useSetSession() {
  const qc = useQueryClient();
  return (s: SessionResponse | null) => {
    if (s === null) {
      qc.clear();
      qc.setQueryData(meKey, null);
    } else {
      qc.setQueryData(meKey, s.user);
    }
  };
}

// safeNext only allows same-app relative paths as post-login redirects.
export function safeNext(next: string | null): string {
  if (next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\")) return next;
  return "/app";
}
