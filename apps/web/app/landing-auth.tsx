"use client";

import Link from "next/link";
import { useSession } from "@/lib/session";

function Arrow() {
  return (
    <svg aria-hidden className="size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path d="M14 5l7 7m0 0l-7 7m7-7H3" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" />
    </svg>
  );
}

// Both variants are always rendered; CSS shows the right one from the first
// paint using the signed-in hint (lib/auth-hint), so the buttons don't flip
// from "Sign up" to "Go to dashboard" once the session check returns.
// useSession runs that check, which keeps the hint current.

const pill =
  "inline-flex h-10 items-center gap-2 rounded-[11px] bg-accent px-4 text-[14.5px] font-semibold text-on-accent transition-colors hover:bg-accent-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--ring)";

// Header actions: "Log in / Start free trial" for visitors, "Go to dashboard" once
// signed in.
export function LandingHeaderActions() {
  useSession();
  return (
    <>
      <span className="auth-in">
        <Link href="/app" className={pill}>
          Go to dashboard
          <Arrow />
        </Link>
      </span>
      <span className="auth-out">
        <Link
          href="/login"
          className="hidden rounded-lg px-3.5 py-2.5 text-[14.5px] font-semibold text-text transition-colors hover:bg-surface-2 sm:inline-block"
        >
          Log in
        </Link>
        <Link href="/signup" className={pill}>
          Start free trial
        </Link>
      </span>
    </>
  );
}

// PrimaryCTA: the big call to action, pointing signed-in users to their dashboard.
export function PrimaryCTA({ className, label = "Sign up" }: { className: string; label?: string }) {
  useSession();
  return (
    <>
      <span className="auth-in">
        <Link href="/app" className={className}>
          Go to dashboard
          <Arrow />
        </Link>
      </span>
      <span className="auth-out">
        <Link href="/signup" className={className}>
          {label}
          <Arrow />
        </Link>
      </span>
    </>
  );
}
