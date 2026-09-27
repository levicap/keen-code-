"use client";

import Link from "next/link";
import { Alert, Button, Card } from "@/components/ui";
import { exportDownloadURL, fmtBytes, fmtDateTime, useCreateExport, useExports } from "@/lib/lifecycle";

// ExportSection lets admins export all of a site's data as CSV/JSON.
export function ExportSection({ siteId, canManage }: { siteId: string; canManage: boolean }) {
  const exports = useExports(siteId, canManage);
  const create = useCreateExport(siteId);
  const list = exports.data?.exports ?? [];
  const busy = list.some((e) => e.status === "pending" || e.status === "running");

  return (
    <Card className="rounded-xl p-6 shadow-sm">
      <h3 className="font-semibold">Export</h3>
      <p className="mt-1 text-sm text-muted">
        Everything stored for this site — raw events within the retention period, daily aggregates, revenue, performance data,
        insights and settings — as CSV and JSON in a zip file. Downloads are available for 7 days.
      </p>
      {!canManage ? (
        <p className="mt-4 text-sm text-muted">Only admins can export data.</p>
      ) : (
        <>
          <Button className="mt-4" variant="secondary" loading={create.isPending} disabled={busy} onClick={() => create.mutate()}>
            {busy ? "Preparing export…" : "Export data"}
          </Button>
          {create.error && (
            <div className="mt-3">
              <Alert>{create.error.message}</Alert>
            </div>
          )}
          {list.length > 0 && (
            <ul className="mt-4 divide-y divide-border rounded-lg border border-border text-sm">
              {list.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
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
                    <a className="font-medium text-accent hover:underline" href={exportDownloadURL(siteId, e.id)} download>
                      Download
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <p className="mt-4 text-xs text-muted">
        Deleting data is in the{" "}
        <Link href={`/app/sites/${siteId}/privacy`} className="underline hover:text-text">
          Privacy Center
        </Link>
        . Importing data from other analytics tools isn’t supported yet.
      </p>
    </Card>
  );
}
