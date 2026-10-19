"use client";

import { BillingBanner, PlanRequiredPrompt } from "@/components/billing-banner";
import Link from "next/link";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { TopBar, useDismiss } from "@/components/top-bar";
import { Alert, Spinner, cx } from "@/components/ui";
import { useAllSites, useSite } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { visibleNavCount } from "@/lib/nav-fit";

// Labelled section links in the header (they replace the old icon-only dock):
// the everyday sections inline, the rest under "More".
const SECTIONS = [
  { href: "", label: "Overview" },
  { href: "/realtime", label: "Realtime" },
  { href: "/traffic", label: "Traffic" },
  { href: "/pages", label: "Pages" },
  { href: "/revenue", label: "Revenue" },
  { href: "/funnels", label: "Funnels" },
  { href: "/heatmaps", label: "Heatmaps" },
  { href: "/performance", label: "Performance" },
  { href: "/insights", label: "Insights" },
];
const MORE = [
  { href: "/bots", label: "Bots & AI crawlers", hint: "Crawler activity, separate from people" },
  { href: "/badges", label: "Badges", hint: "Milestones you've reached" },
  { href: "/privacy", label: "Privacy Center", hint: "What's collected and kept" },
];

// Sections that use the stats period and filters keep them when switching.
const NO_CARRY = new Set(["/settings", "/realtime", "/insights", "/ask", "/privacy", "/badges", "/bots"]);

function useSectionLink(siteId: string) {
  const params = useSearchParams();
  const base = `/app/sites/${siteId}`;
  const carry = params.toString();
  return (href: string) => base + href + (carry && !NO_CARRY.has(href) ? `?${carry}` : "");
}

function SiteNav({ siteId }: { siteId: string }) {
  const pathname = usePathname();
  const link = useSectionLink(siteId);
  const more = useDismiss();
  const nav = useRef<HTMLElement>(null);
  const measurements = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(0);
  const base = `/app/sites/${siteId}`;
  const overflow = [...SECTIONS.slice(visible).map((s) => ({ ...s, hint: "" })), ...MORE];
  const moreActive = overflow.some((m) => pathname === base + m.href);
  const item = "flex h-9 shrink-0 items-center gap-1 rounded-[9px] px-3 text-sm font-medium whitespace-nowrap transition-colors";
  useEffect(() => {
    const container = nav.current;
    const measure = measurements.current;
    if (!container || !measure) return;
    const observer = new ResizeObserver(() => {
      const widths = Array.from(measure.children, (el) => el.getBoundingClientRect().width);
      const moreWidth = widths.pop() ?? 0;
      const gap = Number.parseFloat(getComputedStyle(container).columnGap) || 0;
      setVisible(visibleNavCount(container.getBoundingClientRect().width, widths, moreWidth, gap));
    });
    observer.observe(container);
    observer.observe(measure);
    return () => observer.disconnect();
  }, []);
  return (
    <nav ref={nav} aria-label="Site sections" className="relative flex min-w-0 items-center gap-0.5">
      <div ref={measurements} aria-hidden inert className="pointer-events-none invisible absolute flex w-max gap-0.5">
        {SECTIONS.map((s) => <span key={s.href} className={item}>{s.label}</span>)}
        <span className={item}>More<span className="size-3.5" /></span>
      </div>
      {SECTIONS.slice(0, visible).map((s) => {
        const active = pathname === base + s.href;
        return (
          <Link
            key={s.label}
            href={link(s.href)}
            aria-current={active ? "page" : undefined}
            className={cx(item, active ? "bg-surface-2 text-text" : "text-muted hover:bg-surface-2 hover:text-text")}
          >
            {s.label}
          </Link>
        );
      })}
      <details ref={more} className="shrink-0">
        <summary className={cx(item, "cursor-pointer list-none", moreActive ? "bg-surface-2 text-text" : "text-muted hover:bg-surface-2 hover:text-text")}>
          More
          <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5">
            <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </summary>
        <div className="absolute right-0 z-50 mt-2 max-h-[70dvh] w-60 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-border bg-surface p-1.5 shadow-xl">
          {overflow.map((m) => (
            <Link key={m.href} href={link(m.href)} aria-current={pathname === base + m.href ? "page" : undefined} className={cx("flex flex-col rounded-[10px] px-3 py-2 text-sm font-medium hover:bg-surface-2", pathname === base + m.href && "bg-surface-2")}>
              {m.label}
              {m.hint && <span className="text-xs font-normal text-muted">{m.hint}</span>}
            </Link>
          ))}
        </div>
      </details>
    </nav>
  );
}

