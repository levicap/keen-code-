"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Field, Input, Spinner } from "@/components/ui";
import { api, type Role, type SessionResponse } from "@/lib/api";
import { useSubmit } from "@/lib/forms";
import { useSession, useSetSession } from "@/lib/session";

type Preview = { org_name: string; email: string; role: Role; account_exists: boolean };

function AcceptInvite() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const session = useSession();
  const setSession = useSetSession();
  const { pending, error, fields, run } = useSubmit();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");

  const preview = useQuery({
    queryKey: ["invite-preview", token],
    queryFn: () => api<Preview>("POST", "/api/v1/invitations/preview", { token }),
    enabled: token !== "",
    retry: false,
  });

  if (!token) return <Alert>This invitation link is missing its token.</Alert>;
  if (preview.isPending || session.isPending) return <Spinner />;
  if (preview.error) return <Alert>{preview.error.message}</Alert>;

  const p = preview.data;
  const me = session.data;
  const accept = (body: object) =>
    run(async () => {
      const res = await api<{ organization_id: string; session?: SessionResponse }>(
        "POST",
        "/api/v1/invitations/accept",
        { token, ...body },
      );
      if (res.session) setSession(res.session);
      router.replace(`/app/orgs/${res.organization_id}`);
    });

  const header = (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">Join {p.org_name}</h1>
      <p className="mt-1 text-sm text-muted">
        You were invited as <span className="font-medium text-text">{p.role}</span> ({p.email}).
      </p>
    </div>
  );

  if (me) {
    if (me.email !== p.email) {
      return (
        <div className="flex flex-col gap-4">
          {header}
          <Alert>
            You’re signed in as {me.email}. Sign out and sign in as {p.email} to accept this invitation.
          </Alert>
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-4">
        {header}
        {error && <Alert>{error}</Alert>}
        <Button loading={pending} onClick={() => accept({})}>
          Accept invitation
        </Button>
      </div>
    );
  }

  if (p.account_exists) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <p className="text-sm text-muted">Sign in to accept this invitation.</p>
        <Link href={`/login?next=${encodeURIComponent(`/invite?token=${token}`)}`}>
          <Button className="w-full">Sign in</Button>
        </Link>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        accept({ name, password });
      }}
    >
      {header}
      {error && <Alert>{error}</Alert>}
      <Field label="Name" htmlFor="name" error={fields.name}>
        <Input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Password" htmlFor="password" error={fields.password} hint="At least 10 characters.">
        <Input
          id="password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </Field>
      <Button type="submit" loading={pending}>
        Create account and join
      </Button>
    </form>
  );
}

export default function InvitePage() {
  return (
    <Suspense>
      <AcceptInvite />
    </Suspense>
  );
}
