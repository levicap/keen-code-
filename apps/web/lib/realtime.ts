"use client";

import { useEffect, useState } from "react";
import { api, API_URL } from "./api";
import type { Realtime } from "./stats";

// useRealtime streams snapshots over server-sent events and falls back to
// polling if the stream can't be kept open (e.g. a proxy buffers it).
export function useRealtime(siteId: string) {
  const [data, setData] = useState<Realtime | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let closed = false;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;

    const poll = async () => {
      try {
        setData(await api<Realtime>("GET", `/api/v1/sites/${siteId}/stats/realtime`));
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Realtime data unavailable.");
      }
      if (!closed) pollTimer = setTimeout(poll, 5000);
    };

    const es = new EventSource(`${API_URL}/api/v1/sites/${siteId}/stats/realtime/stream`, { withCredentials: true });
    es.addEventListener("snapshot", (ev) => {
      failures = 0;
      setError(null);
      setData(JSON.parse((ev as MessageEvent).data));
    });
    es.onerror = () => {
      // The server ends streams every few minutes; EventSource reconnects on
      // its own. Repeated failures mean streaming doesn't work here.
      if (++failures >= 3) {
        es.close();
        if (!closed && !pollTimer) poll();
      }
    };

    return () => {
      closed = true;
      es.close();
      clearTimeout(pollTimer);
    };
  }, [siteId]);

  return { data, error };
}
