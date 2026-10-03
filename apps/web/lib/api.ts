// Browser client for the Keen Analytics API. The session lives in an HttpOnly cookie
// on the API origin; state-changing requests also carry the CSRF token that
// the API returns with the session.

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080";
export const COLLECTOR_URL = process.env.NEXT_PUBLIC_COLLECTOR_URL ?? "http://localhost:8081";

let csrfToken = "";

export function setCsrfToken(token: string) {
  csrfToken = token;
}

// Fired on window when the API answers 402 (feature not in the plan).
export const PLAN_REQUIRED_EVENT = "keen:plan-required";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export async function api<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET" && csrfToken) headers["X-CSRF-Token"] = csrfToken;

  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers,
      credentials: "include",
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "network", "Can't reach Keen Analytics. Check your connection and try again.");
  }

  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error ?? {};
    // A paid feature was refused: let the upgrade prompt know.
    if (res.status === 402 && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(PLAN_REQUIRED_EVENT, { detail: e.message ?? "" }));
    }
    throw new ApiError(res.status, e.code ?? "unknown", e.message ?? "Something went wrong.", e.fields ?? {});
  }
  if (data && typeof data.csrf_token === "string") setCsrfToken(data.csrf_token);
  if (data?.session && typeof data.session.csrf_token === "string") setCsrfToken(data.session.csrf_token);
  return data as T;
}

// Shared API types.
export type Role = "owner" | "admin" | "viewer";

export type User = { id: string; email: string; name: string; created_at: string };
export type SessionResponse = { user: User; csrf_token: string };

export type Org = { id: string; name: string; role: Role; created_at: string };
export type Member = { user_id: string; email: string; name: string; role: Role; joined_at: string };
export type Invitation = { id: string; email: string; role: Role; expires_at: string; created_at: string };

export type Site = {
  id: string;
  organization_id: string;
  public_id: string;
  name: string;
  domains: string[];
  timezone: string;
  currency: string;
  identity_mode: "cookieless" | "first_party";
  first_party_ttl_days: number;
  k_threshold: number;
  raw_retention_days: number;
  agg_retention_months: number;
  respect_gpc: boolean;
  vitals_enabled: boolean;
  heatmaps_enabled: boolean;
  ai_enabled: boolean;
  share_token: string | null; // public dashboard link secret; null when not shared
  share_revenue: boolean;
  badge_enabled: boolean; // public live badge (people online now)
  created_at: string;
};

export function trackingSnippet(
  site: Pick<Site, "public_id" | "identity_mode" | "first_party_ttl_days" | "vitals_enabled" | "heatmaps_enabled">,
): string {
  const main =
    site.identity_mode === "first_party"
      ? `<script defer data-site="${site.public_id}" data-ttl="${site.first_party_ttl_days}" src="${COLLECTOR_URL}/js/a.p.js"></script>`
      : `<script defer data-site="${site.public_id}" src="${COLLECTOR_URL}/js/a.js"></script>`;
  const vitals = site.vitals_enabled
    ? `\n<script defer data-site="${site.public_id}" src="${COLLECTOR_URL}/js/v.js"></script>`
    : "";
  const heatmaps = site.heatmaps_enabled
    ? `\n<script defer data-site="${site.public_id}" src="${COLLECTOR_URL}/js/h.js"></script>`
    : "";
  return main + vitals + heatmaps;
}
