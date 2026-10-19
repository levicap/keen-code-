"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { Logo } from "@/components/ui";
import { api } from "@/lib/api";
import { useHomeOrg } from "@/lib/queries";
import { useSetSession } from "@/lib/session";
import { SHOW_PRICING } from "@/lib/plans";

// Popover closes on outside click and Escape (details/summary otherwise stays open).
export function useDismiss<T extends HTMLDetailsElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const close = (e: Event) => {
      const el = ref.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  return ref;
}

// TopBar is the app's header: logo, an optional slot (e.g. the site switcher)
// and the account menu.
export function TopBar({
  email,
  children,
  wide,
  nav,
  actions,
}: {
  email: string;
  children?: ReactNode;
  wide?: boolean;
  nav?: ReactNode; // section links: inline on wide screens, a second row on small ones
  actions?: ReactNode; // buttons left of the account menu
}) {
  const router = useRouter();
  const setSession = useSetSession();
  const home = useHomeOrg().data;
  const menu = useDismiss();
  const links: { href: string; label: string }[] = [{ href: "/app", label: "All projects" }];
  if (home) {
    links.push({ href: `/app/orgs/${home.id}/members`, label: "Team" });
    if (home.role === "owner" || home.role === "admin") links.push({ href: `/app/orgs/${home.id}/audit`, label: "Audit log" });
    if (SHOW_PRICING) links.push({ href: `/app/orgs/${home.id}/billing`, label: "Billing" });
    links.push({ href: `/app/orgs/${home.id}/settings`, label: "Workspace" });
  }
  links.push({ href: "/app/account", label: "Profile" });

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-surface/90 backdrop-blur-md">
      <div
        className={`mx-auto flex h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 ${wide ? "max-w-[1360px]" : "max-w-7xl"}`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="shrink-0"><Logo compact /></div>
          {children}
        </div>
        {nav && <div className="hidden min-w-0 flex-1 xl:block">{nav}</div>}
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          <details ref={menu} className="relative shrink-0">
            <summary
              aria-label="Account menu"
              className="flex size-9 cursor-pointer list-none items-center justify-center rounded-full bg-text text-xs font-semibold text-bg uppercase transition-all hover:ring-2 hover:ring-accent/30"
            >
              {email.charAt(0)}
            </summary>
            <div className="absolute right-0 z-50 mt-2 w-64 overflow-hidden rounded-2xl border border-border bg-surface shadow-xl">
              <div className="flex items-center gap-2.5 p-3.5">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-surface-2 text-xs font-semibold uppercase">
                  {email.charAt(0)}
                </span>
                <p className="min-w-0 truncate text-[13px] font-medium" title={email}>
                  {email}
                </p>
              </div>
              <div className="h-px bg-border" />
              <div className="p-1.5 text-[13px] font-medium">
                {links.map((l) => (
                  <Link
                    key={l.href}
                    href={l.href}
                    className="block rounded-lg px-2.5 py-1.5 text-muted hover:bg-surface-2 hover:text-text"
                  >
                    {l.label}
                  </Link>
                ))}
              </div>
              <div className="h-px bg-border" />
              <div className="p-1.5 text-[13px]">
                <button
                  type="button"
                  className="block w-full rounded-lg px-2.5 py-1.5 text-left font-medium text-danger hover:bg-danger-soft"
                  onClick={async () => {
                    await api("POST", "/api/v1/auth/logout").catch(() => {});
                    setSession(null);
                    router.replace("/login");
                  }}
                >
                  Log out
                </button>
              </div>
            </div>
          </details>
        </div>
      </div>
      {nav && (
        <div className={`mx-auto px-4 pb-2 sm:px-6 lg:px-8 xl:hidden ${wide ? "max-w-[1360px]" : "max-w-7xl"}`}>{nav}</div>
      )}
    </header>
  );
}
