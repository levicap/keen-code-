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
// tab is hidden. Until the stream delivers, and whenever it fails, the count
// is polled instead, so the number never waits on the stream.
export function useOnline(base: string) {
  const [streamed, setStreamed] = useState<number | undefined>(undefined);
  const [live, setLive] = useState(false);

  useEffect(() => {
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const open = () => {
      es?.close();
      clearTimeout(retry);
      const source = new EventSource(`${API_URL}${base}/stats/online/stream`, { withCredentials: true });
      es = source;
      source.addEventListener("online", (e) => {
        setLive(true);
        setStreamed(Number((e as MessageEvent<string>).data));
      });
      source.onerror = () => {
        setLive(false);
        // After the server ends the stream the browser reconnects by itself;
        // an error response (404, 5xx, blocked request) closes it for good,
        // so try again later while polling fills in.
        if (source.readyState === EventSource.CLOSED && es === source) {
          es = null;
          if (!document.hidden) retry = setTimeout(open, 30_000);
        }
      };
    };
    const onVisibility = () => {
      if (document.hidden) {
        es?.close();
        es = null;
        clearTimeout(retry);
        setLive(false);
      } else if (!es) open();
    };
    if (!document.hidden) open();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      es?.close();
      clearTimeout(retry);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [base]);

  const polled = useQuery({
    queryKey: ["online", base],
    queryFn: async () => (await api<Realtime>("GET", `${base}/stats/realtime`)).visitors,
    refetchInterval: ONLINE_FALLBACK_MS,
    staleTime: 0,
    enabled: !live,
  });
  return { data: live ? streamed : (polled.data ?? streamed) };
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
