import Link from "next/link";
import {
  siAngular,
  siAppstore,
  siGoogleplay,
  siHtml5,
  siNextdotjs,
  siReact,
  siRevenuecat,
  siStripe,
  siSvelte,
  siVuedotjs,
  type SimpleIcon,
} from "simple-icons";

// "Analytics you'll actually want to open": what Keen connects to today, as
// tiles and a hub diagram. Only real integrations are listed.

type Tile = { name: string; how: string; icon?: SimpleIcon; mark?: string; bg?: string };

// Brand marks from Simple Icons, drawn white on the brand's colour.
const TILES: Tile[] = [
  { name: "Stripe", how: "Revenue", icon: siStripe },
  { name: "RevenueCat", how: "In-app purchases", icon: siRevenuecat },
  { name: "Google Play", how: "via RevenueCat", icon: siGoogleplay, bg: "#01875F" },
  { name: "App Store", how: "via RevenueCat", icon: siAppstore },
  { name: "React", how: "npm component", icon: siReact, bg: "#20232A" },
  { name: "Next.js", how: "app/layout.tsx", icon: siNextdotjs },
  { name: "Vue & Nuxt", how: "KeenPlugin", icon: siVuedotjs },
  { name: "Angular", how: "init()", icon: siAngular, bg: "#DD0031" },
  { name: "Svelte & Astro", how: "init()", icon: siSvelte },
  { name: "Any website", how: "one script tag", icon: siHtml5 },
  { name: "Your backend", how: "events API", mark: "{}", bg: "#0F766E" },
];

function Mark({ t, size = "size-8", glyph = "size-4" }: { t: Tile; size?: string; glyph?: string }) {
  const bg = t.bg ?? (t.icon ? `#${t.icon.hex}` : "#334155");
  // React's brand colour is the logo itself: draw it in colour on dark.
  const fill = t.icon === siReact ? `#${siReact.hex}` : "#fff";
  return (
    <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-lg ${size}`} style={{ background: bg }}>
      {t.icon ? (
        <svg viewBox="0 0 24 24" className={glyph} fill={fill}>
          <path d={t.icon.path} />
        </svg>
      ) : (
        <span className="font-mono text-xs font-extrabold text-white">{t.mark}</span>
      )}
    </span>
  );
}

// Positions of the hub's satellites, in % of the diagram box.
const HUB = [
  { i: 0, x: 18, y: 18 },
  { i: 1, x: 82, y: 18 },
  { i: 4, x: 12, y: 62 },
  { i: 6, x: 50, y: 92 },
  { i: 10, x: 88, y: 64 },
];

export function LandingIntegrations() {
  return (
    <div className="grid grid-cols-1 items-center gap-10 rounded-3xl border border-border/70 bg-surface p-6 shadow-sm sm:p-10 lg:grid-cols-[1fr_1.7fr_0.8fr]">
      <div className="space-y-4">
        <span className="text-xs font-bold tracking-wider text-accent uppercase">Integrations</span>
        <h2 className="text-3xl font-extrabold tracking-tight">Analytics you&rsquo;ll actually want to open</h2>
        <p className="text-sm leading-relaxed text-muted">
          Connect your payments and your stack, and get the full picture: from first visit to revenue.
        </p>
        <Link
          href="/docs"
          className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent shadow-md shadow-accent/20 hover:bg-accent-strong"
        >
          See how to connect
          <span aria-hidden>→</span>
        </Link>
      </div>

      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {TILES.map((t) => (
          <li key={t.name} className="flex items-center gap-3 rounded-xl border border-border bg-surface-2/50 px-3 py-3">
            <Mark t={t} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold">{t.name}</span>
              <span className="block truncate font-mono text-[11px] text-muted">{t.how}</span>
            </span>
          </li>
        ))}
      </ul>

      {/* Hub: Keen in the middle, connected to what it reads from. */}
      <div aria-hidden className="relative mx-auto hidden aspect-square w-full max-w-[260px] lg:block">
        <svg viewBox="0 0 100 100" className="absolute inset-0 size-full text-border">
          {HUB.map((h) => (
            <line key={h.i} x1="50" y1="50" x2={h.x} y2={h.y} stroke="currentColor" strokeWidth="0.6" strokeDasharray="2 2" />
          ))}
        </svg>
        <span className="absolute top-1/2 left-1/2 flex size-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-2xl bg-accent text-2xl font-extrabold text-on-accent shadow-xl shadow-accent/30">
          K
        </span>
        {HUB.map((h) => (
          <span
            key={h.i}
            className="absolute -translate-x-1/2 -translate-y-1/2 rounded-xl bg-surface p-1.5 shadow-md"
            style={{ left: `${h.x}%`, top: `${h.y}%` }}
          >
            <Mark t={TILES[h.i]} size="size-10" glyph="size-5" />
          </span>
        ))}
      </div>
    </div>
  );
}
