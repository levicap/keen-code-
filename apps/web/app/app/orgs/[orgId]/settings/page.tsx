"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Alert, Card, PageHeader, Spinner, cx } from "@/components/ui";
import { fmtDateTime, useDeletions, type DeletionRequest } from "@/lib/lifecycle";
import { useOrgs, useSites } from "@/lib/queries";

const SCOPE: Record<DeletionRequest["scope"], string> = {
  site_data: "Analytics data of a website",
  site: "Website",
  org: "All websites",
};

export default function OrgSettingsPage() {
  const { orgId } = useParams<{ orgId: string }>();
  const orgs = useOrgs();
  const org = orgs.data?.find((o) => o.id === orgId);
  const canManage = org?.role === "owner" || org?.role === "admin";
  const deletions = useDeletions(orgId, canManage);
  const sites = useSites(orgId);

  if (orgs.isPending) return <Spinner />;
  if (!org) return <Alert>Not found.</Alert>;

  const siteName = (id: string | null) => sites.data?.find((s) => s.id === id)?.name;

  return (
    <>
      <PageHeader
        title="Workspace"
        description={
          <>
            Website settings are on each website’s Settings tab. Your login and account deletion are in{" "}
            <Link className="underline" href="/app/account">
              Account
            </Link>
            .
          </>
        }
      />
      <div className="flex flex-col gap-6">
        {canManage && (
          <Card className="p-6">
            <h2 className="font-medium">Deletions</h2>
            <p className="mt-1 text-sm text-muted">
              Deleting a website or its data stops collection at once and then removes the data from every store: the analytics
              database, application database, export storage and job queue. Backups expire within 30 days.
            </p>
            {deletions.data?.length === 0 && <p className="mt-4 text-sm text-muted">Nothing has been deleted.</p>}
            {deletions.data && deletions.data.length > 0 && (
              <ul className="mt-4 divide-y divide-border rounded-md border border-border text-sm">
                {deletions.data.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <span>
                      {SCOPE[d.scope]}
                      {d.site_id && siteName(d.site_id) ? ` · ${siteName(d.site_id)}` : ""}
                      <span className="block text-xs text-muted">Requested {fmtDateTime(d.created_at)}</span>
                    </span>
                    <span
                      className={cx(
                        "text-xs font-medium",
                        d.status === "done" ? "text-good" : d.status === "failed" ? "text-warning" : "text-muted",
                      )}
                    >
                      {d.status === "done"
                        ? `✓ Completed ${d.completed_at ? fmtDateTime(d.completed_at) : ""}`
                        : d.status === "failed"
                          ? "! Retrying"
                          : `In progress (${d.steps_done.length} of ${d.scope === "site_data" ? 5 : 6} steps)`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
