"use client";

import Link from "next/link";
import { useState } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useSubmit } from "@/lib/forms";

export default function ForgotPasswordPage() {
  const { pending, error, fields, run } = useSubmit();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);

  if (sent) {
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Check your email</h1>
        <p className="text-sm text-muted">
          If an account exists for <span className="font-medium text-text">{email}</span>, we sent a link to reset its
          password. The link expires in 1 hour.
        </p>
        <Link href="/login" className="text-sm font-medium text-accent hover:underline">
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await api("POST", "/api/v1/auth/password/forgot", { email });
          setSent(true);
        });
      }}
    >
      <h1 className="text-2xl font-bold tracking-tight">Reset your password</h1>
      {error && <Alert>{error}</Alert>}
      <Field label="Email" htmlFor="email" error={fields.email}>
        <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Button type="submit" loading={pending}>
        Send reset link
      </Button>
      <Link href="/login" className="text-sm text-muted hover:text-text">
        Back to sign in
      </Link>
    </form>
  );
}
