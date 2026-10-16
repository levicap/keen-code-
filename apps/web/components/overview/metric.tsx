"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/components/ui";
import { fmtPct } from "@/lib/stats";

// Metric is one headline number with its change against the previous period,
// shared by the site dashboard and the public dashboard.

function Arrow({ up }: { up: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="ml-0.5 size-3">
      <path d={up ? "M5 10l7-7 7 7M12 3v18" : "M19 14l-7 7-7-7M12 21V3"} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Metric({
  label,
  value,
  current,
  previous,
  upIsGood = true,
  connectHref,
  href,
}: {
  label: ReactNode;
  value: string | null | undefined; // undefined: loading; null: not enough data; "connect": no revenue source connected
  current?: number | null;
  previous?: number | null;
  upIsGood?: boolean;
  connectHref?: string;
  href?: string;
}) {
  let delta: number | null = null;
  if (current != null && previous != null && previous > 0) delta = (current - previous) / previous;
  const good = delta !== null && delta > 0 === upIsGood;
  const body = (
    <>
      <div className="text-[13px] text-muted">{label}</div>
      <div
        className={cx(
          "mt-1 text-2xl font-semibold tracking-[-0.02em] tabular-nums lg:text-[26px]",
          (value === null || value === "—") && "text-muted",
        )}
      >
        {value === undefined ? (
          <span className="inline-block h-7 w-16 animate-pulse rounded bg-border/60" />
        ) : value === "connect" ? (
          <Link
            href={connectHref!}
            className="text-base font-semibold text-accent underline underline-offset-2 hover:text-accent-strong"
          >
            Connect
          </Link>
        ) : (
          (value ?? "—")
        )}
      </div>
      {delta !== null && Math.abs(delta) >= 0.005 ? (
        <div className={cx("mt-1 flex items-center text-[12.5px] font-semibold", good ? "text-good" : "text-danger")}>
          {fmtPct(Math.abs(delta))}
          <Arrow up={delta > 0} />
        </div>
      ) : value === null ? (
        <div className="mt-0.5 text-xs text-muted">Not enough data</div>
      ) : null}
    </>
  );
  return href ? (
    <Link href={href} className="rounded-lg transition-colors hover:text-accent">
      {body}
    </Link>
  ) : (
    <div>{body}</div>
  );
}
