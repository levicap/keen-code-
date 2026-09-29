"use client";

import type { ReactNode } from "react";
import { countryName, flag, type LiveVisit } from "@/lib/stats";
import { avatarSvg } from "./avatar";

// The live visitor list. Each row is one visit happening now, which is only
// served when the site owner turned small-group hiding off. Names are made up
// from a random per-visit code: they identify nothing and change every visit.

const ADJECTIVES = ["Quick", "Bright", "Calm", "Swift", "Bold", "Wise", "Gentle", "Lucky", "Brave", "Clever", "Sunny", "Quiet", "Happy", "Keen", "Noble", "Witty"];
const ANIMALS = ["Raven", "Koala", "Otter", "Panther", "Falcon", "Dolphin", "Fox", "Lynx", "Heron", "Badger", "Tiger", "Owl", "Seal", "Bison", "Gecko", "Moose"];

export function visitName(key: string) {
  const n = parseInt(key.slice(0, 8), 16) || 0;
  return `${ADJECTIVES[n % ADJECTIVES.length]} ${ANIMALS[Math.floor(n / ADJECTIVES.length) % ANIMALS.length]}`;
}

function DeviceIcon({ device }: { device: string }) {
  const mobile = device === "mobile" || device === "tablet";
  return (
    <svg aria-label={device || "unknown device"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4 shrink-0 text-muted">
      {mobile ? <path d="M8 3h8a1 1 0 011 1v16a1 1 0 01-1 1H8a1 1 0 01-1-1V4a1 1 0 011-1zm3 15h2" strokeLinecap="round" /> : <path d="M3 5h18v11H3zM9 20h6m-3-4v4" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

// Small marks for common sources; anything else gets its first letter.
function SourceIcon({ source }: { source: string }) {
  const s = source.toLowerCase();
  let icon: ReactNode;
  if (s === "direct") {
    icon = (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-3.5 text-muted">
        <path d="M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18" />
      </svg>
    );
  } else if (s.includes("google")) {
    icon = (
      <svg viewBox="0 0 48 48" className="size-3.5">
        <path fill="#EA4335" d="M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.8-6.8C35.9 2.4 30.5 0 24 0 14.6 0 6.5 5.4 2.6 13.2l8 6.2C12.4 13.7 17.7 9.5 24 9.5z" />
        <path fill="#4285F4" d="M47 24.5c0-1.6-.2-3.1-.4-4.5H24v9h12.9c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 7.2-10.4 7.2-17.7z" />
        <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.1.8-4.6l-8-6.2C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.9-6.2z" />
        <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-8 6.2C6.5 42.6 14.6 48 24 48z" />
      </svg>
    );
  } else if (s.includes("github")) {
    icon = (
      <svg viewBox="0 0 24 24" fill="currentColor" className="size-3.5">
        <path d="M12 .5a12 12 0 00-3.8 23.4c.6.1.8-.3.8-.6v-2.1c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1.1-.8.1-.7.1-.7 1.2.1 1.9 1.2 1.9 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 016 0C17.3 4.7 18.3 5 18.3 5c.7 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0012 .5z" />
      </svg>
    );
  } else if (s === "x" || s.includes("twitter")) {
    icon = (
      <svg viewBox="0 0 24 24" fill="currentColor" className="size-3.5">
        <path d="M18.2 2h3.4l-7.4 8.5L23 22h-6.8l-5.3-7-6.1 7H1.4l7.9-9.1L1 2h7l4.8 6.4L18.2 2zm-1.2 18h1.9L7.1 4H5.1l11.9 16z" />
      </svg>
    );
  } else {
    icon = (
      <span className="flex size-4 items-center justify-center rounded-full bg-accent/15 text-[9px] font-bold text-accent uppercase">
        {source.slice(0, 1)}
      </span>
    );
  }
  return (
    <span className="flex max-w-36 shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-xs font-medium">
      <span aria-hidden className="flex shrink-0">
        {icon}
      </span>
      <span className="truncate">{source}</span>
    </span>
  );
}

export function LiveVisitors({ visits, highlight }: { visits: LiveVisit[]; highlight?: string | null }) {
  if (visits.length === 0) return <p className="px-2 py-6 text-center text-sm text-muted">No one on your site right now.</p>;
  return (
    <ul className="divide-y divide-border/60">
      {visits.map((v) => (
        <li
          key={v.key}
          ref={(el) => {
            if (el && v.key === highlight) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
          }}
          className={`flex items-center gap-3 rounded-lg px-1.5 py-2.5 transition-colors ${v.key === highlight ? "bg-accent/10" : ""}`}
        >
          <span className="relative shrink-0">
            <span
              aria-hidden
              className="block size-9 overflow-hidden rounded-full [&>svg]:size-full"
              dangerouslySetInnerHTML={{ __html: avatarSvg(v.key) }}
            />
            {v.country && (
              // Flag emoji where the system draws them (macOS, phones); a
              // neat two-letter badge where it doesn't (Windows).
              <span
                className="absolute -right-1.5 -bottom-1 rounded-[4px] bg-surface px-0.5 text-[10px] leading-[13px] font-bold shadow-sm ring-1 ring-border"
                title={countryName(v.country)}
              >
                {flag(v.country)}
              </span>
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-sm">
              <span className="truncate font-semibold">{visitName(v.key)}</span>
              <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-good">
                <span aria-hidden className="size-1.5 rounded-full bg-good" />
                Live
              </span>
            </p>
            <p className="mt-0.5 flex min-w-0 items-center gap-1.5">
              <DeviceIcon device={v.device} />
              <span className="truncate font-mono text-xs text-muted" title={v.page}>
                {v.page}
              </span>
            </p>
          </div>
          <SourceIcon source={v.source || "Direct"} />
        </li>
      ))}
    </ul>
  );
}
