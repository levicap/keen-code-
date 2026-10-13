"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { siGooglesearchconsole } from "simple-icons";
import { Alert, Button, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useSubmit } from "@/lib/forms";
import { propertyLabel, searchConsoleConnectURL, searchConsoleKey, useSearchConsole } from "@/lib/searchconsole";

const OUTCOMES: Record<string, { kind: "success" | "info" | "error"; text: string }> = {
  connected: { kind: "success", text: "Google Search Console is connected. Search queries appear in the dashboard's Search tab." },
  choose: { kind: "info", text: "Connected. Choose which Search Console property belongs to this site." },
  cancelled: { kind: "info", text: "Connection cancelled on Google's screen. Nothing changed." },
  failed: { kind: "error", text: "Google didn't complete the connection. Please try again." },
  unavailable: { kind: "error", text: "Google Search Console isn't set up on this server yet." },
};

// SearchConsoleCard connects the site to Google Search Console (read-only),
// in the Integrations tab next to Stripe and RevenueCat.
export function SearchConsoleCard({ siteId, disabled }: { siteId: string; disabled: boolean }) {
  const qc = useQueryClient();
  const gsc = useSearchConsole(siteId).data;
  const outcome = OUTCOMES[useSearchParams().get("gsc") ?? ""];
  const save = useSubmit();
  const st = gsc?.status;
  const refresh = () => qc.invalidateQueries({ queryKey: searchConsoleKey(siteId) });

  return (
    <div className="flex flex-col gap-3 rounded-xl bg-surface p-4 shadow-sm transition-shadow hover:shadow-md">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-[#458CF5] shadow-sm">
            <svg aria-hidden viewBox="0 0 24 24" className="size-6" fill="#fff">
              <path d={siGooglesearchconsole.path} />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold">Google Search Console</h3>
              {st?.connected && (
                <span className="inline-flex items-center gap-1.5 rounded bg-good/10 px-1.5 py-0.5 text-[11px] font-medium text-good">
                  <span aria-hidden className="size-1.5 rounded-full bg-good" />
                  Connected
                </span>
              )}
            </div>
            <p className="mt-0.5 text-sm text-muted">
              See the Google searches that bring people to your site: queries, clicks, impressions and position. Read-only.
            </p>
          </div>
        </div>
        {st?.connected ? (
          <Button
            variant="secondary"
            className="shrink-0 self-start sm:self-center"
            disabled={disabled}
            loading={save.pending}
            onClick={() =>
              save.run(async () => {
                await api("DELETE", `/api/v1/sites/${siteId}/search-console`);
                await refresh();
              })
            }
          >
            Disconnect
          </Button>
        ) : (
          <a
            href={disabled || !gsc?.available ? undefined : searchConsoleConnectURL(siteId)}
            aria-disabled={disabled || !gsc?.available}
            className="inline-flex h-9 shrink-0 items-center self-start rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-strong aria-disabled:pointer-events-none aria-disabled:opacity-50 sm:self-center"
          >
            Connect
          </a>
        )}
      </div>

      {outcome && <Alert kind={outcome.kind}>{outcome.text}</Alert>}
      {gsc && !gsc.available && !st?.connected && (
        <p className="text-xs text-muted">Not available on this server yet (it needs a Google OAuth client).</p>
      )}
      {st?.error === "reconnect" && (
        <Alert>Google no longer accepts this connection (access was removed). Disconnect and connect again.</Alert>
      )}
      {st?.connected && st.properties && (
        <label className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-muted">Property</span>
          <span className="min-w-60 flex-1 sm:max-w-sm">
            <Select
              value={st.property}
              disabled={disabled || save.pending}
              onChange={(e) =>
                save.run(async () => {
                  await api("PUT", `/api/v1/sites/${siteId}/search-console`, { property: e.target.value });
                  await refresh();
                  await qc.invalidateQueries({ queryKey: ["stats", siteId, "search"] });
                })
              }
            >
              {!st.property && <option value="">Choose a property…</option>}
              {st.properties.map((p) => (
                <option key={p} value={p}>
                  {propertyLabel(p)}
                </option>
              ))}
            </Select>
          </span>
        </label>
      )}
      {save.error && <Alert>{save.error}</Alert>}
    </div>
  );
}
