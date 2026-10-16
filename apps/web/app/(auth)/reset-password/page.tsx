"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { api, type SessionResponse } from "@/lib/api";
import { useSubmit } from "@/lib/forms";
import { useSetSession } from "@/lib/session";

function ResetForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const setSession = useSetSession();
  const { pending, error, fields, run } = useSubmit();
  const [password, setPassword] = useState("");

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          setSession(await api<SessionResponse>("POST", "/api/v1/auth/password/reset", { token, password }));
          router.replace("/app");
        });
      }}
    >
      <div>
        <h1 className="text-[28px] font-bold leading-tight tracking-[-0.02em]">Choose a new password</h1>
        <p className="mt-1.5 text-[15px] leading-normal text-muted">You’ll be signed out on all other devices.</p>
      </div>
      {!token && <Alert>This link is missing its token. Open the link from your email again.</Alert>}
      {error && <Alert>{error}</Alert>}
      <Field label="New password" htmlFor="password" error={fields.password} hint="At least 10 characters.">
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
      <Button type="submit" className="h-12! rounded-xl! text-[15px]!" loading={pending} disabled={!token}>
        Set password
      </Button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetForm />
    </Suspense>
  );
}
