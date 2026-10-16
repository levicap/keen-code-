"use client";

import { NotEnoughData } from "@/components/bar-list";
import { Card, Spinner, cx } from "@/components/ui";
import { WEEKDAYS, fmtInt, useHourly, useStatsParams } from "@/lib/stats";

// HourlyHeatmap shows when people visit: visitors in each hour of each
// weekday, in the site's timezone. Clicking a cell filters to it.
export function HourlyHeatmap({ siteId }: { siteId: string }) {
  const { query, setFilters, filters } = useStatsParams();
  const data = useHourly(siteId, query);
  const cells = data.data?.cells ?? [];
  const max = Math.max(1, ...cells.map((c) => c.visitors ?? 0));
  const hidden = cells.some((c) => c.visitors === null);
  const at = (wd: number, h: number) => cells.find((c) => c.weekday === wd && c.hour === h);
  const total = cells.reduce((s, c) => s + (c.visitors ?? 0), 0);

  const select = (wd: number, h: number) =>
    setFilters([
      ...filters.filter((f) => f.dim !== "weekday" && f.dim !== "hour_of_day"),
      { dim: "weekday", op: "is", values: [String(wd)] },
      { dim: "hour_of_day", op: "is", values: [String(h)] },
    ]);

  return (
    <Card className={cx("mt-6 overflow-x-auto p-5 transition-opacity", data.isPlaceholderData && "opacity-60")}>
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold tracking-tight">When people visit</h2>
        {data.data && <span className="text-xs text-muted">Hours in {data.data.timezone}</span>}
      </div>
      {!data.data && <Spinner />}
      {data.data && total === 0 && !hidden && <p className="py-6 text-center text-sm text-muted">No visits in this period.</p>}
      {data.data && hidden && total === 0 && <NotEnoughData />}
      {data.data && total > 0 && (
        <table className="w-full min-w-[640px] border-separate border-spacing-0.5 text-[10px]">
          <thead>
            <tr>
              <th />
              {Array.from({ length: 24 }, (_, h) => (
                <th key={h} className="font-normal text-muted tabular-nums">
                  {h % 3 === 0 ? String(h).padStart(2, "0") : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {WEEKDAYS.map((name, i) => (
              <tr key={name}>
                <th className="pr-2 text-right font-normal whitespace-nowrap text-muted">{name.slice(0, 3)}</th>
                {Array.from({ length: 24 }, (_, h) => {
                  const c = at(i + 1, h);
                  const v = c?.visitors ?? null;
                  const label = `${name} ${String(h).padStart(2, "0")}:00 — ${v === null ? "not enough data" : `${fmtInt(v)} visitors`}`;
                  return (
                    <td key={h} className="p-0">
                      <button
                        type="button"
                        title={label}
                        aria-label={label}
                        onClick={() => select(i + 1, h)}
                        className="block h-5 w-full rounded-[3px] outline-none hover:ring-2 hover:ring-accent focus-visible:ring-2 focus-visible:ring-accent"
                        style={{
                          background:
                            v === null
                              ? "repeating-linear-gradient(45deg, var(--surface-2), var(--surface-2) 3px, transparent 3px, transparent 6px)"
                              : v === 0
                                ? "var(--surface-2)"
                                : `color-mix(in oklab, var(--series-1) ${Math.round(15 + (v / max) * 85)}%, transparent)`,
                        }}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {hidden && total > 0 && <p className="mt-2 text-xs text-muted">Striped cells have too few visitors to show.</p>}
    </Card>
  );
}
