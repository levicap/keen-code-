"use client";

import { Alert, Button, Card, Input, Select, Spinner, cx } from "@/components/ui";
import { useState } from "react";
import {
  fmtInt,
  fmtPct,
  useGoals,
  useJourneys,
  useStatsParams,
  type JourneyNode,
  type JourneyParams,
  type JourneyStep,
  type Matcher,
} from "@/lib/stats";
import { HowItWorks, Metric } from "./funnel-view";
import { KIND_COLOR, Sankey } from "./sankey";

const OUTCOMES: { value: JourneyParams["outcome"]; label: string }[] = [
  { value: "all", label: "All visits" },
  { value: "converted", label: "Converting" },
  { value: "not_converted", label: "Not converting" },
];

function describe(m: Matcher | null) {
  if (!m) return "the entry page";
  if (m.kind === "purchase") return "a purchase";
  return m.kind === "event" ? `the “${m.match}” event` : m.match;
}

export function JourneysView({
  siteId,
  params,
  setParams,
}: {
  siteId: string;
  params: JourneyParams;
  setParams: (p: JourneyParams) => void;
}) {
  const { query } = useStatsParams();
  const goals = useGoals(siteId).data ?? [];
  const j = useJourneys(siteId, query, params);
  const data = j.data;
  const set = (patch: Partial<JourneyParams>) => setParams({ ...params, ...patch });
  const goalName = goals.find((g) => g.id === params.goal)?.name;

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-end gap-3">
          <AnchorPicker value={params.anchor} onChange={(anchor) => set({ anchor, direction: anchor ? params.direction : "after" })} />
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">
            Show
            <Select
              value={params.direction}
              disabled={!params.anchor}
              onChange={(e) => set({ direction: e.target.value as JourneyParams["direction"] })}
              className="h-9 w-auto py-0 text-sm"
            >
              <option value="after">What happens next</option>
              <option value="before">What led here</option>
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">
            Steps
            <Select value={params.depth} onChange={(e) => set({ depth: Number(e.target.value) })} className="h-9 w-auto py-0 text-sm">
              {[2, 3, 4, 5].map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">
            Conversion goal
            <Select
              value={params.goal ?? ""}
              onChange={(e) => set({ goal: e.target.value || null, outcome: e.target.value ? params.outcome : "all" })}
              className="h-9 w-auto max-w-52 py-0 text-sm"
            >
              <option value="">None</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div role="radiogroup" aria-label="Visits to show" className="inline-flex max-w-full gap-0.5 overflow-x-auto rounded-[10px] bg-surface-2 p-[3px] text-[13px] font-medium">
            {OUTCOMES.map((o) => (
              <button
                key={o.value}
                role="radio"
                aria-checked={params.outcome === o.value}
                disabled={!params.goal && o.value !== "all"}
                title={!params.goal && o.value !== "all" ? "Choose a conversion goal first" : undefined}
                onClick={() => set({ outcome: o.value })}
                className={cx(
                  "h-8 shrink-0 rounded-lg px-2.5 whitespace-nowrap transition-colors disabled:opacity-40",
                  params.outcome === o.value ? "bg-surface text-text shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-text",
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
          {params.anchor && (
            <Button variant="ghost" onClick={() => set({ anchor: null, direction: "after" })}>
              ← Start from entry pages
            </Button>
          )}
        </div>
      </Card>

      {j.error && <Alert>{j.error.message}</Alert>}
      {!data && !j.error && <Spinner />}
      {data && (
        <div className={cx("flex flex-col gap-4 transition-opacity", j.isPlaceholderData && "opacity-60")}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Metric
              label="Visits"
              value={data.suppressed ? "—" : fmtInt(data.sessions)}
              hint={params.direction === "after" ? `reaching ${describe(params.anchor)}` : `that reached ${describe(params.anchor)}`}
            />
            <Metric
              label="Converted"
              value={data.converted === null ? "—" : fmtInt(data.converted)}
              hint={goalName ? `reached “${goalName}”` : "choose a goal"}
            />
            <Metric label="Conversion rate" value={data.rate === null ? "—" : fmtPct(data.rate)} hint="of these visits" />
            <Metric
              label="Top exit point"
              tone={data.exits[0] ? "warn" : undefined}
              value={data.exits[0] ? fmtPct(data.exits[0].share) : "—"}
              hint={data.exits[0] ? `left after ${data.exits[0].label}` : params.direction === "before" ? "shown for “what happens next”" : "Not enough data"}
            />
          </div>

          <Card className="p-5">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[15px] font-semibold">
                {params.direction === "after" ? "What visitors did next" : "What led visitors here"}
                <span className="font-normal text-muted"> · starting from {describe(params.anchor)}</span>
              </h2>
              <Legend />
            </div>
            {data.suppressed || data.nodes.length === 0 ? (
              <Empty suppressed={data.suppressed} />
            ) : (
              <>
                <Sankey
                  data={data}
                  total={data.sessions}
                  selectable={(n) => n.kind === "page" || n.kind === "event"}
                  onSelect={(n) => set({ anchor: nodeMatcher(n), direction: "after" })}
                />
                <p className="mt-2 text-xs text-muted">
                  Click a page or event to follow visitors from there.
                  {data.hidden > 0 && " Some rare steps are hidden to protect privacy."}
                </p>
              </>
            )}
          </Card>

          <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
            <Card className="p-5">
              <h3 className="mb-4 text-[15px] font-semibold">Most common paths</h3>
              {data.paths.length === 0 ? (
                <p className="text-sm text-muted">No path is shared by enough visits yet.</p>
              ) : (
                <ol className="flex flex-col gap-2">
                  {data.paths.map((p, i) => (
                    <li key={i} className="flex items-start gap-3 rounded-xl bg-surface-2/60 p-3">
                      <span className="mt-1.5 w-5 shrink-0 text-right text-xs text-muted tabular-nums">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <PathSteps steps={p.steps} />
                        <p className="mt-2 text-[13px] text-muted tabular-nums">
                          <strong className="font-semibold text-text">{fmtInt(p.sessions)}</strong> visits
                          {p.rate !== null && (
                            <>
                              {" · "}
                              <span className={p.rate > (data.rate ?? 0) ? "font-medium text-good" : undefined}>
                                {fmtPct(p.rate)} converted
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
            <Card className="p-5">
              <h3 className="mb-1 text-[15px] font-semibold">Where visitors leave</h3>
              <p className="mb-3 text-xs text-muted">Steps most often followed by leaving the site.</p>
              {data.exits.length === 0 ? (
                <p className="text-sm text-muted">
                  {params.direction === "before" ? "Switch to “What happens next” to see exits." : "No exit point is shared by enough visits yet."}
                </p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {data.exits.map((x) => (
                    <li key={x.label + x.column}>
                      <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                        <span className="truncate">{x.label}</span>
                        <span className="shrink-0 tabular-nums">
                          <span className="font-semibold">{fmtPct(x.share)}</span>
                          <span className="text-xs text-muted"> of {fmtInt(x.sessions)}</span>
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-surface-2">
                        <div className="h-2 rounded-full bg-warning" style={{ width: `${x.share * 100}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}

      <HowItWorks>
        Journeys are built from visits: the pages and events of each visit, in order, with reloads of the same page merged. Each
        column is one step {params.direction === "after" ? "after" : "before"} the starting point. A page, a link between two steps
        and a whole path each need at least the site’s privacy threshold of visits; smaller pages are grouped as “Other pages” or
        hidden. “Converting” visits reached the chosen goal at any point in the visit. Nothing here is linked to a person: no
        visitor timelines are stored or shown.
      </HowItWorks>
    </div>
  );
}

function nodeMatcher(n: JourneyNode): Matcher {
  if (n.kind === "event") return n.label === "Purchase" ? { kind: "purchase", match: "" } : { kind: "event", match: n.label };
  return { kind: "page", match: n.label };
}

function PathSteps({ steps }: { steps: JourneyStep[] }) {
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-sm">
      {steps.map((s, i) => (
        <span key={i} className="flex min-w-0 items-center gap-1.5">
          {i > 0 && (
            <span aria-hidden className="text-muted/70">
              →
            </span>
          )}
          {i > 0 && <span className="sr-only">then</span>}
          <span
            className={cx(
              "inline-flex h-7 max-w-56 items-center truncate rounded-[9px] px-2.5 text-[13px]",
              s.kind === "page" && "border border-border bg-surface font-medium",
              s.kind === "event" && "bg-series-2/12 font-medium text-text",
              (s.kind === "exit" || s.kind === "start" || s.kind === "other") && "text-muted italic",
            )}
          >
            {s.label}
          </span>
        </span>
      ))}
    </p>
  );
}

function Legend() {
  const items: [string, string][] = [
    ["Page", KIND_COLOR.page],
    ["Event", KIND_COLOR.event],
    ["Left / started", KIND_COLOR.exit],
  ];
  return (
    <ul className="flex gap-3 text-xs text-muted">
      {items.map(([label, color]) => (
        <li key={label} className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-sm" style={{ background: color }} />
          {label}
        </li>
      ))}
    </ul>
  );
}

function Empty({ suppressed }: { suppressed: boolean }) {
  return (
    <div className="flex flex-col items-center rounded-[14px] bg-surface-2/60 px-6 py-12 text-center">
      <p className="font-semibold">{suppressed ? "Not enough visits to show journeys" : "No journeys yet"}</p>
      <p className="mt-1 max-w-sm text-sm text-muted">
        {suppressed
          ? "Too few visits match these settings to show them without risking identifying someone. Try a longer date range or fewer filters."
          : "Once visitors browse the site, their most common paths appear here."}
      </p>
    </div>
  );
}

function AnchorPicker({ value, onChange }: { value: Matcher | null; onChange: (m: Matcher | null) => void }) {
  const [kind, setKind] = useState<"entry" | Matcher["kind"]>(value?.kind ?? "entry");
  const [text, setText] = useState(value?.kind === "purchase" ? "" : (value?.match ?? ""));
  const apply = (k: typeof kind, t: string) => {
    if (k === "entry") onChange(null);
    else if (k === "purchase") onChange({ kind: "purchase", match: "" });
    else if (t.trim()) onChange({ kind: k, match: t.trim() });
  };
  // Follow outside changes (clicking a node, "see journeys after this step").
  const key = value ? `${value.kind}:${value.match}` : "entry";
  const [seen, setSeen] = useState(key);
  if (seen !== key) {
    setSeen(key);
    setKind(value?.kind ?? "entry");
    setText(value?.kind === "purchase" ? "" : (value?.match ?? ""));
  }
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        apply(kind, text);
      }}
    >
      <label className="flex flex-col gap-1 text-xs font-medium text-muted">
        Start from
        <Select
          value={kind}
          onChange={(e) => {
            const k = e.target.value as typeof kind;
            setKind(k);
            if (k === "entry" || k === "purchase") apply(k, "");
          }}
          className="h-9 w-auto py-0 text-sm"
        >
          <option value="entry">Entry page</option>
          <option value="page">A page</option>
          <option value="event">An event</option>
          <option value="purchase">A purchase</option>
        </Select>
      </label>
      {(kind === "page" || kind === "event") && (
        <>
          <Input
            aria-label={kind === "page" ? "Page path" : "Event name"}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={kind === "page" ? "/pricing or /blog/*" : "Signup"}
            className="h-9 w-44"
          />
          <Button type="submit" variant="secondary">
            Go
          </Button>
        </>
      )}
    </form>
  );
}
