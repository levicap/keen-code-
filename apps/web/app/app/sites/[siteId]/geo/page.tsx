"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { FilterPicker } from "@/components/conversions/filter-picker";
import { Metric } from "@/components/conversions/funnel-view";
import { loadCentroids, type Centroids } from "@/components/globe/globe";
import { LAYER_STYLE, VIEWS, type Flow, type Layer, type Point } from "@/components/geo/flow-map";
import { StatsToolbar } from "@/components/stats-toolbar";
import { Alert, Card, Select, Spinner, cx } from "@/components/ui";
import { useSite } from "@/lib/queries";
import { countryName, fmtInt, fmtMoney, fmtPct, useGeoFlows, useGoals, useStatsParams, type GeoFlows } from "@/lib/stats";
import { Flag } from "@/components/flag";

const FlowMap = dynamic(() => import("@/components/geo/flow-map"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center">
      <Spinner label="Loading map" />
    </div>
  ),
});

type MetricKey = "visitors" | "conversions" | "rate";
const METRICS: { key: MetricKey; label: string }[] = [
  { key: "visitors", label: "Visitors" },
  { key: "conversions", label: "Conversions" },
  { key: "rate", label: "Conversion rate" },
];
const MAX_SOURCES = 6;

export default function GeoPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Geo />
    </Suspense>
  );
}

