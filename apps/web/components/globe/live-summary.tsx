"use client";

import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { DimIcon } from "@/components/dim-icon";
import { Flag } from "@/components/flag";
import { avatarSvg } from "@/components/globe/avatar";
import { visitName } from "@/components/globe/live-visitors";
import { cx } from "@/components/ui";
import type { Site } from "@/lib/api";
import { countryName, fmtInt, fmtMoney, useRevenue, useRevenueConnected, type LiveVisit, type Realtime } from "@/lib/stats";

// LiveSummary is the panel over the globe: who's on the site right now, where
// they came from, where they are and on what device. Every list comes from
// the realtime snapshot, so small groups are already hidden.

function Chip({ icon, label, count }: { icon: ReactNode; label: string; count: number }) {
  return (
    <span className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg bg-surface-2 px-2 text-xs font-medium">
      {icon}
      {label}
      <span className="text-muted tabular-nums">({fmtInt(count)})</span>
    </span>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-[4.5rem] shrink-0 text-xs text-muted">{label}</span>
      {/* Scrolls sideways when there are many values, like a ticker. */}
      <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pr-6 [mask-image:linear-gradient(to_right,black_calc(100%-2rem),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {children}
      </div>
    </div>
  );
}

function FullscreenButton({ target }: { target: RefObject<HTMLElement | null> }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const sync = () => setOn(document.fullscreenElement === target.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [target]);
  if (typeof document !== "undefined" && !document.fullscreenEnabled) return null;
  return (
    <button
      type="button"
      aria-label={on ? "Exit full screen" : "Full screen"}
      title={on ? "Exit full screen" : "Full screen"}
      onClick={() => (on ? document.exitFullscreen() : target.current?.requestFullscreen())}
      className="pointer-events-auto flex size-9 items-center justify-center rounded-[10px] border border-border bg-surface text-muted hover:bg-surface-2 hover:text-text"
    >
      <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-4">
        <path d={on ? "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" : "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"} />
      </svg>
    </button>
  );
}

export function LiveSummary({
  site,
  data,
  count,
  visits,
  fullscreenTarget,
  className,
}: {
  site: Site | undefined;
  data: Realtime | null;
  count: number | undefined;
  visits: LiveVisit[] | null; // single visitors, when the site shows them
  fullscreenTarget: RefObject<HTMLElement | null>;
  className?: string;
}) {
  const siteId = site?.id ?? "";
  const { connected } = useRevenueConnected(siteId);
  const revenue = useRevenue(siteId, "period=30d", connected && !!site);
  const rpv = revenue.data?.current.revenue_per_visitor ?? null;
  const estimate = connected && rpv !== null && count ? Math.round(rpv * count) : null;

  const countries = new Map<string, number>();
  for (const l of data?.geo.locations ?? []) countries.set(l.country, (countries.get(l.country) ?? 0) + l.visitors);
  const byCountry = [...countries].sort((a, b) => b[1] - a[1]);
  const sources = data?.sources.rows ?? [];
  const devices = data?.devices?.rows ?? [];
  const domain = site?.domains[0] ?? site?.name ?? "your site";
  const faces = (visits ?? []).slice(0, 3);
  const none = <span className="text-xs text-muted">None right now</span>;

  return (
    <div
      className={cx(
        "w-[26rem] rounded-2xl border border-border bg-surface p-4 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.15)] sm:px-[18px]",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[13px] text-muted">
            Online now <span className="sr-only">on {site?.name ?? "your site"}</span>
          </p>
          <p className="mt-0.5 flex items-center gap-2.5 text-[40px] leading-[1.1] font-bold tracking-[-0.03em] tabular-nums" aria-live="polite">
            {count !== undefined ? fmtInt(count) : "–"}
            <span className="sr-only"> {count === 1 ? "visitor" : "visitors"} online</span>
            <span aria-hidden className="relative flex size-2.5">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-good opacity-60 motion-reduce:hidden" />
              <span className="relative inline-flex size-2.5 rounded-full bg-good" />
            </span>
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {faces.length > 0 && (
            <span className="flex -space-x-2" aria-label={`${visits!.length} people online`}>
              {faces.map((v) => (
                <span
                  key={v.key}
                  title={visitName(v.key)}
                  className="block size-8 overflow-hidden rounded-full ring-2 ring-surface [&>svg]:size-full"
                  dangerouslySetInnerHTML={{ __html: avatarSvg(v.key) }}
                />
              ))}
            </span>
          )}
          <FullscreenButton target={fullscreenTarget} />
        </div>
      </div>

      <p className="mt-1.5 text-[13px] text-muted">
        {count === 1 ? "visitor" : "visitors"} on <span className="font-semibold text-text">{domain}</span>
        {byCountry.length > 0 && (
          <>
            {" "}
            · in {fmtInt(byCountry.length)} {byCountry.length === 1 ? "country" : "countries"}
          </>
        )}
        {estimate !== null && revenue.data && (
          <span className="block" title="Visitors online × revenue per visitor over the last 30 days">
            Est. value: <span className="font-semibold text-good">{fmtMoney(estimate, revenue.data.currency)}</span>
          </span>
        )}
      </p>

      <div className="my-3 h-px bg-border" />

      <div className="flex flex-col gap-2.5">
        <Row label="Referrers">
          {sources.length
            ? sources.map((s) => <Chip key={s.value} icon={<DimIcon dim="source" value={s.value || "Direct"} />} label={s.value || "Direct"} count={s.visitors} />)
            : none}
        </Row>
        <Row label="Countries">
          {byCountry.length
            ? byCountry.map(([c, n]) => <Chip key={c} icon={<Flag code={c} />} label={countryName(c)} count={n} />)
            : none}
        </Row>
        <Row label="Devices">
          {devices.length
            ? devices.map((d) => (
                <Chip
                  key={d.value}
                  icon={<DimIcon dim="device" value={d.value} />}
                  label={d.value ? d.value.charAt(0).toUpperCase() + d.value.slice(1) : "Unknown"}
                  count={d.visitors}
                />
              ))
            : none}
        </Row>
      </div>
    </div>
  );
}
