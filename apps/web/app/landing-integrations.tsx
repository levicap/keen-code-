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
// a row of chips. Only real integrations are listed.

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
    <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-[9px] ${size}`} style={{ background: bg }}>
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

export function LandingIntegrations() {
  return (
    <div className="text-center">
      <p className="text-[13px] font-bold tracking-[0.08em] text-accent uppercase">Integrations</p>
      <h2 className="mt-2 text-[32px] leading-[1.1] font-extrabold tracking-[-0.03em] text-balance sm:text-[40px]">
        Analytics you&rsquo;ll actually want to open
      </h2>
      <p className="mx-auto mt-3 max-w-[560px] text-base leading-relaxed text-muted sm:text-[17px]">
        Connect your payments and your stack, and get the full picture: from first visit to revenue.
      </p>

      <ul className="mt-8 flex flex-wrap justify-center gap-2.5">
        {TILES.map((t) => (
          <li key={t.name} className="inline-flex h-12 items-center gap-2.5 rounded-xl border border-border bg-surface py-2 pr-4 pl-2 text-left">
            <Mark t={t} size="size-8" glyph="size-4" />
            <span className="min-w-0 leading-tight">
              <span className="block text-sm font-semibold">{t.name}</span>
              <span className="block font-mono text-[11px] text-muted">{t.how}</span>
            </span>
          </li>
        ))}
      </ul>

      <Link
        href="/docs"
        className="mt-7 inline-flex h-10 items-center gap-2 rounded-[11px] border border-border bg-surface px-4 text-sm font-semibold transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--ring)"
      >
        See how to connect
        <span aria-hidden>→</span>
      </Link>
    </div>
  );
}
