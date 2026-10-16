"use client";

import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Field, Input, Select, Spinner, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { useSubmit } from "@/lib/forms";
import {
  FUNNEL_WINDOWS,
  fmtInt,
  fmtPct,
  useFunnelStats,
  useStatsParams,
  type Funnel,
  type FunnelStep,
  type Matcher,
} from "@/lib/stats";

export const windowLabel = (s: number) => FUNNEL_WINDOWS.find((w) => w.seconds === s)?.label ?? `${Math.round(s / 3600)} hours`;

export function Metric({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "warn" }) {
  return (
    <Card className="p-5">
      <p className="text-[13px] font-medium text-muted">{label}</p>
      <p className={cx("mt-1.5 text-[26px] leading-none font-bold tracking-[-0.02em] tabular-nums", tone === "warn" && "text-warning")}>{value}</p>
      {hint && <p className="mt-2 truncate text-xs text-muted">{hint}</p>}
    </Card>
  );
}

// largestDrop is the step transition that loses the biggest share of visitors.
function largestDrop(steps: FunnelStep[]) {
  let best: { i: number; lost: number; share: number } | null = null;
  for (let i = 1; i < steps.length; i++) {
    const prev = steps[i - 1].visitors;
    const cur = steps[i].visitors;
    if (prev === null || cur === null || prev === 0) continue;
    const share = 1 - cur / prev;
    if (!best || share > best.share) best = { i, lost: prev - cur, share };
  }
  return best;
}

