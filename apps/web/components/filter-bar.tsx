"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Select, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { COMPARISON_PRESETS, comparisonPreset, validComparisonRange, type ComparisonPreset } from "@/lib/comparison";
import { useSite } from "@/lib/queries";
import {
  DIMENSIONS,
  FILTER_DIMENSIONS,
  FILTER_GROUPS,
  MAX_FILTERS,
  OPS,
  WEEKDAYS,
  describeFilter,
  segmentsKey,
  useBreakdown,
  goalsQuery,
  queryString,
  useSegments,
  useStatsParams,
  type CompareMode,
  type ComparisonRange,
  type Filter,
  type FilterDim,
  type Op,
} from "@/lib/stats";

// Dimensions whose values the builder can suggest from the site's breakdowns
// (which are already privacy-thresholded).
const SUGGESTABLE = new Set<FilterDim>([...(Object.keys(DIMENSIONS) as FilterDim[]), "entry_page", "exit_page"]);

// FilterControls is the filter row of a stats page: the active filters as
// chips, a builder for new ones, saved segments and the comparison period.
// On public dashboards (shared) segments and goal filters are left out.
export function FilterControls({ siteId, shared = false, compare = true, timezone }: { siteId: string; shared?: boolean; compare?: boolean; timezone?: string }) {
  const p = useStatsParams();
  const site = useSite(!shared && compare && !timezone ? siteId : "");
  const [editing, setEditing] = useState<Filter | "new" | null>(null);
  const goals = useQuery({ ...goalsQuery(siteId), enabled: !shared && p.filters.some((f) => f.dim === "goal") });
  const goalName = (id: string) => goals.data?.find((g) => g.id === id)?.name;

  return (
    <>
      {p.filters.map((f) => {
        const d = describeFilter(f, goalName);
        return (
          <span
            key={`${f.dim}.${f.op}`}
            className="inline-flex h-8 items-center gap-1 rounded-[9px] border border-accent/25 bg-accent-soft pr-1 pl-3 text-[13px]"
          >
            <button
              type="button"
              onClick={() => setEditing(f)}
              className="flex max-w-64 items-center gap-1 truncate"
              title="Edit filter"
            >
              <span className="text-muted">{d.label}</span>
              <span className="text-muted italic">{d.op}</span>
              <span className="truncate font-semibold">{d.value}</span>
            </button>
            <button
              onClick={() => p.removeFilter(f)}
              className="rounded px-1 text-muted hover:bg-surface hover:text-text"
              aria-label={`Remove ${d.label} filter`}
            >
              ✕
            </button>
          </span>
        );
      })}
      <Popover
        open={editing !== null}
        onClose={() => setEditing(null)}
        trigger={
          <button
            type="button"
            disabled={p.filters.length >= MAX_FILTERS}
            aria-expanded={editing !== null}
            onClick={() => setEditing(editing ? null : "new")}
            className="inline-flex h-8 items-center gap-1 rounded-[9px] border border-dashed border-muted/40 bg-surface px-3 text-[13px] font-medium text-muted hover:text-text disabled:opacity-40"
          >
            <span aria-hidden>+</span> Filter
          </button>
        }
      >
        {editing !== null && (
          <FilterBuilder
            key={editing === "new" ? "new" : `${editing.dim}.${editing.op}`}
            siteId={siteId}
            shared={shared}
            initial={editing === "new" ? null : editing}
            onApply={(f) => {
              p.setFilter(f, editing === "new" ? undefined : editing);
              setEditing(null);
            }}
            onCancel={() => setEditing(null)}
          />
        )}
      </Popover>
      {!shared && <SegmentsMenu siteId={siteId} />}
      {p.filters.length > 0 && <button type="button" onClick={() => p.setFilters([])} className="h-8 px-2 text-xs font-medium text-muted hover:text-text">Clear filters</button>}
      {compare && <CompareSelect timezone={timezone ?? site.data?.timezone} value={p.compare} primaryRange={p.primaryRange} range={p.comparisonRange} onApply={p.setComparisonPeriods} onRemove={() => p.setCompare("")} />}
    </>
  );
}

