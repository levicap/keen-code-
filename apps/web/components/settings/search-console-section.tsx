"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { siGooglesearchconsole } from "simple-icons";
import { Alert, Button, Select } from "@/components/ui";
import { BrandTile, SettingsCard, StatusPill } from "@/components/settings/parts";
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
    <SettingsCard
      icon={
        <BrandTile color="#458CF5">
          <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="#fff">
            <path d={siGooglesearchconsole.path} />
          </svg>
        </BrandTile>
      }
      title="Google Search Console"
      description="See the Google searches that bring people to your site: queries, clicks, impressions and position. Read-only."
      actions={
        <>
          {st?.connected && (
            <StatusPill>
              <span aria-hidden className="size-1.5 rounded-full bg-good" />
              Connected
            </StatusPill>
          )}
          {st?.connected ? (
            <Button
              variant="secondary"
              className="shrink-0"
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
              className="inline-flex h-10 shrink-0 items-center rounded-[11px] bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-strong aria-disabled:pointer-events-none aria-disabled:opacity-50"
            >
              Connect
            </a>
          )}
        </>
      }
    >

      {outcome && <Alert kind={outcome.kind}>{outcome.text}</Alert>}
      {gsc && !gsc.available && !st?.connected && (
        <p className="text-xs text-muted">Not available on this server yet (it needs a Google OAuth client).</p>
      )}
      {st?.error === "reconnect" && (
        <Alert>Google no longer accepts this connection (access was removed). Disconnect and connect again.</Alert>
      )}
      {st?.connected && st.properties && (
        <label className="flex flex-wrap items-center gap-3 text-sm">
          <span className="font-semibold">Property</span>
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
    </SettingsCard>
  );
}
