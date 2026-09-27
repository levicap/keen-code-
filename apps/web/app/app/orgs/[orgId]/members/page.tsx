"use client";

import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Field, Input, PageHeader, Select, Spinner } from "@/components/ui";
import { api, type Role } from "@/lib/api";
import { useSubmit } from "@/lib/forms";
import { keys, useInvitations, useMembers, useOrgs } from "@/lib/queries";
import { useSession } from "@/lib/session";

export default function MembersPage() {
  const { orgId } = useParams<{ orgId: string }>();
  const qc = useQueryClient();
  const router = useRouter();
  const me = useSession().data;
  const org = useOrgs().data?.find((o) => o.id === orgId);
  const canManage = org?.role === "owner" || org?.role === "admin";
  const isOwner = org?.role === "owner";
  const members = useMembers(orgId);
  const invitations = useInvitations(orgId, canManage);
  const action = useSubmit();
  const invite = useSubmit();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("viewer");

  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: keys.members(orgId) }),
      qc.invalidateQueries({ queryKey: keys.invitations(orgId) }),
    ]);

  return (
    <>
      <PageHeader title="Team" description="People who can see your websites' analytics." />
      {action.error && (
        <div className="mb-4">
          <Alert>{action.error}</Alert>
        </div>
      )}
      <Card className="divide-y divide-border">
        {members.isPending && (
          <div className="p-4">
            <Spinner />
          </div>
        )}
        {members.data?.map((m) => (
          <div key={m.user_id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">
                {m.name || m.email} {m.user_id === me?.id && <span className="text-muted">(you)</span>}
              </p>
              <p className="truncate text-sm text-muted">{m.email}</p>
            </div>
            <div className="flex items-center gap-2">
              {isOwner ? (
                <Select
                  aria-label={`Role for ${m.email}`}
                  className="h-8 w-28"
                  value={m.role}
                  onChange={(e) =>
                    action.run(async () => {
                      await api("PATCH", `/api/v1/orgs/${orgId}/members/${m.user_id}`, { role: e.target.value });
                      await refresh();
                    })
                  }
                >
                  <option value="owner">Owner</option>
                  <option value="admin">Admin</option>
                  <option value="viewer">Viewer</option>
                </Select>
              ) : (
                <span className="text-sm text-muted capitalize">{m.role}</span>
              )}
              {(canManage || m.user_id === me?.id) && (
                <Button
                  variant="ghost"
                  className="h-8"
                  onClick={() =>
                    action.run(async () => {
                      await api("DELETE", `/api/v1/orgs/${orgId}/members/${m.user_id}`);
                      if (m.user_id === me?.id) {
                        await qc.invalidateQueries({ queryKey: keys.orgs });
                        router.replace("/app");
                        return;
                      }
                      await refresh();
                    })
                  }
                >
                  {m.user_id === me?.id ? "Leave" : "Remove"}
                </Button>
              )}
            </div>
          </div>
        ))}
      </Card>

      {canManage && (
        <>
          <h2 className="mt-10 mb-3 font-medium">Invite someone</h2>
          <Card className="p-4">
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                invite.run(async () => {
                  await api("POST", `/api/v1/orgs/${orgId}/invitations`, { email, role });
                  setEmail("");
                  await refresh();
                });
              }}
            >
              <div className="min-w-60 flex-1">
                <Field label="Email" htmlFor="invite-email" error={invite.fields.email ?? invite.error ?? undefined}>
                  <Input id="invite-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
                </Field>
              </div>
              <div className="w-32">
                <Field label="Role" htmlFor="invite-role" error={invite.fields.role}>
                  <Select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                    <option value="viewer">Viewer</option>
                    <option value="admin">Admin</option>
                  </Select>
                </Field>
              </div>
              <Button type="submit" loading={invite.pending}>
                Send invite
              </Button>
            </form>
          </Card>
          {invitations.data && invitations.data.length > 0 && (
            <>
              <h2 className="mt-8 mb-3 font-medium">Pending invitations</h2>
              <Card className="divide-y divide-border">
                {invitations.data.map((i) => (
                  <div key={i.id} className="flex items-center justify-between gap-3 p-4 text-sm">
                    <span className="truncate">
                      {i.email} <span className="text-muted">· {i.role}</span>
                    </span>
                    <Button
                      variant="ghost"
                      className="h-8"
                      onClick={() =>
                        action.run(async () => {
                          await api("DELETE", `/api/v1/orgs/${orgId}/invitations/${i.id}`);
                          await refresh();
                        })
                      }
                    >
                      Revoke
                    </Button>
                  </div>
                ))}
              </Card>
            </>
          )}
        </>
      )}
    </>
  );
}
