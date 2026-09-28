"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { GoogleButton } from "@/components/auth/google-button";
import { Alert, Button, Field, Input } from "@/components/ui";
import { api, type SessionResponse } from "@/lib/api";
import { useSubmit } from "@/lib/forms";
import { safeNext, useSetSession } from "@/lib/session";

// Reasons the API sends back after a failed Google sign-in.
const GOOGLE_ERRORS: Record<string, string> = {
  google_cancelled: "Google sign-in was cancelled.",
  google_unverified: "Your Google account's email isn't verified, so it can't be used to sign in.",
  google_unavailable: "Sign in with Google isn't available right now.",
  google_failed: "Google sign-in didn't work. Please try again.",
};

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const setSession = useSetSession();
  const { pending, error, fields, run } = useSubmit();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const oauthError = GOOGLE_ERRORS[params.get("error") ?? ""];

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          setSession(await api<SessionResponse>("POST", "/api/v1/auth/login", { email, password }));
          router.replace(safeNext(params.get("next")));
        });
      }}
    >
      <h1 className="text-2xl font-bold tracking-tight">Sign in</h1>
      <GoogleButton />
      {oauthError && <Alert>{oauthError}</Alert>}
      {error && <Alert>{error}</Alert>}
      <Field label="Email" htmlFor="email" error={fields.email}>
        <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Password" htmlFor="password" error={fields.password}>
        <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Button type="submit" loading={pending}>
        Sign in
      </Button>
      <div className="flex justify-between text-sm">
        <Link href="/forgot-password" className="text-muted hover:text-text">
          Forgot password?
        </Link>
        <Link href="/signup" className="font-medium text-accent hover:underline">
          Create account
        </Link>
      </div>
    </form>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
