"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, type SessionResponse, type User } from "./api";
import { AUTH_HINT } from "./auth-hint";

export const meKey = ["me"] as const;

// Keeps the "signed in" display hint (lib/auth-hint) in step with the session.
function rememberAuth(signedIn: boolean) {
  try {
    if (signedIn) localStorage.setItem(AUTH_HINT, "1");
    else localStorage.removeItem(AUTH_HINT);
  } catch {}
  if (signedIn) document.documentElement.dataset.auth = "in";
  else delete document.documentElement.dataset.auth;
}

// useSession returns the signed-in user, or null when signed out.
export function useSession() {
  return useQuery<User | null>({
    queryKey: meKey,
    queryFn: async () => {
      const user = await fetchSession();
      rememberAuth(!!user);
      return user;
    },
    staleTime: 60_000,
    retry: (count, e) => !(e instanceof ApiError && e.status === 401) && count < 2,
  });
}

async function fetchSession(): Promise<User | null> {
  try {
    // /auth/session answers "signed out" with 200 and user: null, so
    // public pages don't log a 401 in the console.
    return (await api<{ user: User | null }>("GET", "/api/v1/auth/session")).user;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null;
    // An API from before /auth/session: ask /auth/me instead.
    if (e instanceof ApiError && e.status === 404) {
      try {
        return (await api<SessionResponse>("GET", "/api/v1/auth/me")).user;
      } catch (e2) {
        if (e2 instanceof ApiError && e2.status === 401) return null;
        throw e2;
      }
    }
    throw e;
  }
}

// useSetSession stores a freshly obtained session (login, signup, reset).
export function useSetSession() {
  const qc = useQueryClient();
  return (s: SessionResponse | null) => {
    rememberAuth(s !== null);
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
