"use client";

import type { ReactNode } from "react";
import { fmtInt, type Breakdown } from "@/lib/stats";
import { DimIcon, type IconDim } from "./dim-icon";
import { cx } from "./ui";

type BaseRow = { value: string; visitors: number };

// BarList shows a ranked breakdown as rows with a proportional bar behind the
// label. It renders suppressed groups honestly: an "Other" row for combined
// small groups, or "Not enough data" when everything is below the threshold.
export function BarList<R extends BaseRow>({
  data,
  valueLabel = "Visitors",
  renderLabel,
  onSelect,
  emptyText = "No data for this period.",
  icon,
}: {
  data: Breakdown<R>;
  valueLabel?: string;
  renderLabel?: (row: R) => ReactNode;
  onSelect?: (row: R) => void;
  emptyText?: string;
  /** Show a small mark (browser, OS, source…) before each value. */
  icon?: IconDim;
}) {
  if (data.suppressed) return <NotEnoughData />;
  const rows = data.rows;
  if (rows.length === 0 && !data.other) return <p className="py-6 text-center text-sm text-muted">{emptyText}</p>;
  const max = Math.max(1, ...rows.map((r) => r.visitors), data.other?.visitors ?? 0);

  return (
    // A list, not a table: each row is one button (name and count), which
    // reads naturally with a screen reader. The column titles are visual.
    <div className="text-sm">
      <div aria-hidden className="mb-1 flex justify-between px-2 text-xs text-muted">
        <span>Name</span>
        <span>{valueLabel}</span>
      </div>
      <ul aria-label={`Breakdown by ${valueLabel.toLowerCase()}`}>
      {rows.map((r) => (
        <Bar
          key={r.value}
          label={
            icon ? (
              <span className="flex min-w-0 items-center gap-2">
                <DimIcon dim={icon} value={r.value} />
                <span className="truncate">{renderLabel ? renderLabel(r) : r.value || "(none)"}</span>
              </span>
            ) : renderLabel ? (
              renderLabel(r)
            ) : (
              r.value || "(none)"
            )
          }
          value={r.visitors}
          width={r.visitors / max}
          onClick={onSelect ? () => onSelect(r) : undefined}
        />
      ))}
      {data.other && (
        <Bar
          label={
            <span className="text-muted">
              Other · {data.other_groups} smaller {data.other_groups === 1 ? "group" : "groups"}
            </span>
          }
          value={data.other.visitors}
          width={data.other.visitors / max}
          muted
        />
      )}
      </ul>
    </div>
  );
}

function Bar({
  label,
  value,
  width,
  onClick,
  muted,
}: {
  label: ReactNode;
  value: number;
  width: number;
  onClick?: () => void;
  muted?: boolean;
}) {
  const inner = (
    <>
      <span
        aria-hidden
        className={cx("absolute inset-y-[3px] left-0 rounded-[7px]", muted ? "bg-surface-2" : "bg-series-1-soft")}
        style={{ width: `${Math.max(width * 100, 1)}%` }}
      />
      <span className="relative min-w-0 flex-1 truncate">{label}</span>
      <span className="relative shrink-0 font-medium tabular-nums">{fmtInt(value)}</span>
    </>
  );
  const cls = "relative flex min-h-9 w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left";
  return (
    <li>
      {onClick ? (
        <button className={cx(cls, "hover:bg-surface-2")} onClick={onClick} title="Filter by this value">
          {inner}
        </button>
      ) : (
        <div className={cls}>{inner}</div>
      )}
    </li>
  );
}

export function NotEnoughData({ compact }: { compact?: boolean }) {
  return (
    <div className={cx("text-center text-sm text-muted", compact ? "py-1" : "py-6")}>
      <p className="font-medium text-text">Not enough data</p>
      {!compact && <p className="mt-1">This group is too small to show without risking identifying someone.</p>}
    </div>
  );
}
