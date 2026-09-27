"use client";

import Link from "next/link";
import { useState } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useSubmit } from "@/lib/forms";

export default function SignupPage() {
  const { pending, error, fields, run } = useSubmit();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [sent, setSent] = useState(false);

  if (sent) {
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Check your email</h1>
        <p className="text-sm text-muted">
          We sent a link to <span className="font-medium text-text">{email}</span>. Open it to choose a password and finish
          creating your account. The link expires in 24 hours.
        </p>
        <Button variant="secondary" onClick={() => setSent(false)}>
          Use a different email
        </Button>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await api("POST", "/api/v1/auth/signup", { email, name });
          setSent(true);
        });
      }}
    >
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Create your account</h1>
        <p className="mt-1 text-sm text-muted">Revenue analytics that respects your visitors.</p>
      </div>
      {error && <Alert>{error}</Alert>}
      <Field label="Name" htmlFor="name" error={fields.name}>
        <Input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Work email" htmlFor="email" error={fields.email}>
        <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Button type="submit" loading={pending}>
        Continue
      </Button>
      <p className="text-sm text-muted">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
