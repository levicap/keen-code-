import { Suspense, type ReactNode } from "react";
import { Logo, Mascot } from "@/components/ui";
import { SignedInRedirect } from "./signed-in-redirect";

const PRIVACY_POINTS = ["No cookies for tracking", "No fingerprinting", "No cross-site profiles"];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex flex-1 flex-col lg:flex-row">
      <Suspense>
        <SignedInRedirect />
      </Suspense>

      {/* Form column */}
      <section className="flex min-w-0 flex-1 flex-col px-4 py-8 sm:px-6">
        <div className="mx-auto w-full max-w-[400px]">
          <Logo className="text-[19px] font-bold tracking-[-0.02em]" />
        </div>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[400px]">{children}</div>
        </div>
        <p className="mx-auto w-full max-w-[400px] text-center text-xs text-muted lg:hidden">
          Measure websites, not people. No cookies for tracking, no fingerprinting, no cross-site profiles.
        </p>
      </section>

      {/* Brand panel (always dark, both themes) */}
      <aside
        aria-label="About Keen Analytics"
        className="relative m-4 hidden min-w-0 flex-1 flex-col justify-center gap-7 overflow-hidden rounded-[28px] bg-[#17161f] p-12 text-[#f4f3ef] lg:flex"
      >
        <div aria-hidden className="relative aspect-[1.3] w-full max-w-[420px]">
          <span className="absolute right-0 top-0 aspect-square w-[64%] rounded-full bg-[#5048e5] opacity-45 blur-[50px]" />
          {/* eslint-disable-next-line @next/next/no-img-element -- static decorative illustration */}
          <img src="/mascot/earth.svg" alt="" className="absolute right-0 top-0 w-[60%]" />
          <Mascot className="absolute bottom-0 left-0 w-[72%] drop-shadow-[0_20px_30px_rgba(0,0,0,0.4)]" />
        </div>
        <p className="text-[13px] font-bold uppercase tracking-[0.08em] text-[#a7a2ff]">Measure websites, not people</p>
        <h2 className="max-w-[460px] text-4xl font-extrabold leading-[1.12] tracking-[-0.03em]">
          See which channels bring paying customers.
        </h2>
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-[13.5px] text-[#b9b7c6]">
          {PRIVACY_POINTS.map((p) => (
            <li key={p} className="flex items-center gap-2">
              <svg
                aria-hidden
                viewBox="0 0 24 24"
                className="size-4 text-[#a7a2ff]"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
              {p}
            </li>
          ))}
        </ul>
      </aside>
    </main>
  );
}
