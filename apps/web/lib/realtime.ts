"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { API_URL, api } from "./api";
import type { Realtime } from "./stats";

// How often the Realtime page (globe, lists and live visitors) refreshes.
export const REALTIME_REFRESH_MS = 5_000;

// Polling interval for the "online now" count when the live stream can't be
// used.
const ONLINE_FALLBACK_MS = 5_000;

// useOnline returns the number of visitors in the realtime window, live: the
// API streams the count (server-sent events) whenever it changes, within a
// second or two of a visitor arriving. base is the stats base path
// (/api/v1/sites/<id> or /api/v1/share/<token>). The stream closes while the
// tab is hidden. If it can't connect, the count is polled instead.
export function useOnline(base: string) {
  const [streamed, setStreamed] = useState<number | undefined>(undefined);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    let es: EventSource | null = null;
    let failures = 0;
    const open = () => {
      es?.close();
      es = new EventSource(`${API_URL}${base}/stats/online/stream`, { withCredentials: true });
      es.addEventListener("online", (e) => {
        failures = 0;
        setFallback(false);
        setStreamed(Number((e as MessageEvent<string>).data));
      });
      // The browser reconnects on its own when the server ends the stream;
      // repeated failures (a proxy that buffers, a blocked request) switch
      // to polling until the next successful message.
      es.onerror = () => {
        if (++failures >= 3) setFallback(true);
      };
    };
    const onVisibility = () => {
      if (document.hidden) {
        es?.close();
        es = null;
      } else if (!es) open();
    };
    if (!document.hidden) open();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      es?.close();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [base]);

  const polled = useQuery({
    queryKey: ["online", base],
    queryFn: async () => (await api<Realtime>("GET", `${base}/stats/realtime`)).visitors,
    refetchInterval: ONLINE_FALLBACK_MS,
    staleTime: 0,
    enabled: fallback,
  });
  return { data: fallback ? (polled.data ?? streamed) : streamed };
}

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
