"use client";

import type { ReactNode } from "react";
import { cx } from "@/components/ui";
import {
  fmtDuration,
  fmtInt,
  fmtMoney,
  fmtPct,
  queryString,
  useBreakdown,
  useOverview,
  useRevenue,
  useRevenueConnected,
  type Dimension,
  type GeoLocation,
} from "@/lib/stats";
import { avatarSvg } from "./avatar";
import { Flag } from "@/components/flag";

// LocationCard describes the group of visitors in one country or region:
// who they are in aggregate (top device, OS, source), what they read, and
// how well the area converts. Every figure goes through the same small-group
// protection as the rest of the dashboard; nothing here is about one person.

const ICONS = {
  device: "M7 2h10a2 2 0 012 2v16a2 2 0 01-2 2H7a2 2 0 01-2-2V4a2 2 0 012-2zm4 17h2",
  os: "M4 5h16v11H4zM8 20h8m-4-4v4",
  source: "M10 14a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1m1 5a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1",
};

function Chip({ icon, children }: { icon?: keyof typeof ICONS; children: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted">
      {icon && (
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          className="size-4 shrink-0 text-muted"
        >
          <path d={ICONS[icon]} />
        </svg>
      )}
      <span className="truncate text-text">{children}</span>
    </span>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-t border-border/60 py-1.5 text-[13px]">
      <span className="shrink-0 text-muted">{label}</span>
      <span className="min-w-0 truncate text-right font-medium">{children}</span>
    </div>
  );
}

// top returns the leading value of a dimension for the filtered slice, or
// null when there's nothing to show (no data, or hidden for privacy).
function useTop(siteId: string, dim: Dimension, q: string) {
  const d = useBreakdown(siteId, dim, q, 1).data;
  if (!d) return undefined;
  if (d.suppressed || d.rows.length === 0) return null;
  return d.rows[0].value || "(none)";
}

export function LocationCard({
  siteId,
  location,
  label,
  onClose,
}: {
  siteId: string;
  location: GeoLocation;
  label: string;
  onClose: () => void;
}) {
  const filters = location.region ? { country: location.country, region: location.region } : { country: location.country };
  const today = queryString("today", filters);
  const month = queryString("30d", filters);

  const device = useTop(siteId, "device", today);
  const os = useTop(siteId, "os", today);
  const source = useTop(siteId, "source", today);
  const referrer = useTop(siteId, "referrer", today);
  const page = useTop(siteId, "page", today);
  const overview = useOverview(siteId, today).data?.current;

  const connected = useRevenueConnected(siteId).connected;
  const area = useRevenue(siteId, month, connected).data;
  const site = useRevenue(siteId, "period=30d", connected).data;
  const areaRate = area?.current.conversion_rate ?? null;
  const siteRate = site?.current.conversion_rate ?? null;
  const vsAvg = areaRate !== null && siteRate ? areaRate / siteRate - 1 : null;
  // Marker position on the scale: -50% … +50% around the site average.
  const pos = vsAvg === null ? 50 : Math.max(0, Math.min(100, 50 + vsAvg * 100));

  const show = (v: string | null | undefined, f: (x: string) => ReactNode = (x) => x) =>
    v === undefined ? (
      <span className="text-muted">…</span>
    ) : v === null ? (
      <span className="text-muted">Not enough data</span>
    ) : (
      f(v)
    );

  return (
    <div
      role="dialog"
      aria-label={`Visitors in ${label}`}
      className="w-full rounded-2xl border border-border bg-surface p-4 text-text shadow-[0_8px_24px_-12px_rgba(0,0,0,0.25)] sm:w-[360px]"
    >
      <div className="flex items-start gap-3.5">
        <span
          aria-hidden
          className="size-14 shrink-0 overflow-hidden rounded-full shadow-[0_0_0_2.5px_var(--surface),0_0_0_4px_color-mix(in_srgb,var(--accent)_55%,transparent)] [&>svg]:size-full"
          dangerouslySetInnerHTML={{
            __html: avatarSvg(location.region ? `${location.country}/${location.region}` : location.country),
          }}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="flex min-w-0 items-center gap-2 text-base font-semibold">
              <span aria-hidden className="flex shrink-0">
                <Flag code={location.country} />
              </span>
              <span className="truncate">{label}</span>
            </h3>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="-mt-1.5 -mr-1.5 flex size-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-text"
            >
              <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-4">
                <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <p className="text-[13px] text-muted">
            <span className="font-semibold text-text tabular-nums">{fmtInt(location.visitors)}</span>{" "}
            {location.visitors === 1 ? "visitor" : "visitors"} right now
          </p>
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
            <Chip icon="device">{show(device, (v) => v.charAt(0).toUpperCase() + v.slice(1))}</Chip>
            <Chip icon="os">{show(os)}</Chip>
            <Chip icon="source">{show(source)}</Chip>
          </div>
        </div>
      </div>

      <div className="my-3 h-px bg-border/60" />
      <p className="mb-1 text-xs font-medium tracking-[0.04em] text-muted uppercase">Today in this area</p>
      <Row label="Top referrer">{show(referrer)}</Row>
      <Row label="Top page">
        {show(page, (v) => (
          <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-xs">{v}</code>
        ))}
      </Row>
      <Row label="Avg. session time">
        {overview === undefined ? (
          "…"
        ) : overview.avg_duration === null ? (
          <span className="text-muted">Not enough data</span>
        ) : (
          fmtDuration(overview.avg_duration)
        )}
      </Row>
      <Row label="Visitors today">
        {overview === undefined ? (
          "…"
        ) : overview.visitors === null ? (
          <span className="text-muted">Not enough data</span>
        ) : (
          fmtInt(overview.visitors)
        )}
      </Row>

      <div className="my-3 h-px bg-border/60" />
      {!connected ? (
        <p className="text-[13px] text-muted">Connect a revenue source to see how this area converts compared with the site average.</p>
      ) : (
        <>
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-muted">Conversion vs. site (30 days)</span>
            <span className="font-semibold tabular-nums">
              {vsAvg === null ? (
                <span className="font-normal text-muted">{area ? "Not enough data" : "…"}</span>
              ) : (
                <>
                  <span className={cx(vsAvg >= 0 ? "text-good" : "text-danger")}>
                    {vsAvg >= 0 ? "+" : "−"}
                    {fmtPct(Math.abs(vsAvg))}
                  </span>{" "}
                  <span className="text-xs font-normal text-muted">vs. avg</span>
                </>
              )}
            </span>
          </div>
          <div className="relative mt-2 h-1.5 rounded-full bg-surface-2">
            <span aria-hidden className="absolute top-1/2 left-1/2 h-3 w-px -translate-y-1/2 bg-border" />
            <span
              aria-hidden
              className={cx(
                "absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface shadow-[0_1px_2px_rgba(0,0,0,0.2)]",
                vsAvg !== null && vsAvg < 0 ? "bg-danger" : "bg-good",
                vsAvg === null && "opacity-0",
              )}
              style={{ left: `${pos}%` }}
            />
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[13px]">
            <span className="text-muted">Revenue per visitor</span>
            <span className="font-semibold text-good tabular-nums">
              {area === undefined ? (
                "…"
              ) : area.current.revenue_per_visitor === null ? (
                <span className="font-normal text-muted">Not enough data</span>
              ) : (
                fmtMoney(Math.round(area.current.revenue_per_visitor), area.currency)
              )}
            </span>
          </div>
        </>
      )}
      <p className="mt-3 text-xs text-muted">Everyone in this area combined, never data about one person.</p>
    </div>
  );
}
