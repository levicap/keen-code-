"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ConnectedApps } from "@/components/settings/connected-apps";
import { Alert, Button, Card, Field, Input, PageHeader } from "@/components/ui";
import { api } from "@/lib/api";
import { useSubmit } from "@/lib/forms";
import { useOrgs } from "@/lib/queries";
import { useSession, useSetSession } from "@/lib/session";

export default function AccountPage() {
  const me = useSession().data;
  const orgs = useOrgs().data ?? [];
  const router = useRouter();
  const qc = useQueryClient();
  const setSession = useSetSession();
  const submit = useSubmit();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const owned = orgs.filter((o) => o.role === "owner");

  return (
    <>
      <PageHeader
        title="Profile"
        description={`Signed in as ${me?.email ?? ""}. Manage your login and account.`}
        actions={
          <Button
            variant="secondary"
            onClick={async () => {
              await api("POST", "/api/v1/auth/logout").catch(() => {});
              qc.clear();
              setSession(null);
              router.replace("/login");
            }}
          >
            Sign out
          </Button>
        }
      />
      <ConnectedApps />
      <Card className="p-6">
        <h2 className="font-medium">Delete account</h2>
        <div className="mt-1 max-w-2xl text-sm text-muted">
          <p>
            Deletes your login, sessions and your AI analyst conversations. Your websites and all their data are deleted with it,
            unless your team has other members: then make someone else an owner first.
          </p>
          {owned.length > 0 && <p className="mt-2">You own: {owned.map((o) => o.name).join(", ")}.</p>}
        </div>
        {!open ? (
          <Button variant="secondary" className="mt-4 text-danger!" onClick={() => setOpen(true)}>
            Delete my account
          </Button>
        ) : (
          <form
            className="mt-4 flex max-w-sm flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              submit.run(async () => {
                await api("DELETE", "/api/v1/auth/me", { password });
                qc.clear();
                setSession(null);
                router.replace("/?account=deleted");
              });
            }}
          >
            {submit.error && <Alert>{submit.error}</Alert>}
            <Field label="Confirm with your password" htmlFor="confirm-password" error={submit.fields.password}>
              <Input
                id="confirm-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <div className="flex gap-2">
              <Button type="submit" variant="danger" loading={submit.pending} disabled={!password}>
                Delete my account
              </Button>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </Card>
    </>
  );
}
