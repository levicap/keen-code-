import { useId } from "react";
import type { QuestTrack } from "@/lib/milestones";

// BadgeMedal draws one Milestone Quest badge: a medal in its track's colours
// with the quest's icon, or a grey medal with a padlock while locked.

const TRACK_TONES: Record<QuestTrack, [string, string]> = {
  setup: ["#8b7cf6", "#5048e5"],
  growth: ["#2dd4bf", "#0f8f80"],
  revenue: ["#fbbf24", "#e0703f"],
};
const LOCKED: [string, string] = ["#9aa0ad", "#6b7180"];

// 24×24 line icons (white strokes), one per quest. Visitor tiers show a number.
const ICONS: Record<string, string> = {
  install: "M12 3c3 2 4.5 5.5 4 9l-2.5 2.5h-3L8 12c-.5-3.5 1-7 4-9zM12 9.5a1.5 1.5 0 100 .01M9 15l-2 4 3-1M15 15l2 4-3-1",
  custom_event: "M13 3L5 13.5h6L10 21l8-10.5h-6L13 3z",
  first_goal: "M12 21a9 9 0 100-18 9 9 0 000 18zm0-4.5a4.5 4.5 0 100-9 4.5 4.5 0 000 9zm0-3.5a1 1 0 100-2 1 1 0 000 2z",
  first_funnel: "M4 5h16l-6 7.5V19l-4 2v-8.5L4 5z",
  teammate: "M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 010 6.5M18.5 14.5c1.8.8 3 2.7 3 5.5",
  public_dashboard: "M10 14a4.5 4.5 0 006.4 0l3-3a4.5 4.5 0 00-6.4-6.4l-1 1M14 10a4.5 4.5 0 00-6.4 0l-3 3a4.5 4.5 0 006.4 6.4l1-1",
  sources_5: "M12 21V3M12 5h6l2 2.5L18 10h-6M12 12H6l-2 2.5L6 17h6",
  countries_10: "M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9M12 3C9.5 5.5 8.2 8.5 8.2 12s1.3 6.5 3.8 9",
  revenue_connected: "M9 3v5M15 3v5M6.5 8h11v3a5.5 5.5 0 01-11 0V8zM12 16.5V21",
  first_sale: "M6 3h12v18l-2.5-1.5L13 21l-2-1.5L9 21l-1.5-1.5L6 21V3zM9 8h6M9 12h6M9 16h3",
  customers_10: "M12 20s-7.5-4.5-7.5-10A4.5 4.5 0 0112 7a4.5 4.5 0 017.5 3c0 5.5-7.5 10-7.5 10z",
  revenue_1k: "M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3zM4 5v5c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 10v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5M4 15v4c0 1.7 3.6 3 8 3s8-1.3 8-3v-4",
  conversion_2pct: "M19 5L5 19M7.5 9.5a2 2 0 100-4 2 2 0 000 4zM16.5 18.5a2 2 0 100-4 2 2 0 000 4z",
  rpv_1: "M6 3h12l4 6-10 12L2 9l4-6zM2 9h20M9 3l3 18M15 3l-3 18",
};
const TIER_LABEL: Record<string, string> = { visitors_100: "100", visitors_1k: "1K", visitors_10k: "10K", visitors_100k: "100K" };
const LOCK = "M8 11V8a4 4 0 018 0v3M6.5 11h11v9h-11z";

export function BadgeMedal({
  questKey,
  track,
  earned,
  size = 64,
  className,
}: {
  questKey: string;
  track: QuestTrack;
  earned: boolean;
  size?: number;
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  const [light, dark] = earned ? TRACK_TONES[track] : LOCKED;
  const label = TIER_LABEL[questKey];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden
      className={className}
      style={earned ? undefined : { opacity: 0.55 }}
    >
      <defs>
        <linearGradient id={`m${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={light} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
      </defs>
      {/* Scalloped rim, then the face. */}
      <path
        d={Array.from({ length: 16 }, (_, i) => {
          const a = (i / 16) * Math.PI * 2;
          const r = i % 2 ? 29 : 31.5;
          return `${i ? "L" : "M"}${(32 + r * Math.sin(a)).toFixed(2)},${(32 - r * Math.cos(a)).toFixed(2)}`;
        }).join("") + "Z"}
        fill={dark}
      />
      <circle cx="32" cy="32" r="25" fill={`url(#m${id})`} />
      <circle cx="32" cy="32" r="21.5" fill="none" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.5" />
      {label ? (
        <text
          x="32"
          y="32"
          textAnchor="middle"
          dominantBaseline="central"
          fill="#fff"
          fontWeight="800"
          fontSize={label.length > 3 ? 13 : 16}
          fontFamily="var(--font-geist-sans), system-ui, sans-serif"
        >
          {label}
        </text>
      ) : (
        <g transform="translate(20 20)">
          <path d={ICONS[questKey] ?? ICONS.first_goal} fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
      {!earned && (
        <g transform="translate(40 40)">
          <circle cx="10" cy="10" r="10" fill="#3a3d47" stroke="#fff" strokeWidth="1.5" />
          <g transform="translate(3.2 2.6) scale(0.57)">
            <path d={LOCK} fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </g>
      )}
    </svg>
  );
}