export function FunnelView({
  siteId,
  funnel,
  canEdit,
  onDeleted,
  onExplore,
}: {
  siteId: string;
  funnel: Funnel;
  canEdit: boolean;
  onDeleted: () => void;
  onExplore: (m: Matcher) => void;
}) {
  const { query } = useStatsParams();
  const stats = useFunnelStats(siteId, funnel.id, query);
  const qc = useQueryClient();
  const del = useSubmit();
  const [active, setActive] = useState<number | null>(null);
  const steps = stats.data?.steps ?? [];
  const entered = steps[0]?.visitors ?? null;
  const last = steps[steps.length - 1];
  const drop = largestDrop(steps);

  return (
    <div className={cx("flex flex-col gap-4 transition-opacity", stats.isPlaceholderData && "opacity-60")}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Entered the funnel" value={entered === null ? "—" : fmtInt(entered)} hint="visitors at step 1" />
        <Metric label="Converted" value={last?.visitors == null ? "—" : fmtInt(last.visitors)} hint={`reached “${last?.name ?? ""}”`} />
        <Metric
          label="Overall conversion"
          value={last?.rate == null ? "—" : fmtPct(last.rate)}
          hint={`within ${windowLabel(funnel.window_seconds)}`}
        />
        <Metric
          label="Largest drop-off"
          tone={drop ? "warn" : undefined}
          value={drop ? fmtPct(drop.share) : "—"}
          hint={drop ? `${steps[drop.i - 1].name} → ${steps[drop.i].name}` : "Not enough data"}
        />
      </div>

      <Card className="p-5 sm:p-[22px]">
        <div className="mb-[18px] flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="text-[17px] font-bold">{funnel.name}</h2>
              <span className="text-sm text-muted">
                Overall conversion{" "}
                <strong className="font-semibold text-text tabular-nums">{last?.rate == null ? "—" : fmtPct(last.rate)}</strong> · within{" "}
                <strong className="font-semibold text-text">{windowLabel(funnel.window_seconds)}</strong>
              </span>
            </div>
            <p className="mt-1 text-[13px] text-muted">
              Visitors who completed each step in order, within {windowLabel(funnel.window_seconds)} of the first step. Select a step
              for details.
            </p>
          </div>
          {canEdit && (
            <Button
              variant="ghost"
              className="h-9 hover:text-danger"
              loading={del.pending}
              onClick={() =>
                del.run(async () => {
                  await api("DELETE", `/api/v1/sites/${siteId}/funnels/${funnel.id}`);
                  await qc.invalidateQueries({ queryKey: ["funnels", siteId] });
                  onDeleted();
                })
              }
            >
              Delete
            </Button>
          )}
        </div>
        {stats.error && <Alert>{stats.error.message}</Alert>}
        {!stats.data && !stats.error && <Spinner />}
        {steps.length > 0 && (
          <div className="-mx-1 overflow-x-auto px-1 pb-1">
            <ol className="grid items-end gap-3.5" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(130px, 1fr))` }}>
              {steps.map((s, i) => {
                const height = s.visitors !== null && entered ? (s.visitors / entered) * 100 : 0;
                const isDrop = drop?.i === i;
                const selected = active === i;
                return (
                  <li key={i} className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setActive(selected ? null : i)}
                      aria-expanded={selected}
                      className={cx(
                        "flex w-full flex-col gap-2.5 rounded-[14px] p-1.5 text-left transition-colors",
                        selected ? "bg-accent-soft ring-1 ring-accent/40" : "hover:bg-surface-2/60",
                      )}
                    >
                      <div className="relative flex h-[220px] items-end overflow-hidden rounded-xl bg-surface-2/60 sm:h-[260px]">
                        <div
                          className="w-full rounded-t-xl bg-series-1 transition-[height] duration-500"
                          style={{ height: `${Math.max(height, s.visitors ? 0.5 : 0)}%` }}
                        />
                        <span className="absolute top-2.5 left-2.5 rounded-md bg-surface/90 px-1.5 text-[20px] font-bold tabular-nums">
                          {s.rate === null ? "—" : fmtPct(s.rate)}
                        </span>
                      </div>
                      <div className="px-1">
                        <p className="text-xs text-muted tabular-nums">Step {i + 1}</p>
                        <p className="mt-0.5 truncate text-[14.5px] font-semibold" title={s.name}>
                          {s.name}
                        </p>
                        <p className="mt-0.5 text-[13px] text-muted tabular-nums">
                          {s.visitors === null ? "Not enough data" : `${fmtInt(s.visitors)} visitors`}
                        </p>
                        {i === 0 ? (
                          <p className="mt-1.5 text-[12.5px] font-medium text-muted">Entry step</p>
                        ) : s.step_rate === null ? (
                          <p className="mt-1.5 text-[12.5px] text-muted">Not enough data</p>
                        ) : (
                          <>
                            <p className="mt-1.5 text-[12.5px] font-semibold text-danger tabular-nums">
                              −{fmtPct(1 - s.step_rate)} dropped off
                            </p>
                            <p className="text-[12px] text-muted tabular-nums">{fmtPct(s.step_rate)} continued</p>
                            {isDrop && (
                              <span className="mt-1.5 inline-block rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning">
                                Largest drop-off
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
        {active !== null && steps[active] && (
          <StepDetail
            step={steps[active]}
            prev={active > 0 ? steps[active - 1] : null}
            next={steps[active + 1] ?? null}
            onExplore={() => onExplore(funnel.steps[active])}
          />
        )}
      </Card>

      <HowItWorks>
        A visitor enters the funnel when they reach step 1. They count for a later step only if they reach it after the previous one,
        within {windowLabel(funnel.window_seconds)} of step 1; other pages in between don’t matter. Percentages are of visitors who
        entered. Steps reached by fewer visitors than the site’s privacy threshold show “Not enough data”. Without first-party
        storage, a visitor’s anonymous ID changes every day, so windows longer than a day can’t join visits across days. Filters
        select whole visits (for example mobile visits from Google); a page filter is ignored here.
      </HowItWorks>
    </div>
  );
}

function StepDetail({
  step,
  prev,
  next,
  onExplore,
}: {
  step: FunnelStep;
  prev: FunnelStep | null;
  next: FunnelStep | null;
  onExplore: () => void;
}) {
  const lostBefore = prev?.visitors != null && step.visitors != null ? prev.visitors - step.visitors : null;
  const lostAfter = next?.visitors != null && step.visitors != null ? step.visitors - next.visitors : null;
  return (
    <div className="mt-4 grid gap-3 rounded-[14px] bg-surface-2/60 p-4 text-sm sm:grid-cols-[1fr_auto] sm:items-center">
      <p className="font-semibold text-text sm:col-span-2">{step.name}</p>
      <ul className="flex flex-col gap-1 text-muted">
        {lostBefore !== null && prev && (
          <li>
            <span className="font-semibold text-text tabular-nums">{fmtInt(lostBefore)}</span> visitors reached “{prev.name}” but
            not this step.
          </li>
        )}
        {lostAfter !== null && next ? (
          <li>
            <span className="font-semibold text-text tabular-nums">{fmtInt(lostAfter)}</span> visitors stopped here instead of going on
            to “{next.name}”.
          </li>
        ) : (
          !next && <li>This is the conversion step.</li>
        )}
        {step.visitors === null && <li>Too few visitors reached this step to show details.</li>}
      </ul>
      <Button variant="secondary" onClick={onExplore}>
        See journeys after this step →
      </Button>
    </div>
  );
}

export function HowItWorks({ children }: { children: ReactNode }) {
  return (
    <details className="rounded-[18px] border border-border bg-surface px-5 py-4 text-sm">
      <summary className="cursor-pointer font-semibold">How this is calculated</summary>
      <p className="mt-2 leading-relaxed text-muted">{children}</p>
    </details>
  );
}

type DraftStep = Matcher & { name: string };

export function CreateFunnel({ siteId, onDone, onCancel }: { siteId: string; onDone: (id: string) => void; onCancel: () => void }) {
  const qc = useQueryClient();
  const { pending, error, fields, run } = useSubmit();
  const [name, setName] = useState("");
  const [windowSeconds, setWindowSeconds] = useState(86400);
  const [steps, setSteps] = useState<DraftStep[]>([
    { name: "Pricing", kind: "page", match: "/pricing" },
    { name: "Purchase", kind: "purchase", match: "" },
  ]);
  const update = (i: number, patch: Partial<DraftStep>) => setSteps(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  return (
    <Card className="p-5 sm:p-6">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const f = await api<Funnel>("POST", `/api/v1/sites/${siteId}/funnels`, { name, steps, window_seconds: windowSeconds });
            await qc.invalidateQueries({ queryKey: ["funnels", siteId] });
            onDone(f.id);
          });
        }}
      >
        <div>
          <h2 className="text-[17px] font-bold">New funnel</h2>
          <p className="mt-1 text-[13px] text-muted">Up to 8 steps, counted in order.</p>
        </div>
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
          <Field label="Name" htmlFor="funnel-name" error={fields.name}>
            <Input id="funnel-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Checkout" />
          </Field>
          <Field label="Conversion window" htmlFor="funnel-window" error={fields.window_seconds}>
            <Select id="funnel-window" value={windowSeconds} onChange={(e) => setWindowSeconds(Number(e.target.value))}>
              {FUNNEL_WINDOWS.map((w) => (
                <option key={w.seconds} value={w.seconds}>
                  {w.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {fields.steps && <Alert>{fields.steps}</Alert>}
        <ol className="flex flex-col gap-3">
          {steps.map((s, i) => (
            <li
              key={i}
              className="grid grid-cols-[auto_1fr] items-end gap-2 rounded-[14px] bg-surface-2/60 p-3 sm:grid-cols-[auto_1fr_8rem_1fr_auto]"
            >
              <span className="mb-2.5 inline-flex size-6 items-center justify-center rounded-full bg-surface text-xs font-semibold text-muted tabular-nums">
                {i + 1}
              </span>
              <Field label="Step name" htmlFor={`step-${i}-name`} error={fields[`steps.${i}.name`]}>
                <Input id={`step-${i}-name`} value={s.name} onChange={(e) => update(i, { name: e.target.value })} />
              </Field>
              <Field label="Type" htmlFor={`step-${i}-kind`}>
                <Select id={`step-${i}-kind`} value={s.kind} onChange={(e) => update(i, { kind: e.target.value as Matcher["kind"] })}>
                  <option value="page">Page</option>
                  <option value="event">Event</option>
                  <option value="purchase">Purchase</option>
                </Select>
              </Field>
              <Field label={s.kind === "event" ? "Event name" : "Path"} htmlFor={`step-${i}-match`} error={fields[`steps.${i}.match`]}>
                <Input
                  id={`step-${i}-match`}
                  disabled={s.kind === "purchase"}
                  placeholder={s.kind === "purchase" ? "Stripe payment" : s.kind === "page" ? "/pricing or /blog/*" : "Signup"}
                  value={s.kind === "purchase" ? "" : s.match}
                  onChange={(e) => update(i, { match: e.target.value })}
                />
              </Field>
              <Button
                type="button"
                variant="ghost"
                aria-label={`Remove step ${i + 1}`}
                disabled={steps.length <= 2}
                onClick={() => setSteps(steps.filter((_, j) => j !== i))}
              >
                <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </Button>
            </li>
          ))}
        </ol>
        <p className="text-xs text-muted">Pages match exactly, or end with * to match a section (/blog/*). Events are names sent with keen.track.</p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={steps.length >= 8}
            onClick={() => setSteps([...steps, { name: "", kind: "page", match: "" }])}
          >
            Add step
          </Button>
          <Button type="submit" loading={pending}>
            Create funnel
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
