import Link from "next/link";
import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { Logo, cx } from "@/components/ui";
import { LandingHeaderActions } from "../landing-auth";

// Shared chrome for the documentation pages: header with the guide switcher,
// a sticky table of contents, and section headings.

const GUIDES = [
  { href: "/docs", label: "Install" },
  { href: "/docs/guide", label: "Using Keen Analytics" },
];

export type TocItem = { id: string; label: string; sub?: boolean };

export function DocsShell({ current, toc, children }: { current: string; toc: TocItem[]; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-bg text-text">
      <header className="sticky top-0 z-50 border-b border-border/60 bg-surface/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-6">
            <Logo className="shrink-0 text-lg font-extrabold" />
            <nav aria-label="Guides" className="hidden items-center gap-1 md:flex">
              {GUIDES.map((g) => (
                <Link
                  key={g.href}
                  href={g.href}
                  aria-current={current === g.href ? "page" : undefined}
                  className={cx(
                    "rounded-lg px-3 py-1.5 text-sm font-semibold",
                    current === g.href ? "bg-accent/10 text-accent" : "text-muted hover:text-text",
                  )}
                >
                  {g.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-4">
            <div className="hidden lg:block">
              <ThemeToggle />
            </div>
            <LandingHeaderActions />
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[14rem_1fr] lg:px-8">
        <nav aria-label="On this page" className="hidden lg:block">
          <div className="sticky top-24">
            <ul className="flex flex-col gap-0.5 text-sm">
              {toc.map((t) => (
                <li key={t.id}>
                  <a
                    href={`#${t.id}`}
                    className={cx(
                      "block rounded-md py-1 text-muted hover:text-accent",
                      t.sub ? "pl-6" : "pl-3 font-medium",
                    )}
                  >
                    {t.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </nav>
        <article className="max-w-3xl min-w-0 text-[15px] leading-relaxed">
          {/* Guide switcher for phones and tablets. */}
          <div className="mb-6 flex gap-2 md:hidden">
            {GUIDES.map((g) => (
              <Link
                key={g.href}
                href={g.href}
                className={cx(
                  "rounded-full border px-3 py-1 text-xs font-semibold",
                  current === g.href ? "border-accent/40 bg-accent/10 text-accent" : "border-border text-muted",
                )}
              >
                {g.label}
              </Link>
            ))}
          </div>
          {children}
          <div className="mt-14 flex flex-col items-start justify-between gap-4 rounded-2xl border border-border bg-surface p-6 sm:flex-row sm:items-center">
            <div>
              <p className="font-semibold">Ready to measure your site?</p>
              <p className="text-sm text-muted">Create a site and get your site ID in under a minute.</p>
            </div>
            <Link
              href="/signup"
              className="rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent shadow-md shadow-accent/20 hover:bg-accent-strong"
            >
              Sign up
            </Link>
          </div>
        </article>
      </div>
    </div>
  );
}

export function Section({ id, title, sub, children }: { id: string; title: string; sub?: boolean; children: ReactNode }) {
  return (
    <section
      id={id}
      className="scroll-mt-24 pt-10 [&_code]:rounded [&_code]:bg-surface-2 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[0.9em] [&_pre_code]:bg-transparent [&_pre_code]:p-0"
    >
      {sub ? (
        <h3 className="mb-3 text-lg font-bold tracking-tight">{title}</h3>
      ) : (
        <h2 className="mb-3 border-t border-border pt-8 text-2xl font-bold tracking-tight">{title}</h2>
      )}
      {children}
    </section>
  );
}

export function Tip({ children }: { children: ReactNode }) {
  return (
    <p className="my-4 rounded-xl border border-accent/25 bg-accent/5 px-4 py-3 text-sm">
      <span className="font-semibold text-accent">Tip · </span>
      {children}
    </p>
  );
}
