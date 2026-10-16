import Image from "next/image";
import mascot from "@/public/mascot/kee-k.webp";

// The hero's illustration: Kee, the mascot, in front of the Earth (with
// visitor arcs), and a floating revenue card. The card's figures are an
// example, not real data. On phones the card sits below the mascot instead of
// over it.

const ROWS = [
  { label: "Visitors", value: "8,392", delta: "16%", dot: "bg-series-1" },
  { label: "Conversion rate", value: "3.7%", delta: "46%", dot: "bg-good" },
  { label: "MRR", value: "$12,428", delta: "23%", dot: "bg-warning" },
];

export function LandingHeroPreview() {
  return (
    <div className="relative mx-auto w-full max-w-md sm:max-w-xl">
      <div className="relative aspect-[1.15] w-full">
        <div aria-hidden className="absolute top-0 right-0 size-[70%] rounded-full bg-accent/25 blur-[60px]" />
        {/* eslint-disable-next-line @next/next/no-img-element -- a static vector, no optimisation needed */}
        <img
          src="/mascot/earth.svg"
          alt=""
          width={400}
          height={400}
          className="absolute -top-[4%] -right-[4%] w-[66%] drop-shadow-[0_24px_40px_rgba(40,30,140,0.35)]"
        />
        <Image
          src={mascot}
          alt="Kee, the Keen Analytics mascot, holding a laptop and giving a thumbs up"
          priority
          sizes="(min-width: 1024px) 440px, 80vw"
          className="absolute bottom-0 left-0 w-[78%] drop-shadow-[0_24px_30px_rgba(20,30,120,0.3)]"
        />
      </div>

      {/* floating revenue card */}
      <figure
        aria-label="Example revenue summary"
        className="relative z-10 mx-auto -mt-8 w-[250px] rotate-[-3deg] rounded-[18px] border border-border bg-surface p-4 shadow-[0_24px_50px_-16px_rgba(80,72,229,0.35)] sm:absolute sm:right-0 sm:bottom-[8%] sm:mt-0"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-2xl font-extrabold tracking-[-0.02em] tabular-nums">$12,428</p>
            <p className="text-[11.5px] text-muted">
              Revenue <span className="font-bold text-good">↑ 23%</span>
            </p>
          </div>
          <svg aria-hidden viewBox="0 0 80 32" className="h-8 w-20">
            <path
              d="M2 28 L14 22 L24 25 L36 15 L46 18 L58 8 L68 11 L78 3"
              fill="none"
              className="stroke-series-1"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <ul className="mt-3 flex flex-col gap-1.5 border-t border-border/70 pt-2.5 text-xs">
          {ROWS.map((r) => (
            <li key={r.label} className="flex items-center gap-2">
              <span className={`size-1.5 rounded-full ${r.dot}`} />
              <span className="flex-1 text-muted">{r.label}</span>
              <span className="font-bold tabular-nums">{r.value}</span>
              <span className="w-9 text-right text-[10.5px] font-bold text-good">↑{r.delta}</span>
            </li>
          ))}
        </ul>
        <figcaption className="mt-1.5 text-right text-[9.5px] text-muted">Sample data</figcaption>
      </figure>
    </div>
  );
}
