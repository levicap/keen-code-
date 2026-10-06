// The hero's dashboard preview: a still picture of the overview with sample
// numbers (the interactive demo further down is the real thing).

const KPIS = [
  { label: "Revenue", value: "$18,273", delta: "12.6%" },
  { label: "Visitors", value: "30.8K", delta: "6.7%" },
  { label: "Conversion rate", value: "2.2%", delta: "12.1%" },
  { label: "Avg. time on site", value: "1m 42s", delta: "0.9%" },
];

// 30 days of visitors, shaped like a real month (weekday peaks, weekend dips).
const BARS = [52, 61, 58, 66, 49, 34, 38, 63, 70, 64, 72, 55, 40, 42, 69, 75, 71, 80, 62, 45, 47, 74, 96, 78, 84, 66, 50, 53, 82, 88];

export function LandingHeroPreview() {
  return (
    <div className="relative">
      <div aria-hidden className="absolute -top-10 -right-6 size-72 rounded-full bg-accent/25 blur-3xl" />
      <div aria-hidden className="absolute -bottom-10 -left-8 size-56 rounded-full bg-sky-400/20 blur-3xl" />
      <figure
        aria-label="Keen Analytics dashboard with sample data"
        className="relative rounded-2xl border border-border bg-surface p-5 shadow-2xl shadow-accent/10"
      >
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-sm font-bold">
            <span className="flex size-6 items-center justify-center rounded-md bg-accent text-xs font-extrabold text-on-accent">K</span>
            Keen Analytics
          </span>
          <span className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-muted">Last 30 days</span>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {KPIS.map((k) => (
            <div key={k.label}>
              <dt className="text-[11px] text-muted">{k.label}</dt>
              <dd className="mt-0.5 text-lg font-extrabold tracking-tight tabular-nums">{k.value}</dd>
              <dd className="text-[11px] font-semibold text-good tabular-nums">↑ {k.delta}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 flex justify-end gap-4 text-[11px] text-muted">
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-series-1" />
            Visitors
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-good" />
            Revenue days
          </span>
        </div>
        <div aria-hidden className="mt-2 flex h-36 items-end gap-[3px] border-b border-border">
          {BARS.map((h, i) => (
            <span
              key={i}
              className={`flex-1 rounded-t-[3px] ${i % 4 === 2 ? "bg-good/80" : "bg-series-1/80"}`}
              style={{ height: `${h}%` }}
            />
          ))}
        </div>
        <figcaption className="mt-2 text-right text-[10px] text-muted">Sample data</figcaption>
      </figure>
    </div>
  );
}
