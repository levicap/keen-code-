"use client";

import Link from "next/link";
import { Alert, Button } from "@/components/ui";
import { SettingsCard } from "@/components/settings/parts";
import { exportDownloadURL, fmtBytes, fmtDateTime, useCreateExport, useExports } from "@/lib/lifecycle";

// ExportSection lets admins export all of a site's data as CSV/JSON.
export function ExportSection({ siteId, canManage }: { siteId: string; canManage: boolean }) {
  const exports = useExports(siteId, canManage);
  const create = useCreateExport(siteId);
  const list = exports.data?.exports ?? [];
  const busy = list.some((e) => e.status === "pending" || e.status === "running");

  return (
    <SettingsCard
      title="Export"
      description="Everything stored for this site (raw events within the retention period, daily aggregates, revenue, performance data, insights and settings) as CSV and JSON in a zip file. Downloads are available for 7 days."
    >
      {!canManage ? (
        <p className="text-sm text-muted">Only admins can export data.</p>
      ) : (
        <>
          <Button
            className="self-start"
            loading={create.isPending}
            disabled={busy}
            onClick={() => create.mutate()}
          >
            {busy ? "Preparing export…" : "Export data"}
          </Button>
          {create.error && <Alert>{create.error.message}</Alert>}
          {list.length > 0 && (
            <ul className="divide-y divide-border/60 rounded-xl border border-border text-sm">
              {list.map((e) => (
                <li key={e.id} className="flex min-h-12 flex-wrap items-center justify-between gap-2 px-3.5 py-2 tabular-nums">
                  <span>
                    {fmtDateTime(e.created_at)}
                    <span className="block text-xs text-muted">
                      {e.status === "ready" && e.expires_at
                        ? `${fmtBytes(e.size_bytes)} · available until ${fmtDateTime(e.expires_at)}`
                        : e.status === "failed"
                          ? e.error || "Failed"
                          : e.status === "expired"
                            ? "Expired and deleted"
                            : "Preparing…"}
                    </span>
                  </span>
                  {e.status === "ready" && (
                    <a
                      className="inline-flex h-8 items-center rounded-[9px] border border-border bg-surface px-3 text-[13px] font-semibold hover:bg-surface-2"
                      href={exportDownloadURL(siteId, e.id)}
                      download
                    >
                      Download
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <p className="text-xs text-muted">
        Deleting data is in the{" "}
        <Link href={`/app/sites/${siteId}/privacy`} className="underline hover:text-text">
          Privacy Center
        </Link>
        . Importing data from other analytics tools isn’t supported yet.
      </p>
    </SettingsCard>
  );
}
