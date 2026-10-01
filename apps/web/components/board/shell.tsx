"use client";

import type { ReactNode } from "react";
import { Card, cx } from "@/components/ui";

// BoardShell is the board's frame (card, tab bar and search), shared by the
// site dashboard, the public dashboard and the landing page demo so they look
// the same.
export function BoardShell<T extends string>({
  label,
  tabs,
  tab,
  onTab,
  search,
  onSearch,
  searchPlaceholder,
  children,
}: {
  label: string;
  tabs: { id: T; label: string }[];
  tab: T;
  onTab: (t: T) => void;
  search: string;
  onSearch: (s: string) => void;
  /** null hides the search box for the current tab. */
  searchPlaceholder: string | null;
  children: ReactNode;
}) {
  return (
    <Card className="rounded-3xl p-4 shadow-[0_2px_12px_rgba(0,0,0,0.03)] sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label={label}
          className="flex max-w-full overflow-x-auto rounded-xl border border-border bg-surface-2/60 p-1 [scrollbar-width:none] max-sm:w-full [&::-webkit-scrollbar]:hidden"
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                onTab(t.id);
                onSearch("");
              }}
              className={cx(
                "shrink-0 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors max-sm:flex-1 sm:px-3",
                tab === t.id ? "bg-surface text-text shadow-sm ring-1 ring-border" : "text-muted hover:text-text",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        {searchPlaceholder !== null && (
          <label className="relative max-sm:w-full">
            <span className="sr-only">Search</span>
            <svg
              aria-hidden
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
            >
              <path d="M11 19a8 8 0 100-16 8 8 0 000 16zm10 2l-4.3-4.3" strokeLinecap="round" />
            </svg>
            <input
              type="search"
              value={search}
              onChange={(e) => onSearch(e.target.value)}
              placeholder={searchPlaceholder}
              className="h-9 w-full rounded-xl border border-border bg-surface-2/60 pr-3 pl-9 text-sm outline-none placeholder:text-muted focus:border-accent sm:w-48"
            />
          </label>
        )}
      </div>
      {children}
    </Card>
  );
}

// The tabs every board shares, in this order. Private boards add their own
// after them.
export const TRAFFIC_TABS = [
  { id: "sources", label: "Sources" },
  { id: "revenue", label: "Revenue" },
  { id: "pages", label: "Pages" },
  { id: "countries", label: "Countries" },
  { id: "devices", label: "Devices" },
] as const;
