import Image from "next/image";
import mascot from "@/public/mascot/kee-k.webp";

// The hero's illustration: Kee, the mascot, in front of a soft globe, with a
// floating revenue card. The card's figures are an example, not real data.

const ROWS = [
  { label: "Visitors", value: "8,392", delta: "16%", dot: "bg-series-1" },
  { label: "Conversion rate", value: "3.7%", delta: "46%", dot: "bg-good" },
  { label: "MRR", value: "$12,428", delta: "23%", dot: "bg-warning" },
];

export function LandingHeroPreview() {
  return (
    <div className="relative mx-auto aspect-[1.15] w-full max-w-xl">
      {/* glow and a globe-like sphere behind the mascot */}
      <div aria-hidden className="absolute -top-6 right-0 size-72 rounded-full bg-accent/25 blur-3xl sm:size-96" />
      <div
        aria-hidden
        className="absolute top-0 right-4 size-56 rounded-full shadow-2xl shadow-accent/30 sm:size-72"
        style={{
          background:
            "radial-gradient(circle at 35% 30%, #9fb4ff 0%, #4f5ff0 38%, #23208f 72%, #120f4a 100%)",
        }}
      >
        <div
          className="absolute inset-0 rounded-full opacity-40"
          style={{
            background:
              "repeating-linear-gradient(90deg, transparent 0 22px, rgba(255,255,255,.18) 22px 23px), repeating-linear-gradient(0deg, transparent 0 22px, rgba(255,255,255,.12) 22px 23px)",
            maskImage: "radial-gradient(circle, #000 60%, transparent 72%)",
          }}
        />
      </div>

      <Image
        src={mascot}
        alt="Kee, the Keen Analytics mascot, holding a laptop and giving a thumbs up"
        priority
        sizes="(min-width: 1024px) 420px, 70vw"
        className="absolute bottom-0 left-0 w-[78%] drop-shadow-2xl"
      />

      {/* floating revenue card */}
      <figure
        aria-label="Example revenue summary"
        className="absolute right-0 bottom-[12%] w-60 rotate-[-4deg] rounded-2xl border border-border bg-surface/95 p-4 shadow-2xl shadow-accent/15 backdrop-blur sm:w-64"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-2xl font-extrabold tracking-tight tabular-nums">$12,428</p>
            <p className="text-[11px] text-muted">
              Revenue <span className="font-semibold text-good">↑ 23%</span>
            </p>
          </div>
          <svg aria-hidden viewBox="0 0 80 32" className="h-8 w-20">
            <path d="M2 28 L14 22 L24 25 L36 15 L46 18 L58 8 L68 11 L78 3" fill="none" className="stroke-series-1" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <ul className="mt-3 flex flex-col gap-1.5 border-t border-border pt-3 text-xs">
          {ROWS.map((r) => (
            <li key={r.label} className="flex items-center gap-2">
              <span className={`size-1.5 rounded-full ${r.dot}`} />
              <span className="flex-1 text-muted">{r.label}</span>
              <span className="font-semibold tabular-nums">{r.value}</span>
              <span className="w-9 text-right text-[10px] font-semibold text-good">↑{r.delta}</span>
            </li>
          ))}
        </ul>
        <figcaption className="mt-2 text-right text-[9px] text-muted">Sample data</figcaption>
      </figure>
    </div>
  );
}
