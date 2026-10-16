"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Card, Logo, cx } from "@/components/ui";
import { LEGAL_EMAIL } from "@/lib/legal";
import { LandingHeaderActions } from "../landing-auth";

// Shared chrome for the documentation and legal pages: a header with a
// section search, a left navigation (guides, then this page's sections, the
// one in view highlighted), and section headings.

const GUIDES = [
  { href: "/docs", label: "Install" },
  { href: "/docs/guide", label: "Using Keen Analytics" },
];

const LEGAL = [
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms of Service" },
];

export type TocItem = { id: string; label: string; sub?: boolean };

// useActiveSection follows which section is in view, for the navigation.
function useActiveSection(ids: string[]) {
  const [active, setActive] = useState<string | null>(null);
  const key = ids.join(",");
  useEffect(() => {
    const els = key
      .split(",")
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => !!el);
    if (els.length === 0 || typeof IntersectionObserver === "undefined") return;
    const visible = new Map<string, boolean>();
    const obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) visible.set(e.target.id, e.isIntersecting);
        const first = els.find((el) => visible.get(el.id));
        if (first) setActive(first.id);
      },
      { rootMargin: "-88px 0px -65% 0px" },
    );
    els.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [key]);
  return active;
}

const navItem = "block rounded-lg px-2.5 py-1.5 text-sm transition-colors";
const navItemActive = "bg-accent-soft font-semibold text-accent shadow-[inset_3px_0_0_var(--accent)]";
const navItemIdle = "text-muted hover:bg-surface-2 hover:text-text";
const groupLabel = "mb-1.5 mt-4 px-2.5 text-xs font-bold tracking-[0.05em] text-muted uppercase first:mt-0";

