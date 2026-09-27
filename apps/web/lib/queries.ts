"use client";

import { useQueries, useQuery } from "@tanstack/react-query";
import { api, type Invitation, type Member, type Org, type Site } from "./api";

export const keys = {
  orgs: ["orgs"] as const,
  org: (id: string) => ["org", id] as const,
  sites: (orgId: string) => ["sites", orgId] as const,
  site: (id: string) => ["site", id] as const,
  members: (orgId: string) => ["members", orgId] as const,
  invitations: (orgId: string) => ["invitations", orgId] as const,
};

export function useOrgs() {
  return useQuery({
    queryKey: keys.orgs,
    queryFn: async () => (await api<{ organizations: Org[] }>("GET", "/api/v1/orgs")).organizations,
  });
}

export function useSites(orgId: string) {
  return useQuery({
    queryKey: keys.sites(orgId),
    queryFn: async () => (await api<{ sites: Site[] }>("GET", `/api/v1/orgs/${orgId}/sites`)).sites,
  });
}

export function useSite(siteId: string) {
  return useQuery({
    queryKey: keys.site(siteId),
    queryFn: () => api<Site>("GET", `/api/v1/sites/${siteId}`),
    enabled: siteId !== "",
  });
}

export function useMembers(orgId: string) {
  return useQuery({
    queryKey: keys.members(orgId),
    queryFn: async () => (await api<{ members: Member[] }>("GET", `/api/v1/orgs/${orgId}/members`)).members,
  });
}

export function useInvitations(orgId: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.invitations(orgId),
    queryFn: async () => (await api<{ invitations: Invitation[] }>("GET", `/api/v1/orgs/${orgId}/invitations`)).invitations,
    enabled,
  });
}

// The user's own workspace: where new websites are created and whose team,
// audit log and settings the dashboard shows. Organizations are an internal
// grouping and are not surfaced in the UI.
export function useHomeOrg() {
  const orgs = useOrgs();
  const home = orgs.data?.find((o) => o.role === "owner") ?? orgs.data?.[0];
  return { ...orgs, data: home, orgs: orgs.data };
}

// Every website the user can access, across all workspaces they belong to.
export function useAllSites() {
  const orgs = useOrgs();
  const results = useQueries({
    queries: (orgs.data ?? []).map((o) => ({
      queryKey: keys.sites(o.id),
      queryFn: async () => (await api<{ sites: Site[] }>("GET", `/api/v1/orgs/${o.id}/sites`)).sites,
    })),
  });
  const pending = orgs.isPending || results.some((r) => r.isPending);
  const error = orgs.error ?? results.find((r) => r.error)?.error ?? null;
  const sites = results.flatMap((r) => r.data ?? []).sort((a, b) => a.name.localeCompare(b.name));
  return { pending, error, sites, orgs: orgs.data ?? [] };
}
