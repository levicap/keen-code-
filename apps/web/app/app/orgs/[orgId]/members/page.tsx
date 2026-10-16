"use client";

import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Field, Input, PageHeader, Select, Spinner, cx } from "@/components/ui";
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
      <div className="flex flex-col gap-5">
        {action.error && <Alert>{action.error}</Alert>}

        {canManage && (
          <Card className="flex flex-col gap-4 p-6">
            <h2 className="text-base font-semibold">Invite someone</h2>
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
              <div className="min-w-0 flex-[2_1_260px]">
                <Field label="Email" htmlFor="invite-email" error={invite.fields.email ?? invite.error ?? undefined}>
                  <Input id="invite-email" type="email" required placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                </Field>
              </div>
              <div className="min-w-0 flex-[1_1_180px]">
                <Field label="Role" htmlFor="invite-role" error={invite.fields.role}>
                  <Select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                    <option value="viewer">Viewer · can see stats</option>
                    <option value="admin">Admin · can change settings</option>
                  </Select>
                </Field>
              </div>
              <Button type="submit" loading={invite.pending} className="h-11!">
                Send invite
              </Button>
            </form>
          </Card>
        )}

        <Card className="flex flex-col gap-4 p-6">
          <h2 className="text-base font-semibold">Members</h2>
          {members.isPending && <Spinner />}
          {members.data && (
            <div className="-mx-2 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border/60 text-left text-xs tracking-[0.04em] text-muted uppercase">
                    <th className="px-2 py-2 font-medium">Member</th>
                    <th className="px-2 py-2 font-medium">Role</th>
                    <th className="px-2 py-2 font-medium max-sm:hidden">Joined</th>
                    <th className="px-2 py-2">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {members.data.map((m) => (
                    <tr key={m.user_id} className="h-14 border-b border-border/60 last:border-0">
                      <td className="px-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-text text-xs font-semibold text-bg uppercase">
                            {(m.name || m.email).charAt(0)}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-semibold">
                              {m.name || m.email} {m.user_id === me?.id && <span className="font-normal text-muted">(you)</span>}
                            </p>
                            {m.name && <p className="truncate text-xs text-muted">{m.email}</p>}
                          </div>
                        </div>
                      </td>
                      <td className="px-2">
                        {isOwner ? (
                          <Select
                            aria-label={`Role for ${m.email}`}
                            className="h-9! w-28 rounded-[10px]! text-[13px]!"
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
                          <span
                            className={cx(
                              "rounded-full px-2.5 py-1 text-xs font-semibold capitalize",
                              m.role === "owner" ? "bg-accent-soft text-accent" : "bg-surface-2 text-muted",
                            )}
                          >
                            {m.role}
                          </span>
                        )}
                      </td>
                      <td className="px-2 whitespace-nowrap text-muted tabular-nums max-sm:hidden">{fmtDay(m.joined_at)}</td>
                      <td className="px-2 text-right">
                        {(canManage || m.user_id === me?.id) && (
                          <Button
                            variant="secondary"
                            className="h-8! px-3! text-[13px]!"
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
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {canManage && invitations.data && invitations.data.length > 0 && (
            <>
              <h2 className="mt-2 text-base font-semibold">Pending invitations</h2>
              <ul className="flex flex-col gap-2">
                {invitations.data.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-surface-2/60 p-3 text-sm">
                    <span className="min-w-0 flex-[1_1_200px] truncate">
                      {i.email} <span className="text-muted capitalize">· {i.role}</span>
                    </span>
                    <Button
                      variant="secondary"
                      className="h-8! px-3! text-[13px]! text-danger!"
                      onClick={() =>
                        action.run(async () => {
                          await api("DELETE", `/api/v1/orgs/${orgId}/invitations/${i.id}`);
                          await refresh();
                        })
                      }
                    >
                      Revoke
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>
    </>
  );
}

function fmtDay(iso: string) {
  try {
    return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(iso));
  } catch {
    return "";
  }
}
