"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { Alert, Button, Card, PageHeader, Spinner } from "@/components/ui";
import { fmtDateTime, useAuditLog, type AuditEntry } from "@/lib/lifecycle";
import { useOrgs, useSites } from "@/lib/queries";

// Plain-language descriptions of audited actions.
const ACTIONS: Record<string, string> = {
  "org.create": "Created the workspace",
  "org.rename": "Renamed the workspace",
  "invitation.create": "Invited a team member",
  "invitation.revoke": "Revoked an invitation",
  "invitation.accept": "Joined the team",
  "member.role_change": "Changed a member’s role",
  "member.remove": "Removed a member",
  "site.create": "Added a site",
  "site.settings_update": "Changed site settings",
  "site.domain_add": "Added a domain",
  "site.domain_remove": "Removed a domain",
  "stripe.connect": "Connected Stripe",
  "stripe.disconnect": "Disconnected Stripe",
  "revenuecat.connect": "Connected RevenueCat",
  "revenuecat.disconnect": "Disconnected RevenueCat",
  "goal.create": "Added a goal",
  "goal.delete": "Removed a goal",
  "funnel.create": "Added a funnel",
  "funnel.delete": "Removed a funnel",
  "api_key.create": "Created an API key",
  "api_key.revoke": "Revoked an API key",
  "export.create": "Requested a data export",
  "export.download": "Downloaded a data export",
  "deletion.request": "Requested a deletion",
  "deletion.complete": "Deletion completed",
};

function describe(e: AuditEntry, siteName: (id: string) => string | undefined) {
  let text = ACTIONS[e.action] ?? e.action;
  const m = e.metadata ?? {};
  if (typeof m.name === "string") text += ` “${m.name}”`;
  if (typeof m.to === "string") text += ` → ${m.to}`;
  else if (typeof m.role === "string") text += ` (${m.role})`;
  if (typeof m.domain === "string") text += ` ${m.domain}`;
  if (typeof m.key_hint === "string") text += ` (${m.livemode ? "live" : "test"} key ${m.key_hint})`;
  if (e.target_type === "site") {
    const name = siteName(e.target_id);
    if (name) text += ` · ${name}`;
  }
  if (typeof m.scope === "string") text += ` (${m.scope === "site_data" ? "analytics data" : m.scope})`;
  return text;
}

export default function AuditLogPage() {
  const { orgId } = useParams<{ orgId: string }>();
  const org = useOrgs().data?.find((o) => o.id === orgId);
  const canView = org?.role === "owner" || org?.role === "admin";
  const sites = useSites(orgId);
  const [cursors, setCursors] = useState<number[]>([]);
  const before = cursors.at(-1) ?? null;
  const log = useAuditLog(orgId, before, canView);
  const siteName = (id: string) => sites.data?.find((s) => s.id === id)?.name;

  return (
    <>
      <PageHeader
        title="Audit log"
        description="Security-relevant changes to your websites and team. Entries never contain IP addresses or request contents."
      />
      {org && !canView && <Alert kind="info">Only admins can see the audit log.</Alert>}
      {canView && log.isPending && <Spinner />}
      {log.error && <Alert>{log.error.message}</Alert>}
      {log.data && (
        <Card className="p-4 sm:p-5">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border/60 text-left text-xs tracking-[0.04em] text-muted uppercase">
                  <th className="px-2.5 py-2 font-medium whitespace-nowrap">When</th>
                  <th className="px-2.5 py-2 font-medium whitespace-nowrap">Who</th>
                  <th className="px-2.5 py-2 font-medium whitespace-nowrap">What</th>
                </tr>
              </thead>
              <tbody>
                {log.data.length === 0 && (
                  <tr>
                    <td colSpan={3} className="px-2.5 py-6 text-center text-muted">
                      No entries.
                    </td>
                  </tr>
                )}
                {log.data.map((e) => (
                  <tr key={e.id} className="border-b border-border/60 last:border-0">
                    <td className="h-12 px-2.5 whitespace-nowrap text-muted tabular-nums">{fmtDateTime(e.created_at)}</td>
                    <td className="h-12 px-2.5 font-semibold whitespace-nowrap">{e.actor_email ?? <span className="font-normal text-muted">System</span>}</td>
                    <td className="px-2.5 py-3">{describe(e, siteName)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {log.data && (cursors.length > 0 || log.data.length === 50) && (
        <div className="mt-4 flex gap-2">
          {cursors.length > 0 && (
            <Button variant="secondary" onClick={() => setCursors(cursors.slice(0, -1))}>
              ← Newer
            </Button>
          )}
          {log.data.length === 50 && (
            <Button variant="secondary" onClick={() => setCursors([...cursors, log.data.at(-1)!.id])}>
              Older →
            </Button>
          )}
        </div>
      )}
    </>
  );
}
