"use client";

import Link from "next/link";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Spinner, cx } from "@/components/ui";
import { useSite } from "@/lib/queries";
import {
  countryName,
  fmtInt,
  fmtMoney,
  fmtPct,
  useBreakdown,
  useOverview,
  usePages,
  useRevenue,
  useRevenueBreakdown,
  useRevenueConnected,
  useTimeseries,
} from "@/lib/stats";

// Keen Wrapped: the month or year in review as a story of shareable cards.
// Every card is an SVG with fixed colours and fonts, so it can be saved as a
// PNG exactly as shown. Numbers are the dashboard's own site-wide totals.

type Span = "month" | "year";
const W = 1080;
const H = 1350;
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const THEMES: [string, string][] = [
  ["#312e81", "#5048e5"],
  ["#0f3d3a", "#0f8f80"],
  ["#4a1d0c", "#c2410c"],
  ["#1e1b4b", "#7c3aed"],
  ["#082f49", "#0284c7"],
  ["#3f1d38", "#be185d"],
  ["#14281d", "#15803d"],
  ["#111827", "#5048e5"],
];

function Card({ i, kicker, children }: { i: number; kicker: string; children: ReactNode }) {
  const [a, b] = THEMES[i % THEMES.length];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} xmlns="http://www.w3.org/2000/svg" className="h-full w-full" fontFamily={FONT}>
      <defs>
        <linearGradient id={`bg${i}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={a} />
          <stop offset="1" stopColor={b} />
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#bg${i})`} />
      <circle cx={W - 120} cy={160} r={260} fill="#ffffff" opacity="0.06" />
      <circle cx={120} cy={H - 140} r={200} fill="#ffffff" opacity="0.05" />
      <text x={90} y={150} fill="#ffffff" opacity="0.75" fontSize="40" fontWeight="600" letterSpacing="4">
        {kicker.toUpperCase()}
      </text>
      {children}
      <text x={90} y={H - 90} fill="#ffffff" opacity="0.7" fontSize="34" fontWeight="600">
        Keen Analytics
      </text>
      <text x={W - 90} y={H - 90} fill="#ffffff" opacity="0.55" fontSize="30" textAnchor="end">
        getkeen.cc
      </text>
    </svg>
  );
}

// wrap splits text into lines of at most max characters, at word breaks
// (SVG text doesn't wrap by itself). A single overlong word is cut.
function wrap(text: string, max: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (next.length <= max) line = next;
    else {
      if (line) lines.push(line);
      line = word.length > max ? word.slice(0, max - 1) + "…" : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// Big number + caption lines, the layout most cards share. Captions wrap to
// stay inside the card: the first at 56px (about 30 characters a line), the
// rest at 44px (about 38).
function Headline({ big, lines, size = 190 }: { big: string; lines: string[]; size?: number }) {
  const rows = lines.flatMap((l, i) => wrap(l, i === 0 ? 30 : 38).map((t) => ({ t, first: i === 0 })));
  return (
    <>
      <text x={90} y={640} fill="#ffffff" fontSize={size} fontWeight="800" letterSpacing="-4">
        {big}
      </text>
      {rows.map((r, i) => (
        <text key={i} x={90} y={760 + i * 66} fill="#ffffff" opacity={r.first ? 0.95 : 0.7} fontSize={r.first ? 56 : 44} fontWeight={r.first ? 700 : 500}>
          {r.t}
        </text>
      ))}
    </>
  );
}

function List({ y, rows }: { y: number; rows: [string, string][] }) {
  return (
    <>
      {rows.map(([label, value], i) => (
        <g key={label}>
          <text x={90} y={y + i * 90} fill="#ffffff" fontSize="48" fontWeight="600">
            {i + 1}. {label.length > 26 ? label.slice(0, 25) + "…" : label}
          </text>
          <text x={W - 90} y={y + i * 90} fill="#ffffff" opacity="0.8" fontSize="44" textAnchor="end">
            {value}
          </text>
        </g>
      ))}
    </>
  );
}

// Saves an SVG card as a PNG (or shares it where the browser supports it).
async function cardToPng(svg: SVGSVGElement): Promise<Blob> {
  const xml = new XMLSerializer().serializeToString(svg);
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  canvas.getContext("2d")!.drawImage(img, 0, 0, W, H);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("export failed"))), "image/png"));
}

