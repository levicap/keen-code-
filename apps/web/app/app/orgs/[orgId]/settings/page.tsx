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
        title="Workspace settings"
        description={
          <>
            Website settings are on each website’s Settings tab. Your login and account deletion are in{" "}
            <Link className="font-medium text-text underline underline-offset-2" href="/app/account">
              Account
            </Link>
            .
          </>
        }
      />
      <div className="flex flex-col gap-5">
        <Card className="p-6">
          <p className="text-[13px] text-muted">Workspace</p>
          <p className="mt-0.5 text-lg font-semibold">{org.name}</p>
          <p className="mt-1 text-[13.5px] text-muted">
            Your role: <span className="font-medium text-text capitalize">{org.role}</span>
          </p>
        </Card>
        {canManage && (
          <Card className="flex flex-col gap-4 p-6">
            <div>
              <h2 className="text-base font-semibold">Deletions</h2>
              <p className="mt-1 text-[13.5px] leading-relaxed text-muted">
                Deleting a website or its data stops collection at once and then removes the data from every store: the analytics
                database, application database, export storage and job queue. Backups expire within 30 days.
              </p>
            </div>
            {deletions.data?.length === 0 && <p className="rounded-xl bg-surface-2/60 p-3.5 text-sm text-muted">Nothing has been deleted.</p>}
            {deletions.data && deletions.data.length > 0 && (
              <ul className="divide-y divide-border/60 rounded-xl border border-border text-sm">
                {deletions.data.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <span className="min-w-0">
                      <span className="font-medium">{SCOPE[d.scope]}</span>
                      {d.site_id && siteName(d.site_id) ? ` · ${siteName(d.site_id)}` : ""}
                      <span className="block text-xs text-muted">Requested {fmtDateTime(d.created_at)}</span>
                    </span>
                    <span
                      className={cx(
                        "rounded-full px-2.5 py-1 text-xs font-semibold",
                        d.status === "done" ? "bg-good-soft text-good" : d.status === "failed" ? "bg-warning-soft text-warning" : "bg-surface-2 text-muted",
                      )}
                    >
                      {d.status === "done"
                        ? `Completed ${d.completed_at ? fmtDateTime(d.completed_at) : ""}`
                        : d.status === "failed"
                          ? "Retrying"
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
