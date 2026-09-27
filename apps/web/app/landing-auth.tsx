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

// Header actions: "Log in / Get started" for visitors, "Go to dashboard"
// once signed in.
export function LandingHeaderActions() {
  const signedIn = !!useSession().data;
  if (signedIn) {
    return (
      <Link
        href="/app"
        className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent shadow-md shadow-accent/20 transition-all hover:bg-accent-strong hover:shadow-lg"
      >
        Go to dashboard
        <Arrow />
      </Link>
    );
  }
  return (
    <>
      <Link
        href="/login"
        className="hidden px-3 py-2 text-sm font-semibold text-muted transition-colors hover:text-accent sm:inline-block"
      >
        Log in
      </Link>
      <Link
        href="/signup"
        className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent shadow-md shadow-accent/20 transition-all hover:bg-accent-strong hover:shadow-lg"
      >
        Get started free
        <Arrow />
      </Link>
    </>
  );
}

// PrimaryCTA: the big call to action, pointing signed-in users to their dashboard.
export function PrimaryCTA({ className }: { className: string }) {
  const signedIn = !!useSession().data;
  return (
    <Link href={signedIn ? "/app" : "/signup"} className={className}>
      {signedIn ? "Go to dashboard" : "Get started free"}
      <Arrow />
    </Link>
  );
}
