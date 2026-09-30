"use client";

import { BillingBanner, PlanRequiredPrompt } from "@/components/billing-banner";
import Link from "next/link";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { TopBar, useDismiss } from "@/components/top-bar";
import { Alert, Spinner, cx } from "@/components/ui";
import { useAllSites, useSite } from "@/lib/queries";
import { useSession } from "@/lib/session";

// Stroke icons (24×24) for the dock.
const ICONS: Record<string, ReactNode> = {
  overview: <path d="M4 20V10m6 10V4m6 16v-7m4 7H3" />,
  realtime: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18" />
    </>
  ),
  traffic: <path d="M3 11l18-8-8 18-2-8-8-2z" />,
  pages: <path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5zM14 3v5h5M9 13h6M9 17h6" />,
  revenue: <path d="M12 2v20M17 6H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6" />,
  funnels: <path d="M3 4h18l-7 8v6l-4 2v-8L3 4z" />,
  geo: <path d="M4 17c3-6 7-8 16-9M4 17a2 2 0 100 .1M20 8a2 2 0 100 .1M9 20c2-3 5-5 11-5" />,
  performance: <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />,
  insights: <path d="M9 18h6M10 22h4M12 2a7 7 0 00-4 12.7V17h8v-2.3A7 7 0 0012 2z" />,
  privacy: <path d="M12 2l8 3v6c0 5-3.4 9.3-8 11-4.6-1.7-8-6-8-11V5l8-3z" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
    </>
  ),
};

const SECTIONS = [
  { href: "", label: "Overview", icon: "overview" },
  { href: "/realtime", label: "Realtime", icon: "realtime" },
  { href: "/traffic", label: "Traffic", icon: "traffic" },
  { href: "/pages", label: "Pages", icon: "pages" },
  { href: "/revenue", label: "Revenue", icon: "revenue" },
  { href: "/funnels", label: "Funnels", icon: "funnels" },
  { href: "/geo", label: "Geography", icon: "geo" },
  { href: "/performance", label: "Performance", icon: "performance" },
  { href: "/insights", label: "Insights", icon: "insights" },
  { href: "/privacy", label: "Privacy", icon: "privacy" },
  { href: "/settings", label: "Settings", icon: "settings" },
];

// Sections that use the stats period and filters keep them when switching.
const NO_CARRY = new Set(["/settings", "/realtime", "/insights", "/ask", "/privacy"]);

function Icon({ name, className }: { name: string; className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx("size-5", className)}
    >
      {ICONS[name]}
    </svg>
  );
}

function Dock({ siteId }: { siteId: string }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const base = `/app/sites/${siteId}`;
  const carry = params.toString();
  const link = (href: string) => base + href + (carry && !NO_CARRY.has(href) ? `?${carry}` : "");

  return (
    <nav
      aria-label="Site sections"
      className="fixed bottom-5 left-1/2 z-50 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-full border border-border/70 bg-surface/75 px-2.5 py-1.5 shadow-[0_10px_30px_-5px_rgba(0,0,0,0.12)] backdrop-blur-xl backdrop-saturate-150"
    >
      <Link
        href={base + "/ask"}
        aria-label="Ask AI"
        title="Ask AI"
        aria-current={pathname === base + "/ask" ? "page" : undefined}
        className="mr-1 flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-violet-600 via-indigo-500 to-sky-400 text-white shadow-[0_0_16px_2px_rgba(124,77,255,0.4)] transition-transform hover:scale-105 active:scale-95"
      >
        <svg aria-hidden viewBox="0 0 24 24" fill="currentColor" className="size-[17px]">
          <path d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9L12 2zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z" />
        </svg>
      </Link>
      <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border" />
      {SECTIONS.map((s) => {
        const active = pathname === base + s.href;
        return (
          <Link
            key={s.label}
            href={link(s.href)}
            aria-label={s.label}
            title={s.label}
            aria-current={active ? "page" : undefined}
            className={cx(
              "group relative shrink-0 rounded-full p-2 transition-colors hover:bg-text/5",
              active ? "text-text" : "text-muted hover:text-text",
            )}
          >
            <Icon name={s.icon} />
            {active && <span aria-hidden className="absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-text" />}
          </Link>
        );
      })}
    </nav>
  );
}

function SiteSwitcher({ siteId, name }: { siteId: string; name: string }) {
  const { sites } = useAllSites();
  const menu = useDismiss();
  return (
    <>
      <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border" />
      <details ref={menu} className="relative min-w-0">
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-2.5 py-1 text-[13.5px] font-semibold hover:bg-surface-2">
          <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-gradient-to-tr from-violet-500 to-indigo-600 text-[10px] font-bold text-white uppercase">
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
    <div className="flex flex-1 flex-col pb-28">
      <TopBar email={email} wide>
        {site.data && <SiteSwitcher siteId={siteId} name={site.data.name} />}
      </TopBar>
      <BillingBanner orgId={site.data?.organization_id} />
      <PlanRequiredPrompt orgId={site.data?.organization_id} />
      <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 pt-6 sm:px-6 lg:px-8">
        {site.isPending ? <Spinner /> : site.error ? <Alert>{site.error.message}</Alert> : children}
      </main>
      <Suspense>
        <Dock siteId={siteId} />
      </Suspense>
    </div>
  );
}
