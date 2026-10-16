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
      <div className="flex flex-col gap-4">
        <span aria-hidden className="flex size-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
          <svg viewBox="0 0 24 24" className="size-[26px]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="M3 7l9 6 9-6" />
          </svg>
        </span>
        <h1 className="text-[28px] font-bold leading-tight tracking-[-0.02em]">Check your email</h1>
        <p className="text-[15px] leading-normal text-muted">
          If an account exists for <span className="font-medium text-text">{email}</span>, we sent a link to reset its
          password. The link expires in 1 hour.
        </p>
        <Link href="/login" className="text-sm font-semibold text-accent hover:underline">
          &larr; Back to sign in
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
      <div>
        <h1 className="text-[28px] font-bold leading-tight tracking-[-0.02em]">Reset your password</h1>
        <p className="mt-1.5 text-[15px] leading-normal text-muted">
          Enter your email and we&apos;ll send you a link to choose a new one.
        </p>
      </div>
      {error && <Alert>{error}</Alert>}
      <Field label="Email" htmlFor="email" error={fields.email}>
        <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Button type="submit" className="h-12! rounded-xl! text-[15px]!" loading={pending}>
        Send reset link
      </Button>
      <Link href="/login" className="self-center text-sm font-semibold text-accent hover:underline">
        &larr; Back to sign in
      </Link>
    </form>
  );
}
