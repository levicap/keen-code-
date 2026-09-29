"use client";

import { useEffect, useState } from "react";
import { api } from "./api";
import type { Realtime } from "./stats";

// How often the Realtime page (globe, lists and live visitors) refreshes.
export const REALTIME_REFRESH_MS = 30_000;

// useRealtime loads a realtime snapshot now and then every
// REALTIME_REFRESH_MS. It pauses while the tab is hidden and refreshes as
// soon as it's visible again.
export function useRealtime(siteId: string) {
  const [data, setData] = useState<Realtime | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      clearTimeout(timer);
      try {
        const snap = await api<Realtime>("GET", `/api/v1/sites/${siteId}/stats/realtime`);
        if (!closed) {
          setData(snap);
          setError(null);
        }
      } catch (e) {
        if (!closed) setError(e instanceof Error ? e.message : "Realtime data unavailable.");
      }
      if (!closed && !document.hidden) timer = setTimeout(load, REALTIME_REFRESH_MS);
    };
    const onVisibility = () => {
      if (!document.hidden) load();
      else clearTimeout(timer);
    };

    load();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      closed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [siteId]);

  return { data, error };
}
