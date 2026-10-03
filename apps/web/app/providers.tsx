"use client";

import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { KeenAnalytics } from "keen-analytics/react";
import { KEEN_HOST, KEEN_SITE_ID } from "@/lib/site";

let browserQueryClient: QueryClient | undefined;

function getQueryClient() {
  const make = () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } } });
  if (typeof window === "undefined") return make();
  browserQueryClient ??= make();
  return browserQueryClient;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={getQueryClient()}>
      {/* Keen Analytics measures its own website with its own package. It
          counts nothing on localhost, so development visits aren't recorded. */}
      {/* Core Web Vitals are on in this site's settings; the tracker loads v.js itself. */}
      {KEEN_SITE_ID && <KeenAnalytics site={KEEN_SITE_ID} host={KEEN_HOST} />}
      {children}
    </QueryClientProvider>
  );
}