export function CompareSelect({ value, primaryRange, range, timezone, onApply, onRemove }: {
  value: CompareMode;
  timezone?: string;
  primaryRange?: ComparisonRange;
  range?: ComparisonRange;
  onApply: (primary: ComparisonRange, comparison: ComparisonRange) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [primary, setPrimary] = useState<ComparisonRange>({ from: "", to: "" });
  const [comparison, setComparison] = useState<ComparisonRange>({ from: "", to: "" });
  const [preset, setPreset] = useState<ComparisonPreset | "custom">("custom");
  const label = value === "custom" && range ? `vs ${range.from} – ${range.to}` : value === "previous" ? "Previous period" : value === "year" ? "Same period last year" : "Compare periods";
  const valid = validComparisonRange(primary) && validComparisonRange(comparison);
  const invalid = [primary, comparison].some((r) => r.from && r.to && !validComparisonRange(r));
  return (
    <Popover open={open} onClose={() => setOpen(false)} trigger={
      <button type="button" aria-label="Compare periods" aria-expanded={open}
        onClick={() => {
          setPrimary(primaryRange ?? { from: "", to: "" }); setComparison(range ?? { from: "", to: "" });
          const selected = timezone && COMPARISON_PRESETS.find((p) => {
            const ranges = comparisonPreset(p.value, timezone);
            return primaryRange?.from === ranges.primary.from && primaryRange.to === ranges.primary.to && range?.from === ranges.comparison.from && range.to === ranges.comparison.to;
          });
          setPreset(selected ? selected.value : "custom"); setOpen(!open);
        }}
        className={cx("inline-flex h-8 items-center gap-2 rounded-xl border bg-surface px-3 text-xs font-medium shadow-sm", value ? "border-accent/50" : "border-border")}>
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5 text-muted"><path d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        {label}
      </button>
    }>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (valid) { onApply(primary, comparison); setOpen(false); } }}>
        <h2 className="text-sm font-semibold">Compare two periods</h2>
        <p className="text-xs text-muted">Choose both date ranges. Dates are inclusive in this site’s timezone. The same filters apply to both.</p>
        <label className="text-xs font-medium">Quick comparison
          <Select aria-label="Comparison preset" value={preset} disabled={!timezone} className="mt-1 h-10 w-full text-sm" onChange={(e) => {
            const selected = e.target.value as ComparisonPreset | "custom";
            setPreset(selected);
            if (selected !== "custom" && timezone) {
              const ranges = comparisonPreset(selected, timezone);
              setPrimary(ranges.primary); setComparison(ranges.comparison);
            }
          }}>
            <option value="custom">Custom dates</option>
            {COMPARISON_PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </Select>
        </label>
        {preset === "month" && <p className="text-xs text-muted">This month runs through today; last month is the full calendar month.</p>}
        {(preset === "7d" || preset === "30d") && <p className="text-xs text-muted">Period A includes today. Period B is the immediately preceding, non-overlapping range.</p>}
        <PeriodFields label="Period A" range={primary} onChange={(r) => { setPreset("custom"); setPrimary(r); }} />
        <PeriodFields label="Period B" range={comparison} onChange={(r) => { setPreset("custom"); setComparison(r); }} />
        {invalid && <p role="alert" className="text-xs text-danger">Each period needs valid dates, with the end on or after the start and no more than 400 days apart.</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {value && <Button type="button" variant="secondary" className="mr-auto h-8" onClick={() => { onRemove(); setOpen(false); }}>Remove comparison</Button>}
          <Button type="button" variant="secondary" className="h-8" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" className="h-8" disabled={!valid}>Apply comparison</Button>
        </div>
      </form>
    </Popover>
  );
}

function PeriodFields({ label, range, onChange }: { label: string; range: ComparisonRange; onChange: (range: ComparisonRange) => void }) {
  return <fieldset className="grid min-w-0 grid-cols-2 gap-2 rounded-xl border border-border p-3">
    <legend className="px-1 text-xs font-semibold">{label}</legend>
    <label className="min-w-0 text-xs font-medium">From
      <input aria-label={`${label} start date`} type="date" required value={range.from} max={range.to || undefined} onChange={(e) => onChange({ ...range, from: e.target.value })} className="mt-1 h-10 w-full min-w-0 rounded-lg border border-border bg-surface px-2 text-sm" />
    </label>
    <label className="min-w-0 text-xs font-medium">To
      <input aria-label={`${label} end date`} type="date" required value={range.to} min={range.from || undefined} onChange={(e) => onChange({ ...range, to: e.target.value })} className="mt-1 h-10 w-full min-w-0 rounded-lg border border-border bg-surface px-2 text-sm" />
    </label>
  </fieldset>;
}

// Popover anchors a panel under its trigger and closes on outside clicks and Escape.
function Popover({ trigger, open, onClose, children }: { trigger: ReactNode; open: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open, onClose]);
  return (
    <div ref={ref} className="relative">
      {trigger}
      {open && (
        <div className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[min(22rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-border bg-surface p-4 shadow-xl sm:absolute sm:top-full sm:right-0 sm:left-auto sm:mt-2 sm:max-h-[60vh] sm:translate-x-0 sm:translate-y-0">
          {children}
        </div>
      )}
    </div>
  );
}

// FilterBuilder edits one filter: dimension, operator and values.
function FilterBuilder({
  siteId,
  shared,
  initial,
  onApply,
  onCancel,
}: {
  siteId: string;
  shared: boolean;
  initial: Filter | null;
  onApply: (f: Filter) => void;
  onCancel: () => void;
}) {
  const params = useStatsParams();
  const [dim, setDim] = useState<FilterDim>(initial?.dim ?? "source");
  const [op, setOp] = useState<Op>(initial?.op ?? "is");
  const [values, setValues] = useState<string[]>(initial?.values ?? []);
  const [text, setText] = useState("");
  const exact = op === "is" || op === "is_not";
  const suggestionQuery = queryString(params.period, params.filters.filter((f) => f.dim !== dim), params.compare, params.comparisonRange, params.primaryRange);
  const suggest = useBreakdown(siteId, dim, suggestionQuery, 25, SUGGESTABLE.has(dim) && dim !== "goal");
  const goals = useQuery({ ...goalsQuery(siteId), enabled: !shared && dim === "goal" });
  const suggestions = useMemo(
    () => (suggest.data?.rows ?? []).map((r) => r.value).filter((v) => !values.includes(v)),
    [suggest.data, values],
  );

  const changeDim = (d: FilterDim) => {
    setDim(d);
    setValues([]);
    setText("");
    if (d === "goal" || d === "hour_of_day" || d === "weekday") setOp((o) => (o === "is_not" ? o : "is"));
  };
  const valueLabel = (v: string) => describeFilter({ dim, op: "is", values: [v] }).value;
  const resolveValue = (v: string) => exact ? suggestions.find((s) => s.toLowerCase() === v.toLowerCase() || valueLabel(s).toLowerCase() === v.toLowerCase()) ?? v : v;
  const add = (v: string) => {
    const t = resolveValue(v.trim());
    if ((t || exact) && !values.includes(t)) setValues([...values, t]);
    setText("");
  };
  const toggle = (v: string) => setValues(values.includes(v) ? values.filter((x) => x !== v) : [...values, v]);
  const typed = resolveValue(text.trim());
  const pending = text.trim() && !values.includes(typed) ? [...values, typed] : values;
  const ops = dim === "goal" || dim === "hour_of_day" || dim === "weekday" ? OPS.filter((o) => o.value === "is" || o.value === "is_not") : OPS;
  const groups = FILTER_GROUPS.map((g) => ({ ...g, dims: g.dims.filter((d) => !(shared && d === "goal")) }));

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending.length) onApply({ dim, op, values: pending });
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <Select aria-label="Dimension" value={dim} onChange={(e) => changeDim(e.target.value as FilterDim)} className="h-9 py-0 text-sm">
          {groups.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.dims.map((d) => (
                <option key={d} value={d}>
                  {FILTER_DIMENSIONS[d]}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
        <Select aria-label="Operator" value={op} onChange={(e) => setOp(e.target.value as Op)} className="h-9 py-0 text-sm">
          {ops.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </div>

      {dim === "goal" ? (
        <div className="flex max-h-48 flex-col gap-1 overflow-y-auto">
          {(goals.data ?? []).length === 0 && <p className="text-xs text-muted">No goals yet. Create one under Funnels.</p>}
          {(goals.data ?? []).map((g) => (
            <label key={g.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={values.includes(g.id)} onChange={() => toggle(g.id)} />
              {g.name}
            </label>
          ))}
        </div>
      ) : dim === "weekday" ? (
        <div className="grid grid-cols-4 gap-1">
          {WEEKDAYS.map((w, i) => (
            <Chip key={w} on={values.includes(String(i + 1))} onClick={() => toggle(String(i + 1))}>
              {w.slice(0, 3)}
            </Chip>
          ))}
        </div>
      ) : dim === "hour_of_day" ? (
        <div className="grid grid-cols-6 gap-1">
          {Array.from({ length: 24 }, (_, h) => (
            <Chip key={h} on={values.includes(String(h))} onClick={() => toggle(String(h))}>
              {String(h).padStart(2, "0")}
            </Chip>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {values.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {values.map((v) => (
                <span key={v} className="inline-flex items-center gap-1 rounded-lg bg-surface-2 px-2 py-0.5 text-xs">
                  {valueLabel(v)}
                  <button type="button" onClick={() => toggle(v)} aria-label={`Remove ${valueLabel(v)}`} className="text-muted hover:text-text">
                    ✕
                  </button>
                </span>
              ))}
            </div>
          )}
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && text.trim()) {
                e.preventDefault();
                add(text);
              }
            }}
            placeholder={dim === "event" ? "Event name, e.g. Signup" : exact ? "Type or pick a value" : "Text to match"}
            className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-accent"
            aria-label="Value"
          />
          {suggestions.length > 0 && (
            <div className="flex max-h-40 flex-col overflow-y-auto rounded-lg border border-border">
              {suggestions
                .filter((v) => !text || v.toLowerCase().includes(text.toLowerCase()) || valueLabel(v).toLowerCase().includes(text.toLowerCase()))
                .slice(0, 12)
                .map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => add(v)}
                    className="truncate px-3 py-1.5 text-left text-sm hover:bg-surface-2"
                  >
                    {valueLabel(v)}
                  </button>
                ))}
            </div>
          )}
          {SUGGESTABLE.has(dim) && suggest.isPending && <p className="text-xs text-muted">Loading filter values…</p>}
          {SUGGESTABLE.has(dim) && suggest.error && <p role="alert" className="text-xs text-danger">Couldn’t load suggestions: {suggest.error.message}</p>}
          <p className="text-[11px] text-muted">Press Enter to add several values: visits matching any of them count.</p>
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" className="h-8" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" className="h-8" disabled={pending.length === 0}>
          Apply
        </Button>
      </div>
    </form>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cx(
        "rounded-lg border px-1.5 py-1 text-xs tabular-nums",
        on ? "border-accent bg-accent-soft font-semibold" : "border-border text-muted hover:text-text",
      )}
    >
      {children}
    </button>
  );
}

// SegmentsMenu applies saved segments and saves the current filters as one.
function SegmentsMenu({ siteId }: { siteId: string }) {
  const p = useStatsParams();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const qc = useQueryClient();
  const segments = useSegments(siteId, open);
  const save = useMutation({
    mutationFn: () => api("POST", `/api/v1/sites/${siteId}/segments`, { name, filters: p.filters }),
    onSuccess: () => {
      setName("");
      setError("");
      qc.invalidateQueries({ queryKey: segmentsKey(siteId) });
    },
    onError: (e: Error) => setError(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api("DELETE", `/api/v1/sites/${siteId}/segments/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: segmentsKey(siteId) }),
    onError: (e: Error) => setError(e.message),
  });

  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      trigger={
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-medium shadow-sm"
          aria-expanded={open}
        >
          Segments
          <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-3 text-muted">
            <path d="M19 9l-7 7-7-7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col">
          {segments.isPending && <p className="text-xs text-muted">Loading…</p>}
          {segments.data?.length === 0 && <p className="text-xs text-muted">No saved segments yet.</p>}
          {segments.data?.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2">
              <button
                type="button"
                className="min-w-0 flex-1 text-left"
                onClick={() => {
                  p.setFilters(s.filters);
                  setOpen(false);
                }}
              >
                <div className="truncate text-sm font-medium">{s.name}</div>
                <div className="truncate text-[11px] text-muted">
                  {s.filters.map((f) => Object.values(describeFilter(f)).join(" ")).join(" · ")}
                </div>
              </button>
              <button
                type="button"
                onClick={() => remove.mutate(s.id)}
                className="rounded px-1 text-xs text-muted hover:text-danger"
                aria-label={`Delete segment ${s.name}`}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
        {p.filters.length > 0 && (
          <form
            className="flex gap-2 border-t border-border pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) save.mutate();
            }}
          >
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Save current filters as…"
              maxLength={60}
              className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-surface px-2.5 text-sm outline-none focus:border-accent"
              aria-label="Segment name"
            />
            <Button type="submit" className="h-8" loading={save.isPending} disabled={!name.trim()}>
              Save
            </Button>
          </form>
        )}
        {error && <p className="text-xs text-danger">{error}</p>}
      </div>
    </Popover>
  );
}