function Wrapped() {
  const { siteId } = useParams<{ siteId: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const span: Span = params.get("span") === "year" ? "year" : "month";
  const q = span === "year" ? "period=12m" : "period=30d";
  const site = useSite(siteId).data;
  const overview = useOverview(siteId, q);
  const series = useTimeseries(siteId, `${q}&interval=day`);
  const sources = useBreakdown(siteId, "source", q, 5);
  const countries = useBreakdown(siteId, "country", q, 100);
  const pages = usePages(siteId, q, 3);
  const { connected } = useRevenueConnected(siteId);
  const revenue = useRevenue(siteId, q, connected);
  const revSources = useRevenueBreakdown(siteId, "source", q, 25, connected);
  const [i, setI] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);

  const cards = useMemo(() => {
    const cur = overview.data?.current;
    const prev = overview.data?.previous;
    if (!cur || !series.data || !sources.data || !countries.data || !pages.data || !site) return null;
    const out: { kicker: string; body: ReactNode }[] = [];
    const label = span === "year" ? "Your year" : "Your month";
    const range = span === "year" ? "The last 12 months" : "The last 30 days";
    out.push({
      kicker: `${label} in review`,
      body: <Headline big={site.name.length > 14 ? site.name.slice(0, 13) + "…" : site.name} size={120} lines={[range, "Let’s look back."]} />,
    });
    if (cur.visitors != null) {
      const change = prev?.visitors ? cur.visitors / prev.visitors - 1 : null;
      out.push({
        kicker: "Visitors",
        body: (
          <Headline
            big={fmtInt(cur.visitors)}
            lines={[
              "people visited",
              change == null ? "Your first stretch measured with Keen." : `${change >= 0 ? "▲" : "▼"} ${fmtPct(Math.abs(change))} vs the period before`,
            ]}
          />
        ),
      });
    }
    const best = series.data.points.reduce<{ t: number; v: number } | null>(
      (b, p) => (p.visitors != null && (!b || p.visitors > b.v) ? { t: p.t, v: p.visitors } : b),
      null,
    );
    if (best && best.v > 0) {
      const d = new Date(best.t * 1000).toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric", timeZone: site.timezone });
      out.push({ kicker: "Your best day", body: <Headline big={fmtInt(best.v)} size={170} lines={[`visitors on ${d}`, "Remember what you did that day?"]} /> });
    }
    const src = sources.data.rows.filter((r) => r.value);
    if (!sources.data.suppressed && src.length) {
      const total = cur.visitors || src.reduce((a, r) => a + r.visitors, 0);
      out.push({
        kicker: "Where they came from",
        body: (
          <>
            <Headline big={src[0].value.length > 12 ? src[0].value.slice(0, 11) + "…" : src[0].value} size={150} lines={[`brought ${fmtPct(src[0].visitors / total)} of your visitors`]} />
            <List y={980} rows={src.slice(1, 4).map((r) => [r.value, fmtInt(r.visitors)])} />
          </>
        ),
      });
    }
    const cs = countries.data.rows.filter((r) => r.value);
    if (!countries.data.suppressed && cs.length) {
      const n = cs.length + (countries.data.other_groups ?? 0);
      out.push({
        kicker: "Around the world",
        body: (
          <>
            <Headline big={fmtInt(n)} lines={[n === 1 ? "country" : "countries"]} />
            <List y={940} rows={cs.slice(0, 3).map((r) => [countryName(r.value), fmtInt(r.visitors)])} />
          </>
        ),
      });
    }
    const pg = pages.data.rows.filter((r) => r.value);
    if (!pages.data.suppressed && pg.length) {
      out.push({
        kicker: "Most read",
        body: <Headline big={pg[0].value.length > 16 ? pg[0].value.slice(0, 15) + "…" : pg[0].value} size={110} lines={[`${fmtInt(pg[0].visitors)} visitors read it`, "Your crowd favourite."]} />,
      });
    }
    const rev = revenue.data?.current;
    if (connected && rev?.revenue) {
      const rows = (revSources.data?.rows ?? []).filter((r) => r.visitors >= 20);
      const top = rows.sort((a, b) => b.revenue / b.visitors - a.revenue / a.visitors)[0];
      out.push({
        kicker: "Money made",
        body: (
          <Headline
            big={fmtMoney(rev.revenue, revenue.data!.currency, true)}
            lines={[
              "in revenue",
              top ? `${top.value || "Direct"} earned the most per visitor: ${fmtMoney(Math.round(top.revenue / top.visitors), revenue.data!.currency)}` : "",
            ].filter(Boolean)}
          />
        ),
      });
    }
    out.push({
      kicker: "That’s a wrap",
      body: (
        <>
          <Headline big="Thank you" size={150} lines={[`${label} with ${site.name}`, "Measured without tracking anyone."]} />
        </>
      ),
    });
    return out;
  }, [overview.data, series.data, sources.data, countries.data, pages.data, site, span, connected, revenue.data, revSources.data]);

  const count = cards?.length ?? 0;
  const go = useCallback((d: number) => setI((x) => Math.max(0, Math.min(count - 1, x + d))), [count]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  // Share where the browser can share images (phones mostly); download always.
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    const probe = new File([new Blob()], "x.png", { type: "image/png" });
    const t = setTimeout(() => setCanShare(!!navigator.canShare?.({ files: [probe] })), 0);
    return () => clearTimeout(t);
  }, []);
  const save = async (mode: "download" | "share") => {
    const svg = stage.current?.querySelector("svg");
    if (!svg) return;
    setBusy(true);
    try {
      const blob = await cardToPng(svg);
      const name = `keen-wrapped-${span}-${i + 1}.png`;
      if (mode === "share") {
        await navigator.share({ files: [new File([blob], name, { type: "image/png" })], title: "My Keen Wrapped" });
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }
    } catch {
      // Cancelled share sheet or blocked download: nothing to do.
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 pb-24">
      <div className="flex w-full items-center justify-between gap-3">
        <Link href={`/app/sites/${siteId}`} className="text-sm text-muted hover:text-text">
          ← Overview
        </Link>
        <div role="radiogroup" aria-label="Period" className="flex rounded-xl border border-border bg-surface-2/60 p-0.5 text-xs font-medium">
          {(["month", "year"] as const).map((s) => (
            <button
              key={s}
              role="radio"
              aria-checked={span === s}
              onClick={() => {
                setI(0);
                router.replace(`/app/sites/${siteId}/wrapped?span=${s}`);
              }}
              className={cx("rounded-lg px-3 py-1", span === s ? "bg-surface shadow-sm ring-1 ring-border" : "text-muted hover:text-text")}
            >
              {s === "month" ? "Month" : "Year"}
            </button>
          ))}
        </div>
      </div>

      {!cards ? (
        <div className="flex aspect-[4/5] w-full items-center justify-center rounded-3xl border border-border bg-surface">
          <Spinner label="Putting your story together" />
        </div>
      ) : (
        <>
          {/* Progress segments, like a story. */}
          <div className="flex w-full gap-1.5" aria-hidden>
            {cards.map((_, k) => (
              <span key={k} className={cx("h-1 flex-1 rounded-full", k <= i ? "bg-accent" : "bg-border")} />
            ))}
          </div>
          <div ref={stage} className="relative aspect-[4/5] w-full overflow-hidden rounded-3xl shadow-2xl" aria-live="polite">
            <Card i={i} kicker={cards[i].kicker}>
              {cards[i].body}
            </Card>
            {/* Tap left or right half to move, like a story. */}
            <button type="button" aria-label="Previous card" onClick={() => go(-1)} className="absolute inset-y-0 left-0 w-1/3" />
            <button type="button" aria-label="Next card" onClick={() => go(1)} className="absolute inset-y-0 right-0 w-2/3" />
          </div>
          <div className="flex w-full items-center justify-between gap-3">
            <span className="text-xs text-muted tabular-nums">
              {i + 1} / {count}
            </span>
            <div className="flex gap-2">
              {canShare && (
                <Button variant="secondary" onClick={() => save("share")} disabled={busy}>
                  Share
                </Button>
              )}
              <Button onClick={() => save("download")} loading={busy}>
                Download card
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function WrappedPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Wrapped />
    </Suspense>
  );
}
