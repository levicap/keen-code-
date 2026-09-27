import { cx } from "./ui";

// Stat tile: label · value · delta vs previous period. Direction color says
// whether the change is good, never color alone: the sign and arrow carry it.
export function Kpi({
  label,
  value,
  current,
  previous,
  upIsGood = true,
  selected,
  onClick,
}: {
  label: string;
  value: string | null;
  current: number | null;
  previous: number | null;
  upIsGood?: boolean;
  selected?: boolean;
  onClick?: () => void;
}) {
  let delta: number | null = null;
  if (current !== null && previous !== null && previous > 0) delta = (current - previous) / previous;
  const good = delta !== null && (delta > 0) === upIsGood;
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      onClick={onClick}
      aria-pressed={onClick ? selected : undefined}
      className={cx(
        "flex flex-col items-start gap-1 rounded-lg border bg-surface p-4 text-left",
        selected ? "border-accent" : "border-border",
        onClick && "hover:border-accent/60",
      )}
    >
      <span className="text-sm text-muted">{label}</span>
      <span className="text-2xl font-semibold tracking-tight">{value ?? "—"}</span>
      {value === null ? (
        <span className="text-xs text-muted">Not enough data</span>
      ) : !previous ? (
        <span className="text-xs text-muted">No data in previous period</span>
      ) : delta === null || Math.abs(delta) < 0.005 ? (
        <span className="text-xs text-muted">No change vs previous period</span>
      ) : (
        <span className={cx("text-xs font-medium", good ? "text-good" : "text-danger")}>
          {delta > 0 ? "▲" : "▼"} {Math.abs(delta * 100).toFixed(Math.abs(delta) < 0.1 ? 1 : 0)}%
          <span className="font-normal text-muted"> vs previous period</span>
        </span>
      )}
    </Tag>
  );
}
