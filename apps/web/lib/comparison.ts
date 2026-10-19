export type CompareMode = "" | "previous" | "year" | "custom";
export type ComparisonRange = { from: string; to: string };

export const COMPARISON_PRESETS = [
  { value: "month", label: "This month vs last month" },
  { value: "7d", label: "Last 7 days vs previous 7 days" },
  { value: "30d", label: "Last 30 days vs previous 30 days" },
  { value: "yesterday", label: "Yesterday vs day before" },
] as const;
export type ComparisonPreset = typeof COMPARISON_PRESETS[number]["value"];

export function comparisonPreset(preset: ComparisonPreset, timezone: string, now = new Date()): { primary: ComparisonRange; comparison: ComparisonRange } {
  const parts = new Intl.DateTimeFormat("en", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const today = new Date(Date.UTC(part("year"), part("month") - 1, part("day")));
  const day = (offset: number) => new Date(today.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
  if (preset === "month") {
    const year = today.getUTCFullYear(), month = today.getUTCMonth();
    const date = (monthOffset: number, date: number) => new Date(Date.UTC(year, month + monthOffset, date)).toISOString().slice(0, 10);
    return { primary: { from: date(0, 1), to: day(0) }, comparison: { from: date(-1, 1), to: date(0, 0) } };
  }
  if (preset === "yesterday") return { primary: { from: day(-1), to: day(-1) }, comparison: { from: day(-2), to: day(-2) } };
  const days = preset === "7d" ? 7 : 30;
  return { primary: { from: day(1 - days), to: day(0) }, comparison: { from: day(1 - 2 * days), to: day(-days) } };
}

// Align by bucket position, retaining the full longer period. Missing dates
// stay undefined, distinct from privacy-suppressed null values or real zeroes.
export function alignPeriodPoints<T>(primary: readonly T[], comparison: readonly T[]) {
  return Array.from({ length: Math.max(primary.length, comparison.length) }, (_, i) => ({ primary: primary[i], comparison: comparison[i] }));
}

export function periodBucketLabel(interval: string, i: number): string {
  const unit = ({ hour: "Hour", day: "Day", week: "Week", month: "Month" } as Record<string, string>)[interval] ?? "Day";
  return `${unit} ${i + 1}`;
}

export function comparisonQuery(query: string, range?: ComparisonRange): string {
  const params = new URLSearchParams(query);
  writeComparison(params, "");
  if (range) writePrimaryRange(params, range);
  return params.toString();
}

export function validComparisonRange(range: ComparisonRange): boolean {
  const date = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
    const ms = Date.parse(`${value}T00:00:00Z`);
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value ? ms : NaN;
  };
  const from = date(range.from), to = date(range.to);
  return Number.isFinite(from) && Number.isFinite(to) && to >= from && to - from <= 400 * 86_400_000;
}

export function readComparison(params: Pick<URLSearchParams, "get">): { mode: CompareMode; range?: ComparisonRange } {
  const mode = params.get("compare");
  if (mode === "previous" || mode === "year") return { mode };
  const range = { from: params.get("compare_from") ?? "", to: params.get("compare_to") ?? "" };
  return mode === "custom" && validComparisonRange(range) ? { mode, range } : { mode: "" };
}

export function readPrimaryRange(params: Pick<URLSearchParams, "get">): ComparisonRange | undefined {
  const range = { from: params.get("from") ?? "", to: params.get("to") ?? "" };
  return params.get("period") === "custom" && validComparisonRange(range) ? range : undefined;
}

export function writePrimaryRange(params: URLSearchParams, range: ComparisonRange): void {
  if (!validComparisonRange(range)) return;
  params.set("period", "custom");
  params.set("from", range.from);
  params.set("to", range.to);
}

// Both ranges change together; an incomplete form must never apply half a comparison.
export function writePeriodComparison(params: URLSearchParams, primary: ComparisonRange, comparison: ComparisonRange): void {
  if (!validComparisonRange(primary) || !validComparisonRange(comparison)) return;
  writePrimaryRange(params, primary);
  writeComparison(params, "custom", comparison);
  params.delete("interval");
}

// Update the comparison atomically, preserving the main period and every filter.
export function writeComparison(params: URLSearchParams, mode: CompareMode, range?: ComparisonRange): void {
  params.delete("compare");
  params.delete("compare_from");
  params.delete("compare_to");
  if (!mode || (mode === "custom" && (!range || !validComparisonRange(range)))) return;
  params.set("compare", mode);
  if (mode === "custom" && range) {
    params.set("compare_from", range.from);
    params.set("compare_to", range.to);
  }
}

export function comparisonLabel(info?: { mode: string; from: string; to: string }): string {
  if (info?.mode === "custom") return `${info.from} – ${info.to}`;
  return info?.mode === "year" ? "Same period last year" : "Previous period";
}
