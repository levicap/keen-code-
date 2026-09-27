import { Suspense, type ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { Logo } from "@/components/ui";
import { SignedInRedirect } from "./signed-in-redirect";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="relative flex flex-1 flex-col items-center justify-center px-4 py-12">
      <ThemeToggle className="absolute top-4 right-4" />
      <Suspense>
        <SignedInRedirect />
      </Suspense>
      <Logo className="mb-8 text-xl" />
      <div className="w-full max-w-sm rounded-3xl border border-border/80 bg-surface p-7 shadow-[0_8px_30px_-12px_rgba(16,24,40,0.12)]">{children}</div>
      <p className="mt-6 max-w-sm text-center text-xs text-muted">
        Measure websites, not people. No cookies for tracking, no fingerprinting, no cross-site profiles.
      </p>
    </main>
  );
}