// DocsSearch finds sections of this page (and the guides) by name.
function DocsSearch({ toc }: { toc: TocItem[] }) {
  const router = useRouter();
  const listId = useId();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return [];
    return [
      ...toc.filter((t) => t.label.toLowerCase().includes(term)).map((t) => ({ href: `#${t.id}`, label: t.label, hint: "On this page" })),
      ...GUIDES.filter((g) => g.label.toLowerCase().includes(term)).map((g) => ({ ...g, hint: "Guide" })),
    ].slice(0, 8);
  }, [q, toc]);
  const show = open && q.trim() !== "";
  const go = (href: string) => {
    setOpen(false);
    setQ("");
    router.push(href);
  };

  return (
    <div className="relative min-w-0 flex-[1_1_240px] sm:max-w-[420px]">
      <label className="flex h-10 items-center gap-2 rounded-[11px] border border-border bg-bg px-3 focus-within:border-accent focus-within:ring-2 focus-within:ring-(--ring)">
        <svg aria-hidden viewBox="0 0 24 24" className="size-[15px] shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <span className="sr-only">Search docs</span>
        <input
          type="search"
          value={q}
          placeholder="Search docs"
          aria-controls={listId}
          aria-expanded={show}
          aria-autocomplete="list"
          role="combobox"
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && results[0]) {
              e.preventDefault();
              go(results[0].href);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
          className="h-full min-w-0 flex-1 bg-transparent text-sm text-text outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
        />
      </label>
      {show && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Search results"
          className="absolute inset-x-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-[14px] border border-border bg-surface p-1.5 shadow-[0_12px_32px_-12px_rgba(0,0,0,0.25)]"
        >
          {results.length === 0 ? (
            <li className="px-3 py-2.5 text-sm text-muted">No matching sections</li>
          ) : (
            results.map((r) => (
              <li key={r.href} role="option" aria-selected={false}>
                <a
                  href={r.href}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.preventDefault();
                    go(r.href);
                  }}
                  className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm hover:bg-surface-2"
                >
                  <span className="truncate font-medium">{r.label}</span>
                  <span className="shrink-0 text-xs text-muted">{r.hint}</span>
                </a>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

export function DocsShell({ current, toc, children }: { current: string; toc: TocItem[]; children: ReactNode }) {
  const active = useActiveSection(toc.map((t) => t.id));
  const index = GUIDES.findIndex((g) => g.href === current);
  const prev = index > 0 ? GUIDES[index - 1] : null;
  const next = index >= 0 && index < GUIDES.length - 1 ? GUIDES[index + 1] : null;

  return (
    <div className="min-h-screen bg-bg text-text">
      <header className="sticky top-0 z-50 border-b border-border bg-surface">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <div className="flex shrink-0 items-center gap-2">
            <Logo className="text-lg font-bold tracking-[-0.02em]" compact />
            <span className="text-lg font-medium text-muted">Docs</span>
          </div>
          <DocsSearch toc={toc} />
          <div className="ml-auto flex items-center gap-4">
            <LandingHeaderActions />
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-[1280px] gap-8 px-4 py-8 sm:px-6 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-12">
        <nav aria-label="Docs" className="hidden lg:block">
          <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pb-6">
            <p className={groupLabel}>Guides</p>
            <ul className="flex flex-col gap-0.5">
              {GUIDES.map((g) => (
                <li key={g.href}>
                  <Link
                    href={g.href}
                    aria-current={current === g.href ? "page" : undefined}
                    className={cx(navItem, current === g.href ? navItemActive : navItemIdle)}
                  >
                    {g.label}
                  </Link>
                </li>
              ))}
            </ul>
            <p className={groupLabel}>On this page</p>
            <ul className="flex flex-col gap-0.5">
              {toc.map((t) => (
                <li key={t.id}>
                  <a
                    href={`#${t.id}`}
                    aria-current={active === t.id ? "location" : undefined}
                    className={cx(navItem, t.sub && "pl-6 text-[13px]", active === t.id ? navItemActive : navItemIdle)}
                  >
                    {t.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </nav>

        <article className="max-w-[760px] min-w-0 text-[15.5px] leading-[1.65]">
          {/* Guide switcher for phones and tablets. */}
          <nav aria-label="Guides" className="mb-6 inline-flex gap-0.5 rounded-[10px] bg-surface-2 p-[3px] lg:hidden">
            {GUIDES.map((g) => (
              <Link
                key={g.href}
                href={g.href}
                aria-current={current === g.href ? "page" : undefined}
                className={cx(
                  "flex h-9 items-center rounded-[8px] px-3 text-[13px] font-semibold",
                  current === g.href ? "bg-surface text-text shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-text",
                )}
              >
                {g.label}
              </Link>
            ))}
          </nav>
          {children}

          {(prev || next) && (
            <nav aria-label="Previous and next guide" className="mt-14 flex flex-wrap gap-3">
              {prev && (
                <Link
                  href={prev.href}
                  className="flex min-h-16 flex-[1_1_220px] flex-col justify-center rounded-[14px] border border-border bg-surface px-4 py-3.5 transition-colors hover:border-accent/40"
                >
                  <span className="text-xs text-muted">Previous</span>
                  <span className="text-[15px] font-semibold">&larr; {prev.label}</span>
                </Link>
              )}
              {next && (
                <Link
                  href={next.href}
                  className="flex min-h-16 flex-[1_1_220px] flex-col justify-center rounded-[14px] border border-border bg-surface px-4 py-3.5 text-right transition-colors hover:border-accent/40"
                >
                  <span className="text-xs text-muted">Next</span>
                  <span className="text-[15px] font-semibold">{next.label} &rarr;</span>
                </Link>
              )}
            </nav>
          )}

          <Card className="mt-6 flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center">
            <div>
              <p className="text-base font-semibold">Ready to measure your site?</p>
              <p className="text-sm text-muted">Create a site and get your site ID in under a minute.</p>
            </div>
            <Link
              href="/signup"
              className="inline-flex h-10 shrink-0 items-center rounded-[11px] bg-accent px-4 text-sm font-semibold text-on-accent transition-colors hover:bg-accent-strong"
            >
              Sign up
            </Link>
          </Card>
        </article>
      </div>
    </div>
  );
}

// LegalShell lays out the Privacy Policy and Terms: a document switch, the
// big title, a numbered contents list and a contact card.
export function LegalShell({
  current,
  title,
  updated,
  toc,
  children,
}: {
  current: string;
  title: string;
  updated: string;
  toc: TocItem[];
  children: ReactNode;
}) {
  const active = useActiveSection(toc.map((t) => t.id));
  const contents = (
    <ol className="flex flex-col gap-0.5">
      {toc.map((t, i) => (
        <li key={t.id}>
          <a
            href={`#${t.id}`}
            aria-current={active === t.id ? "location" : undefined}
            className={cx(navItem, "tabular-nums", active === t.id ? navItemActive : navItemIdle)}
          >
            {i + 1}. {t.label}
          </a>
        </li>
      ))}
    </ol>
  );
  const mail = LEGAL_EMAIL.includes("@");

  return (
    <div className="min-h-screen bg-bg text-text">
      <header className="mx-auto flex h-[72px] max-w-[1160px] items-center gap-5 px-4 sm:px-6">
        <Logo className="text-[19px] font-bold tracking-[-0.02em]" compact />
        <div className="ml-auto flex items-center gap-4">
          <LandingHeaderActions />
        </div>
      </header>

      <main className="mx-auto max-w-[1160px] px-4 pt-6 pb-20 sm:px-6">
        <div className="mb-7 flex flex-wrap items-end gap-4">
          <div className="min-w-0 flex-[1_1_320px]">
            <nav aria-label="Legal documents" className="mb-[18px] inline-flex gap-0.5 rounded-[10px] bg-surface-2 p-[3px]">
              {LEGAL.map((d) => (
                <Link
                  key={d.href}
                  href={d.href}
                  aria-current={current === d.href ? "page" : undefined}
                  className={cx(
                    "flex h-9 items-center rounded-[8px] px-3.5 text-[13.5px] font-semibold",
                    current === d.href ? "bg-surface text-text shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-text",
                  )}
                >
                  {d.label}
                </Link>
              ))}
            </nav>
            <h1 className="text-[36px] leading-[1.1] font-bold tracking-[-0.035em] sm:text-[44px]">{title}</h1>
            <p className="mt-2 text-[14.5px] text-muted">Last updated {updated}</p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 items-center rounded-[11px] border border-border bg-surface px-4 text-sm font-semibold transition-colors hover:bg-surface-2 print:hidden"
          >
            Print or save as PDF
          </button>
        </div>

        <div className="grid items-start gap-10 lg:grid-cols-[220px_minmax(0,720px)]">
          <nav aria-label="Contents" className="hidden lg:block print:hidden">
            <div className="sticky top-6 max-h-[calc(100vh-3rem)] overflow-y-auto">
              <p className="mb-1.5 px-2.5 text-xs font-bold tracking-[0.05em] text-muted uppercase">Contents</p>
              {contents}
            </div>
          </nav>

          <article className="min-w-0 text-[15.5px] leading-[1.7]">
            <details className="mb-2 rounded-[14px] border border-border bg-surface px-4 py-3 lg:hidden print:hidden">
              <summary className="cursor-pointer text-sm font-semibold">Contents</summary>
              <nav aria-label="Contents" className="mt-2">
                {contents}
              </nav>
            </details>
            {children}
            <Card className="mt-12 flex flex-wrap items-center gap-3.5 p-5 print:hidden">
              <p className="min-w-0 flex-[1_1_260px] text-[14.5px]">
                Questions about this document?
                {!mail && <span className="block text-muted">Write to {LEGAL_EMAIL}.</span>}
              </p>
              {mail && (
                <a
                  href={`mailto:${LEGAL_EMAIL}`}
                  className="inline-flex h-10 items-center rounded-[11px] bg-text px-4 text-sm font-semibold text-bg transition-opacity hover:opacity-90"
                >
                  Contact us
                </a>
              )}
            </Card>
          </article>
        </div>
      </main>
    </div>
  );
}

export function Section({
  id,
  title,
  sub,
  n,
  children,
}: {
  id: string;
  title: string;
  sub?: boolean;
  n?: number; // section number, for the legal pages
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="scroll-mt-24 pt-10 [&_code]:rounded-md [&_code]:bg-surface-2 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.86em] [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-[1em]"
    >
      {sub ? (
        <h3 className="mb-2.5 text-[17px] font-semibold tracking-[-0.01em]">{title}</h3>
      ) : (
        <h2 className="mb-3 text-[22px] font-bold tracking-[-0.015em]">
          {n !== undefined && <span className="mr-2 text-muted/60 tabular-nums">{n}</span>}
          {title}
        </h2>
      )}
      {children}
    </section>
  );
}

export function Tip({ children }: { children: ReactNode }) {
  return (
    <p className="my-4 rounded-[14px] bg-accent-soft px-4 py-3 text-sm">
      <span className="font-semibold text-accent">Tip · </span>
      {children}
    </p>
  );
}
