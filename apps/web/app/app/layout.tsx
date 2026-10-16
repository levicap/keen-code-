"use client";

import { BillingBanner, PlanRequiredPrompt } from "@/components/billing-banner";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { Spinner, cx } from "@/components/ui";
import { TopBar } from "@/components/top-bar";
import { useAllSites, useHomeOrg } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { SHOW_PRICING } from "@/lib/plans";

export default function AppLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const session = useSession();

  useEffect(() => {
    if (session.data === null) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [session.data, pathname, router]);

  if (session.isPending || session.data === null) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (session.error) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-sm text-danger">{session.error.message}</div>
    );
  }

  // Site pages bring their own shell (top bar with site switcher and dock).
  if (pathname.startsWith("/app/sites/") && pathname !== "/app/sites/new") return <>{children}</>;

  // Everything else shares the top bar. Account and workspace pages use the
  // settings layout: section nav on the left, content on the right.
  const wide = pathname === "/app" || pathname === "/app/admin";
  const settings = pathname === "/app/account" || pathname.startsWith("/app/orgs/");
  const addSite = pathname === "/app/sites/new";
  return (
    <div className="flex flex-1 flex-col">
      <TopBar email={session.data.email} />
      <AppBilling />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-8 lg:px-12">
        {wide ? (
          children
        ) : settings ? (
          <div className="mx-auto grid max-w-[1180px] grid-cols-1 items-start gap-7 md:grid-cols-[220px_minmax(0,1fr)] lg:grid-cols-[240px_minmax(0,1fr)]">
            <aside className="min-w-0 md:sticky md:top-24">
              <AccountNav email={session.data.email} />
            </aside>
            <section className="min-w-0">{children}</section>
          </div>
        ) : addSite ? (
          <div className="mx-auto max-w-[1040px]">
            <BackToProjects />
            {children}
          </div>
        ) : (
          <div className="mx-auto max-w-3xl">
            <BackToProjects />
            {children}
          </div>
        )}
      </main>
    </div>
  );
}

function BackToProjects() {
  return (
    <Link href="/app" className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-text">
      <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-4">
        <path d="M15 19l-7-7 7-7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      All projects
    </Link>
  );
}

const NAV_ICONS = {
  profile: "M20 21v-1a5 5 0 00-5-5H9a5 5 0 00-5 5v1M12 11a4 4 0 100-8 4 4 0 000 8z",
  team: "M16 19v-1a4 4 0 00-4-4H8a4 4 0 00-4 4v1M10 10a3 3 0 100-6 3 3 0 000 6zm10 9v-1a4 4 0 00-3-3.9M16 4.1a3 3 0 010 5.8",
  audit: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4",
  settings: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M14 4v4M8 10v4M16 16v4",
  billing: "M3 7a2 2 0 012-2h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7zm0 3h18M7 15h3",
};

type NavLink = { href: string; label: string; icon: keyof typeof NAV_ICONS };

// AccountNav: the account and workspace sections, grouped into "You" and the
// workspace. On phones it becomes one scrolling row.
function AccountNav({ email }: { email: string }) {
  const pathname = usePathname();
  const home = useHomeOrg().data;
  const { sites } = useAllSites();
  const you: NavLink[] = [{ href: "/app/account", label: "Profile", icon: "profile" }];
  const workspace: NavLink[] = [];
  if (home) {
    workspace.push({ href: `/app/orgs/${home.id}/members`, label: "Team", icon: "team" });
    if (home.role === "owner" || home.role === "admin") workspace.push({ href: `/app/orgs/${home.id}/audit`, label: "Audit log", icon: "audit" });
    if (SHOW_PRICING) workspace.push({ href: `/app/orgs/${home.id}/billing`, label: "Billing and plan", icon: "billing" });
    workspace.push({ href: `/app/orgs/${home.id}/settings`, label: "Workspace settings", icon: "settings" });
  }
  const item = (l: NavLink) => {
    const active = pathname === l.href;
    return (
      <Link
        key={l.href}
        href={l.href}
        aria-current={active ? "page" : undefined}
        className={cx(
          "flex h-10 shrink-0 items-center gap-2.5 rounded-[11px] px-3 text-sm font-semibold transition-colors md:h-11",
          active
            ? "bg-surface text-text shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-border"
            : "text-muted hover:bg-surface/70 hover:text-text",
        )}
      >
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-[18px] shrink-0">
          <path d={NAV_ICONS[l.icon]} />
        </svg>
        {l.label}
      </Link>
    );
  };
  const group = "hidden px-3 text-xs tracking-[0.05em] text-muted uppercase md:block";
  return (
    <>
      <nav aria-label="Account" className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-col md:gap-0.5 md:overflow-visible md:px-0 md:pb-0">
        <p className={cx(group, "mb-1.5")}>You</p>
        {you.map(item)}
        {workspace.length > 0 && (
          <>
            <p className={cx(group, "mt-4 mb-1.5 truncate")}>{home?.name ? `${home.name} workspace` : "Workspace"}</p>
            {workspace.map(item)}
          </>
        )}
      </nav>
      <div className="mt-6 hidden flex-col gap-3 rounded-[18px] border border-border bg-surface p-4 md:flex">
        <div className="flex items-center gap-2.5">
          <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-text text-xs font-semibold text-bg uppercase">
            {email.charAt(0)}
          </span>
          <span className="min-w-0 truncate text-[13px] font-medium" title={email}>
            {email}
          </span>
        </div>
        <div className="flex items-baseline justify-between gap-2 border-t border-border/60 pt-3">
          <span className="text-sm text-muted">
            <span className="text-lg font-semibold text-text tabular-nums">{sites.length}</span> {sites.length === 1 ? "project" : "projects"}
          </span>
          <Link href="/app" className="text-xs font-semibold text-accent hover:underline">
            All projects
          </Link>
        </div>
      </div>
    </>
  );
}

// The workspace's billing banner and upgrade prompt, on non-site pages.
function AppBilling() {
  const home = useHomeOrg().data;
  return (
    <>
      <BillingBanner orgId={home?.id} />
      <PlanRequiredPrompt orgId={home?.id} />
    </>
  );
}
