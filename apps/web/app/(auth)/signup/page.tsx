"use client";

import Link from "next/link";
import { useState } from "react";
import { GoogleButton, PRIVACY_URL, TERMS_URL } from "@/components/auth/google-button";
import { Alert, Button, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useSubmit } from "@/lib/forms";

// The latest date of birth for someone who is 18 today (YYYY-MM-DD, local).
function latestBirthDate() {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 18);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function SignupPage() {
  const { pending, error, fields, run } = useSubmit();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [terms, setTerms] = useState(false);
  const [birthDate, setBirthDate] = useState("");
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
          await api("POST", "/api/v1/auth/signup", { email, name, company, birth_date: birthDate, accepted_terms: terms });
          setSent(true);
        });
      }}
    >
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Create your account</h1>
        <p className="mt-1 text-sm text-muted">Revenue analytics that respects your visitors.</p>
      </div>
      <GoogleButton label="Sign up with Google" />
      {error && <Alert>{error}</Alert>}
      <Field label="Full name" htmlFor="name" error={fields.name}>
        <Input id="name" autoComplete="name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Company" hint="Optional" htmlFor="company" error={fields.company}>
        <Input
          id="company"
          autoComplete="organization"
          maxLength={80}
          value={company}
          onChange={(e) => setCompany(e.target.value)}
        />
      </Field>
      <Field label="Date of birth" hint="You must be at least 18." htmlFor="birth-date" error={fields.birth_date}>
        <Input
          id="birth-date"
          type="date"
          required
          autoComplete="bday"
          max={latestBirthDate()}
          min="1900-01-01"
          value={birthDate}
          onChange={(e) => setBirthDate(e.target.value)}
        />
      </Field>
      <Field label="Work email" htmlFor="email" error={fields.email}>
        <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <div>
        <label className="flex items-start gap-2.5 text-sm">
          <input
            type="checkbox"
            required
            checked={terms}
            onChange={(e) => setTerms(e.target.checked)}
            className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]"
          />
          <span className="text-muted">
            I agree to the{" "}
            <a href={TERMS_URL} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
              Terms of Service
            </a>{" "}
            and{" "}
            <a href={PRIVACY_URL} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
              Privacy Policy
            </a>
            .
          </span>
        </label>
        {fields.accepted_terms && <p className="mt-1 text-xs text-danger">{fields.accepted_terms}</p>}
      </div>
      <Button type="submit" loading={pending} disabled={!terms}>
        Create account
      </Button>
      <p className="-mt-1 text-center text-xs text-muted">
        Signing up with Google also means you agree to the Terms and Privacy Policy.
      </p>
      <p className="text-sm text-muted">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
