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
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3 rounded-[14px] border border-border bg-surface p-3.5">
        <span
          aria-hidden
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-text text-[13px] font-semibold uppercase text-bg"
        >
          {p.org_name.slice(0, 2)}
        </span>
        <p className="min-w-0 text-sm">
          You were invited to <span className="font-semibold">{p.org_name}</span> as{" "}
          <span className="font-semibold">{p.role}</span>
        </p>
      </div>
      <div>
        <h1 className="text-[28px] font-bold leading-tight tracking-[-0.02em]">Join {p.org_name}</h1>
        <p className="mt-1.5 text-[15px] leading-normal text-muted">
          You were invited as <span className="font-medium text-text">{p.role}</span> ({p.email}).
        </p>
      </div>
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
        <Button className="h-12! rounded-xl! text-[15px]!" loading={pending} onClick={() => accept({})}>
          Accept invitation
        </Button>
      </div>
    );
  }

  if (p.account_exists) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <p className="text-[15px] text-muted">Sign in to accept this invitation.</p>
        <Link href={`/login?next=${encodeURIComponent(`/invite?token=${token}`)}`}>
          <Button className="h-12! w-full rounded-xl! text-[15px]!">Sign in</Button>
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
      <Button type="submit" className="h-12! rounded-xl! text-[15px]!" loading={pending}>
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