function Geo() {
  const { siteId } = useParams<{ siteId: string }>();
  const { query } = useStatsParams();
  const site = useSite(siteId).data;
  const goals = useGoals(siteId).data ?? [];
  const [layers, setLayers] = useState<Record<Layer, boolean>>({ places: true, payments: true, sources: false });
  const [metric, setMetric] = useState<MetricKey>("visitors");
  const [region, setRegion] = useState(false);
  const [goal, setGoal] = useState<string | null>(null);
  const [min, setMin] = useState(0);
  const [top, setTop] = useState(10);
  const [direction, setDirection] = useState<"incoming" | "outgoing">("incoming");
  const [focus, setFocus] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState({ name: "World", n: 0 });
  const [centroids, setCentroids] = useState<Centroids | null>(null);
  useEffect(() => {
    loadCentroids().then(setCentroids);
  }, []);

  const q = useGeoFlows(siteId, query, { region, goal, min });
  const data = q.data;
  const goalName = goals.find((g) => g.id === goal)?.name ?? "Purchase";
  const built = useMemo(
    () => (data && centroids ? buildFlows(data, centroids, { layers, metric, top, focus, direction }) : null),
    [data, centroids, layers, metric, top, focus, direction],
  );
  const hidden = data ? data.hidden.places + data.hidden.payments + data.hidden.sources : 0;
  const empty = data && (data.suppressed || (data.places.length === 0 && data.payments.length === 0 && data.sources.length === 0));

  return (
    <>
      <StatsToolbar />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Geography</h1>
          <p className="text-sm text-muted">Aggregate traffic by country or region: patterns, never individual routes.</p>
        </div>
        <FilterPicker siteId={siteId} />
      </div>

      {q.error && <Alert>{q.error.message}</Alert>}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Metric label="Visitors" value={data?.visitors == null ? "—" : fmtInt(data.visitors)} />
        <Metric label="Conversions" value={data?.conversions == null ? "—" : fmtInt(data.conversions)} hint={goalName} />
        <Metric label="Conversion rate" value={data?.rate == null ? "—" : fmtPct(data.rate)} />
        <Metric label="Active regions" value={data ? fmtInt(data.places.length) : "—"} hint={region ? "regions" : "countries"} />
        <Metric label="Significant flows" value={built ? fmtInt(built.significant) : "—"} hint={`≥ ${data?.threshold ?? "k"} each`} />
      </div>

      <Card className="mb-4 flex flex-col gap-3 p-3">
        <div className="flex flex-wrap items-center gap-2">
          {(Object.keys(LAYER_STYLE) as Layer[]).map((l) => (
            <button
              key={l}
              aria-pressed={layers[l]}
              onClick={() => setLayers({ ...layers, [l]: !layers[l] })}
              className={cx(
                "flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                layers[l] ? "border-border bg-surface-2 text-text" : "border-transparent text-muted hover:text-text",
              )}
            >
              <svg aria-hidden width="22" height="8">
                <line
                  x1="1"
                  y1="4"
                  x2="21"
                  y2="4"
                  stroke={LAYER_STYLE[l].color}
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray={LAYER_STYLE[l].dash}
                  opacity={layers[l] ? 1 : 0.35}
                />
              </svg>
              {LAYER_STYLE[l].label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Segmented value={metric} onChange={setMetric} options={METRICS.map((m) => ({ value: m.key, label: m.label }))} />
          <Segmented
            value={region ? "region" : "country"}
            onChange={(v) => setRegion(v === "region")}
            options={[
              { value: "country", label: "Country" },
              { value: "region", label: "Region" },
            ]}
          />
          <Segmented
            value={direction}
            onChange={setDirection}
            disabled={!focus}
            title={focus ? undefined : "Select a country to see its incoming or outgoing flows"}
            options={[
              { value: "incoming", label: "Incoming" },
              { value: "outgoing", label: "Outgoing" },
            ]}
          />
          <Picker label="Top" value={top} onChange={setTop} options={[5, 10, 25].map((n) => ({ value: n, label: `Top ${n}` }))} />
          <Picker
            label="Minimum"
            value={min}
            onChange={setMin}
            options={[0, 10, 25, 50, 100].map((n) => ({ value: n, label: n === 0 ? "Min: privacy default" : `Min: ${n}` }))}
          />
          <Picker
            label="Conversion"
            value={goal ?? ""}
            onChange={(v) => setGoal(v || null)}
            options={[{ value: "", label: "Conversion: purchase" }, ...goals.map((g) => ({ value: g.id, label: `Conversion: ${g.name}` }))]}
          />
          <Picker
            label="View"
            value={view.name}
            onChange={(v) => setView({ name: v, n: view.n + 1 })}
            options={Object.keys(VIEWS).map((v) => ({ value: v, label: v }))}
          />
          {(focus || selected || view.name !== "World") && (
            <button
              onClick={() => (setFocus(null), setSelected(null), setView({ name: "World", n: view.n + 1 }))}
              className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-accent hover:bg-accent/10"
            >
              Reset map
            </button>
          )}
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-[1fr_20rem]">
        <Card className={cx("relative h-[34rem] overflow-hidden p-0 transition-opacity", q.isPlaceholderData && "opacity-70")}>
          {!data || !built ? (
            <div className="flex h-full items-center justify-center">
              <Spinner />
            </div>
          ) : (
            <FlowMap
              flows={built.flows}
              points={built.points}
              sources={built.sources}
              hubLabel={site?.domains[0] ?? site?.name ?? "Your site"}
              focus={focus}
              onFocus={(c) => (setFocus(c), setSelected(null))}
              selected={selected}
              onSelect={setSelected}
              view={view}
            />
          )}
          {empty && (
            <div className="absolute inset-0 flex items-center justify-center bg-surface/70 backdrop-blur-sm">
              <div className="max-w-sm text-center">
                <p className="font-semibold">Not enough aggregated traffic yet.</p>
                <p className="mt-1 text-sm text-muted">
                  Geographic flows appear when there is sufficient traffic to provide meaningful and privacy-safe insights.
                </p>
              </div>
            </div>
          )}
        </Card>

        <aside className="flex flex-col gap-4">
          {focus && data && built ? (
            <FocusPanel code={focus} data={data} built={built} onClose={() => setFocus(null)} onSelect={setSelected} selected={selected} />
          ) : (
            <Card className="p-4">
              <h2 className="mb-3 text-sm font-semibold">Top traffic routes</h2>
              {!built || built.top.length === 0 ? (
                <p className="text-sm text-muted">No route has enough traffic yet.</p>
              ) : (
                <RouteList routes={built.top} selected={selected} onSelect={setSelected} />
              )}
            </Card>
          )}
          {hidden > 0 && (
            <p className="rounded-xl border border-border bg-surface-2/50 p-3 text-xs leading-relaxed text-muted">
              <span className="font-semibold text-text">Some geographic flows are hidden to protect visitor privacy.</span> There isn’t
              enough aggregated traffic to display them safely (fewer than {data?.threshold} visitors or customers each).
            </p>
          )}
          <details className="rounded-xl border border-border bg-surface px-4 py-3 text-xs leading-relaxed text-muted">
            <summary className="cursor-pointer text-sm font-medium text-text">How this is calculated</summary>
            <p className="mt-2">
              <b>Visitors → your site</b>: unique visitors per country (or region), drawn from its centre to your site.{" "}
              <b>Visit country → payment country</b>: paying customers grouped by the country of their first visit and the country of
              their payment (billing country, else card country). <b>Traffic source → country</b>: visitors per source and country.
            </p>
            <p className="mt-2">
              Positions are country or region centres, never a visitor’s location. Every flow needs at least {data?.threshold ?? "k"}{" "}
              visitors or customers; conversion counts need the site’s privacy threshold too. A flow is a group sharing two
              attributes; it never follows a person. Payment routes need Stripe and count only payments in {data?.currency}.
            </p>
          </details>
        </aside>
      </div>
    </>
  );
}

type Route = { id: string; layer: Layer; title: string; value: string; share?: string };

type Built = {
  flows: Flow[];
  points: Point[];
  sources: string[];
  top: Route[];
  significant: number;
  byCountry: Map<string, { visitors: number; conversions: number | null }>;
};

function place(c: Centroids, country: string, region?: string) {
  const r = region ? c.regions[region] : undefined;
  const p = r ?? c.countries[country];
  return p ? { lng: p[0], lat: p[1] } : null;
}

function buildFlows(
  d: GeoFlows,
  c: Centroids,
  o: { layers: Record<Layer, boolean>; metric: MetricKey; top: number; focus: string | null; direction: "incoming" | "outgoing" },
): Built {
  const flows: Flow[] = [];
  const top: Route[] = [];
  const name = (code: string) => countryName(code);
  const placeName = (country: string, region?: string) =>
    region ? `${c.regions[region]?.[2] ?? region}, ${name(country)}` : name(country);
  const metricValue = (v: number, conv: number | null, rate: number | null) =>
    o.metric === "visitors" ? v : o.metric === "conversions" ? conv : rate;
  const metricText = (v: number, conv: number | null, rate: number | null) => [
    `${fmtInt(v)} visitors`,
    conv === null ? "Conversions: not enough data" : `${fmtInt(conv)} conversions${rate !== null ? ` · ${fmtPct(rate)}` : ""}`,
  ];

  const byCountry = new Map<string, { visitors: number; conversions: number | null }>();
  for (const p of d.places) {
    const cur = byCountry.get(p.country) ?? { visitors: 0, conversions: 0 };
    cur.visitors += p.visitors;
    cur.conversions = cur.conversions === null || p.conversions === null ? null : cur.conversions + p.conversions;
    byCountry.set(p.country, cur);
  }

  let significant = 0;
  if (o.layers.places) {
    const rows = d.places
      .filter((p) => !o.focus || p.country === o.focus)
      .map((p) => ({ p, v: metricValue(p.visitors, p.conversions, p.rate) }))
      .filter((x): x is { p: (typeof d.places)[number]; v: number } => x.v !== null && x.v > 0)
      .sort((a, b) => b.v - a.v);
    significant += rows.length;
    for (const { p, v } of rows.slice(0, o.top)) {
      const at = place(c, p.country, p.region);
      if (!at) continue;
      const id = `places:${p.country}/${p.region ?? ""}`;
      const title = `${placeName(p.country, p.region)} → your site`;
      flows.push({ id, layer: "places", from: { kind: "geo", ...at }, to: { kind: "hub" }, value: v, countries: [p.country], title, lines: metricText(p.visitors, p.conversions, p.rate) });
      top.push({ id, layer: "places", title, value: o.metric === "rate" ? fmtPct(v) : `${fmtInt(v)} ${o.metric}` });
    }
  }

  if (o.layers.payments) {
    const rows = d.payments.filter((r) => !o.focus || (o.direction === "incoming" ? r.to === o.focus : r.from === o.focus));
    significant += rows.length;
    for (const r of rows.slice(0, o.top)) {
      const a = place(c, r.from);
      const b = place(c, r.to);
      if (!a || !b) continue;
      const id = `payments:${r.from}>${r.to}`;
      const title = r.from === r.to ? `${name(r.from)}: visited and paid there` : `${name(r.from)} → ${name(r.to)} (payment)`;
      flows.push({
        id,
        layer: "payments",
        from: { kind: "geo", ...a },
        to: { kind: "geo", ...b },
        value: r.customers,
        countries: [r.from, r.to],
        title,
        lines: [`${fmtInt(r.customers)} customers · ${fmtInt(r.payments)} payments`, `${fmtMoney(r.revenue, d.currency)} revenue`],
      });
      top.push({ id, layer: "payments", title, value: `${fmtInt(r.customers)} customers` });
    }
  }

  let sources: string[] = [];
  if (o.layers.sources) {
    const rows = d.sources
      .filter((r) => !o.focus || r.country === o.focus)
      .map((r) => ({ r, v: metricValue(r.visitors, r.conversions, r.rate) }))
      .filter((x): x is { r: (typeof d.sources)[number]; v: number } => x.v !== null && x.v > 0)
      .sort((a, b) => b.v - a.v);
    significant += rows.length;
    const totals = new Map<string, number>();
    for (const { r, v } of rows) totals.set(r.source, (totals.get(r.source) ?? 0) + v);
    sources = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_SOURCES).map(([s]) => s);
    for (const { r, v } of rows.filter((x) => sources.includes(x.r.source)).slice(0, o.top)) {
      const b = place(c, r.country);
      if (!b) continue;
      const id = `sources:${r.source}>${r.country}`;
      const title = `${r.source} → ${name(r.country)}`;
      flows.push({ id, layer: "sources", from: { kind: "source", index: sources.indexOf(r.source) }, to: { kind: "geo", ...b }, value: v, countries: [r.country], title, lines: metricText(r.visitors, r.conversions, r.rate) });
      top.push({ id, layer: "sources", title, value: o.metric === "rate" ? fmtPct(v) : `${fmtInt(v)} ${o.metric}` });
    }
  }

  const points: Point[] = [];
  for (const [code, v] of byCountry) {
    const at = place(c, code);
    if (!at) continue;
    const rate = v.conversions !== null && v.visitors ? v.conversions / v.visitors : null;
    points.push({ id: code, country: code, ...at, value: v.visitors, title: name(code), lines: metricText(v.visitors, v.conversions, rate) });
  }
  return { flows, points, sources, top: top.slice(0, 12), significant, byCountry };
}

function RouteList({ routes, selected, onSelect }: { routes: Route[]; selected: string | null; onSelect: (id: string | null) => void }) {
  return (
    <ol className="flex flex-col gap-0.5">
      {routes.map((r, i) => (
        <li key={r.id}>
          <button
            onClick={() => onSelect(selected === r.id ? null : r.id)}
            className={cx(
              "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm",
              selected === r.id ? "bg-accent/10" : "hover:bg-surface-2",
            )}
          >
            <span className="w-4 shrink-0 text-right text-xs text-muted tabular-nums">{i + 1}</span>
            <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: LAYER_STYLE[r.layer].color }} />
            <span className="min-w-0 flex-1 truncate">{r.title}</span>
            <span className="shrink-0 text-xs font-semibold tabular-nums">{r.value}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function FocusPanel({
  code,
  data,
  built,
  onClose,
  onSelect,
  selected,
}: {
  code: string;
  data: GeoFlows;
  built: Built;
  onClose: () => void;
  onSelect: (id: string | null) => void;
  selected: string | null;
}) {
  const totals = built.byCountry.get(code);
  const rate = totals && totals.conversions !== null && totals.visitors ? totals.conversions / totals.visitors : null;
  const incoming = [
    ...data.payments.filter((r) => r.to === code && r.from !== code).map((r) => ({ id: `payments:${r.from}>${r.to}`, layer: "payments" as const, title: `${countryName(r.from)} → ${countryName(code)}`, value: `${fmtInt(r.customers)} customers` })),
    ...data.sources.filter((r) => r.country === code).slice(0, 5).map((r) => ({ id: `sources:${r.source}>${r.country}`, layer: "sources" as const, title: `${r.source} → ${countryName(code)}`, value: `${fmtInt(r.visitors)} visitors` })),
  ];
  const outgoing = [
    ...(totals ? [{ id: `places:${code}/`, layer: "places" as const, title: `${countryName(code)} → your site`, value: `${fmtInt(totals.visitors)} visitors` }] : []),
    ...data.payments.filter((r) => r.from === code).map((r) => ({ id: `payments:${r.from}>${r.to}`, layer: "payments" as const, title: `${countryName(code)} → ${countryName(r.to)}`, value: `${fmtInt(r.customers)} customers` })),
  ];
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-start justify-between">
        <h2 className="text-lg font-bold tracking-tight">
          <span aria-hidden className="mr-1.5">
            <Flag code={code} />
          </span>
          {countryName(code)}
        </h2>
        <button onClick={onClose} aria-label="Close" className="rounded-lg px-2 text-muted hover:bg-surface-2 hover:text-text">
          ×
        </button>
      </div>
      <dl className="mb-4 grid grid-cols-3 gap-2 text-center">
        {[
          ["Visitors", totals ? fmtInt(totals.visitors) : "—"],
          ["Conversions", totals?.conversions == null ? "—" : fmtInt(totals.conversions)],
          ["Rate", rate === null ? "—" : fmtPct(rate)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg bg-surface-2/60 p-2">
            <dt className="text-[11px] text-muted">{k}</dt>
            <dd className="font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <h3 className="mb-1 text-xs font-semibold tracking-wide text-muted uppercase">Incoming</h3>
      {incoming.length ? <RouteList routes={incoming} selected={selected} onSelect={onSelect} /> : <p className="mb-2 text-sm text-muted">None with enough traffic.</p>}
      <h3 className="mt-3 mb-1 text-xs font-semibold tracking-wide text-muted uppercase">Outgoing</h3>
      {outgoing.length ? <RouteList routes={outgoing} selected={selected} onSelect={onSelect} /> : <p className="text-sm text-muted">None with enough traffic.</p>}
    </Card>
  );
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
  disabled,
  title,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  disabled?: boolean;
  title?: string;
}) {
  return (
    <div role="radiogroup" title={title} className={cx("inline-flex rounded-lg bg-surface-2 p-0.5 text-xs font-semibold", disabled && "opacity-45")}>
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={cx("rounded-md px-2.5 py-1.5", value === o.value ? "bg-surface text-text shadow-sm" : "text-muted hover:text-text")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Picker<T extends string | number>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <Select
      aria-label={label}
      value={value}
      onChange={(e) => onChange((typeof value === "number" ? Number(e.target.value) : e.target.value) as T)}
      className="h-8 w-auto py-0 text-xs"
    >
      {options.map((o) => (
        <option key={String(o.value)} value={o.value}>
          {o.label}
        </option>
      ))}
    </Select>
  );
}
