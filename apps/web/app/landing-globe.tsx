"use client";

import dynamic from "next/dynamic";
import { useNearView } from "@/lib/use-near-view";
import { Spinner } from "@/components/ui";
import type { GeoLocation } from "@/lib/stats";
import { Flag } from "@/components/flag";

// The dashboard's real 3D globe (MapLibre + self-hosted OpenStreetMap tiles),
// shown here with sample data. It only loads in the browser (WebGL), and only
// once it's about to scroll into view: MapLibre is a large download and keeps
// the main thread busy, which slows the page for people who never scroll
// this far.
const Globe = dynamic(() => import("@/components/globe/globe"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center">
      <Spinner label="Loading globe" />
    </div>
  ),
});

const SAMPLE: GeoLocation[] = [
  { country: "US", visitors: 412 },
  { country: "DE", visitors: 164 },
  { country: "GB", visitors: 131 },
  { country: "FR", visitors: 97 },
  { country: "IN", visitors: 88 },
  { country: "JP", visitors: 61 },
  { country: "BR", visitors: 54 },
  { country: "CA", visitors: 49 },
  { country: "AU", visitors: 38 },
  { country: "NL", visitors: 33 },
  { country: "ES", visitors: 29 },
  { country: "SG", visitors: 18 },
];

const TOTAL = SAMPLE.reduce((s, l) => s + l.visitors, 0);

const BADGES: { country: string; name: string; className: string }[] = [
  { country: "US", name: "United States", className: "top-6 left-3 sm:left-8" },
  { country: "DE", name: "Germany", className: "hidden sm:flex top-6 right-3 sm:right-8" },
  { country: "JP", name: "Japan", className: "hidden md:flex top-1/2 -translate-y-1/2 left-6" },
  { country: "IN", name: "India", className: "hidden sm:flex bottom-16 right-3 sm:right-8" },
  { country: "AU", name: "Australia", className: "bottom-5 left-3 sm:left-12" },
];

export function LandingGlobe() {
  const [ref, near] = useNearView<HTMLDivElement>();
  return (
    <div ref={ref} className="relative mx-auto w-full max-w-4xl overflow-hidden rounded-[16px] border border-border">
      <div className="h-[340px] bg-[#0b0d1f] sm:h-[460px]">
        {near ? (
          <Globe locations={SAMPLE} />
        ) : (
          <div className="flex h-full items-center justify-center">
            <span aria-hidden className="size-48 rounded-full bg-[radial-gradient(circle_at_35%_30%,#3b3f8f,#14163a_70%)] opacity-80 sm:size-72" />
          </div>
        )}
      </div>
      {BADGES.map((b) => {
        const v = SAMPLE.find((l) => l.country === b.country)!.visitors;
        return (
          <div
            key={b.country}
            className={`pointer-events-none absolute z-20 ${b.className.includes("hidden") ? "" : "flex"} items-center gap-2.5 rounded-xl border border-border bg-surface/95 px-3 py-2 text-text shadow-[0_8px_24px_-8px_rgba(0,0,0,0.35)] backdrop-blur-md ${b.className}`}
          >
            <span aria-hidden className="text-lg">
              <Flag code={b.country} className="h-4 w-[21px]" />
            </span>
            <div className="text-left text-[11px] leading-tight">
              <div className="font-semibold">{b.name}</div>
              <div className="font-medium text-muted">
                <span className="font-bold text-accent">{((v / TOTAL) * 100).toFixed(1)}%</span> · {v} visitors now
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
