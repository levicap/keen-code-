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
  return (
    <div className="flex flex-1 flex-col">
      <TopBar email={session.data.email} />
      <AppBilling />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-8 lg:px-12">
        {wide ? (
          children
        ) : settings ? (
          <div className="mx-auto grid max-w-[1140px] grid-cols-1 items-start gap-6 md:grid-cols-12">
            <aside className="md:sticky md:top-24 md:col-span-3">
              <AccountNav email={session.data.email} />
            </aside>
            <section className="min-w-0 md:col-span-9">{children}</section>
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

// AccountNav: the account and workspace sections, styled like site settings.
function AccountNav({ email }: { email: string }) {
  const pathname = usePathname();
  const home = useHomeOrg().data;
  const { sites } = useAllSites();
  const links: { href: string; label: string; icon: keyof typeof NAV_ICONS }[] = [
    { href: "/app/account", label: "Profile", icon: "profile" },
  ];
  if (home) {
    links.push({ href: `/app/orgs/${home.id}/members`, label: "Team", icon: "team" });
    if (home.role === "owner" || home.role === "admin") links.push({ href: `/app/orgs/${home.id}/audit`, label: "Audit log", icon: "audit" });
    if (SHOW_PRICING) links.push({ href: `/app/orgs/${home.id}/billing`, label: "Billing", icon: "billing" });
    links.push({ href: `/app/orgs/${home.id}/settings`, label: "Workspace", icon: "settings" });
  }
  return (
    <>
      <nav aria-label="Account" className="flex gap-1 overflow-x-auto rounded-xl bg-surface-2/70 p-1 md:flex-col">
        {links.map((l) => {
          const active = pathname === l.href;
          return (
            <Link
              key={l.href}
              href={l.href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "flex shrink-0 items-center gap-2.5 rounded-lg px-3.5 py-2.5 text-sm transition-colors",
                active ? "bg-surface font-semibold text-text shadow-sm" : "font-medium text-muted hover:bg-surface hover:text-text",
              )}
            >
              <svg
                aria-hidden
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={cx("size-[18px] shrink-0", active ? "text-accent" : "text-muted")}
              >
                <path d={NAV_ICONS[l.icon]} />
              </svg>
              {l.label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-6 hidden flex-col gap-2 rounded-xl bg-surface p-4 shadow-sm md:flex">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-bold text-accent uppercase">
            {email.charAt(0)}
          </span>
          <span className="min-w-0 truncate text-[13px] font-medium" title={email}>
            {email}
          </span>
        </div>
        <div className="flex items-baseline gap-1.5 border-t border-border pt-2">
          <span className="text-2xl font-bold tracking-tight">{sites.length}</span>
          <span className="text-sm text-muted">{sites.length === 1 ? "project" : "projects"}</span>
        </div>
        <Link href="/app" className="text-xs font-medium text-accent hover:underline">
          All projects
        </Link>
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