function SiteActions({ siteId }: { siteId: string }) {
  const pathname = usePathname();
  const base = `/app/sites/${siteId}`;
  return (
    <>
      <Link
        href={`${base}/settings`}
        aria-label="Site settings"
        aria-current={pathname === `${base}/settings` ? "page" : undefined}
        className={cx(
          "flex size-9 items-center justify-center rounded-[11px] border border-border hover:bg-surface-2",
          pathname === `${base}/settings` ? "bg-surface-2" : "bg-surface",
        )}
      >
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-[18px]">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
        </svg>
      </Link>
    </>
  );
}

function SiteSwitcher({ siteId, name }: { siteId: string; name: string }) {
  const { sites } = useAllSites();
  const menu = useDismiss();
  return (
    <>
      <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border" />
      <details ref={menu} className="relative min-w-0 max-w-[min(30vw,14rem)]">
        <summary className="flex h-9 cursor-pointer list-none items-center gap-2 rounded-[10px] px-2.5 text-sm font-semibold hover:bg-surface-2">
          <span className="flex size-[22px] shrink-0 items-center justify-center rounded-md bg-accent-soft text-[11px] font-bold text-accent uppercase">
            {name.charAt(0)}
          </span>
          <span className="truncate">{name}</span>
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="size-4 shrink-0 text-muted"
          >
            <path d="M8 9l4-4 4 4M16 15l-4 4-4-4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </summary>
        <div className="absolute left-0 z-50 mt-2 w-72 rounded-2xl border border-border bg-surface p-1.5 shadow-xl">
          {sites.map((s) => (
            <Link
              key={s.id}
              href={`/app/sites/${s.id}`}
              className={cx(
                "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px]",
                s.id === siteId ? "bg-surface-2 font-semibold" : "text-muted hover:bg-surface-2 hover:text-text",
              )}
            >
              <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-accent-soft text-[10px] font-bold text-accent uppercase">
                {s.name.charAt(0)}
              </span>
              <span className="truncate">{s.name}</span>
            </Link>
          ))}
          <div className="my-1 h-px bg-border" />
          <Link href="/app" className="block rounded-lg px-2.5 py-1.5 text-[13px] text-muted hover:bg-surface-2 hover:text-text">
            All projects
          </Link>
          <Link
            href="/app/sites/new"
            className="block rounded-lg px-2.5 py-1.5 text-[13px] text-muted hover:bg-surface-2 hover:text-text"
          >
            + New project
          </Link>
        </div>
      </details>
    </>
  );
}

export default function SiteLayout({ children }: { children: ReactNode }) {
  const { siteId } = useParams<{ siteId: string }>();
  const site = useSite(siteId);
  const email = useSession().data?.email ?? "";

  return (
    <div className="flex flex-1 flex-col pb-16">
      <TopBar
        email={email}
        wide
        nav={
          <Suspense>
            <SiteNav siteId={siteId} />
          </Suspense>
        }
        actions={<SiteActions siteId={siteId} />}
      >
        {site.data && <SiteSwitcher siteId={siteId} name={site.data.name} />}
      </TopBar>
      <BillingBanner orgId={site.data?.organization_id} />
      <PlanRequiredPrompt orgId={site.data?.organization_id} />
      <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 pt-6 sm:px-6 lg:px-8">
        {site.isPending ? <Spinner /> : site.error ? <Alert>{site.error.message}</Alert> : children}
      </main>
    </div>
  );
}
