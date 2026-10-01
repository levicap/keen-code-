"use client";

import { useState } from "react";
import { Alert, Button, Card, Spinner, cx } from "@/components/ui";
import { usePredict, useForecast, type ForecastNumbers } from "@/lib/forecast";
import { fmtInt, fmtMoney } from "@/lib/stats";

// Forecast Duel: predict this week's visitors (and revenue), beat your
// teammates and Keen Analytics' own forecast.

const day = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en", { month: "short", day: "numeric" });

function PredictForm({
  siteId,
  revenue,
  currency,
  current,
  label,
}: {
  siteId: string;
  revenue: boolean;
  currency: string;
  current: ForecastNumbers | null;
  label: string;
}) {
  const predict = usePredict(siteId);
  const [visitors, setVisitors] = useState(current ? String(current.visitors) : "");
  const [money, setMoney] = useState(current?.revenue != null ? String(Math.round(current.revenue / 100)) : "");
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        predict.mutate({
          visitors: Math.max(0, Math.round(Number(visitors) || 0)),
          // Whole units in the form; the API takes minor units.
          revenue: revenue && money !== "" ? Math.max(0, Math.round(Number(money) * 100)) : null,
        });
      }}
    >
      <p className="text-xs font-medium text-muted">{label}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-muted">
          Visitors
          <input
            type="number"
            min={0}
            inputMode="numeric"
            required
            value={visitors}
            onChange={(e) => setVisitors(e.target.value)}
            className="h-9 w-28 rounded-lg border border-border bg-surface-2/60 px-2.5 text-sm text-text tabular-nums outline-none focus:border-accent"
          />
        </label>
        {revenue && (
          <label className="flex flex-col gap-1 text-xs text-muted">
            Revenue ({currency})
            <input
              type="number"
              min={0}
              inputMode="numeric"
              value={money}
              onChange={(e) => setMoney(e.target.value)}
              className="h-9 w-28 rounded-lg border border-border bg-surface-2/60 px-2.5 text-sm text-text tabular-nums outline-none focus:border-accent"
            />
          </label>
        )}
        <Button type="submit" loading={predict.isPending} className="h-9">
          {current ? "Update" : "Lock it in"}
        </Button>
      </div>
      {predict.error && <Alert>{predict.error.message}</Alert>}
    </form>
  );
}

function Score({ value }: { value: number }) {
  return (
    <span
      className={cx(
        "rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
        value >= 90 ? "bg-good/15 text-good" : value >= 70 ? "bg-accent/15 text-accent" : "bg-surface-2 text-muted",
      )}
    >
      {value.toFixed(0)}
    </span>
  );
}

export function ForecastDuel({ siteId }: { siteId: string }) {
  const f = useForecast(siteId);
  if (f.isPending)
    return (
      <Card className="rounded-3xl p-6">
        <Spinner />
      </Card>
    );
  if (f.error) return <Alert>{f.error.message}</Alert>;
  const st = f.data;
  const money = (v: number | null) => (v == null ? "–" : fmtMoney(v, st.currency, true));
  const mine = st.entries.find((e) => e.me) ?? null;
  const progress = mine && mine.visitors > 0 ? Math.min(1, st.so_far.visitors / mine.visitors) : null;

  return (
    <Card className="flex flex-col gap-5 rounded-3xl p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Forecast Duel</h2>
          <p className="text-xs text-muted">
            Week of {day(st.week_start)} – {day(st.week_end)} · beat your team and Keen&rsquo;s own forecast
          </p>
        </div>
        <span className={cx("shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold", st.open ? "bg-good/15 text-good" : "bg-surface-2 text-muted")}>
          {st.open ? "Open until Monday ends" : "This week locked"}
        </span>
      </div>

      {/* This week */}
      <div className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-3 text-sm">
          <span className="text-muted">So far this week</span>
          <span className="font-semibold tabular-nums">
            {fmtInt(st.so_far.visitors)} visitors{st.revenue_connected && ` · ${money(st.so_far.revenue)}`}
          </span>
        </div>
        {progress !== null && (
          <div className="h-1.5 overflow-hidden rounded-full bg-border" aria-label="Progress toward your forecast">
            <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${progress * 100}%` }} />
          </div>
        )}
        <ul className="flex flex-col gap-1.5 text-sm">
          {st.keen && (
            <li className="flex items-center justify-between gap-3 rounded-lg bg-surface-2/50 px-3 py-2">
              <span className="font-medium">Keen Analytics 🤖</span>
              <span className="tabular-nums">
                {fmtInt(st.keen.visitors)}
                {st.revenue_connected && <span className="text-muted"> · {money(st.keen.revenue)}</span>}
              </span>
            </li>
          )}
          {st.entries.map((e) => (
            <li key={e.user_id} className={cx("flex items-center justify-between gap-3 rounded-lg px-3 py-2", e.me ? "bg-accent/10" : "bg-surface-2/50")}>
              <span className="truncate font-medium">
                {e.name}
                {e.me && <span className="text-muted"> (you)</span>}
              </span>
              <span className="tabular-nums">
                {e.hidden ? (
                  <span className="text-xs text-muted">Locked in, revealed Tuesday</span>
                ) : (
                  <>
                    {fmtInt(e.visitors)}
                    {st.revenue_connected && <span className="text-muted"> · {money(e.revenue)}</span>}
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
        {st.open ? (
          <PredictForm siteId={siteId} revenue={st.revenue_connected} currency={st.currency} current={mine} label="Your forecast for this week" />
        ) : (
          <PredictForm
            siteId={siteId}
            revenue={st.revenue_connected}
            currency={st.currency}
            current={st.my_next}
            label={`${st.my_next ? "Your forecast" : "Predict"} for next week (from ${day(st.next_week_start)})`}
          />
        )}
      </div>

      {/* Last week */}
      {st.last_week && (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="font-semibold">Last week: 🏆 {st.last_week.winner || "nobody"}</span>
            <span className="text-xs text-muted tabular-nums">
              Actual {fmtInt(st.last_week.actual.visitors)}
              {st.revenue_connected && ` · ${money(st.last_week.actual.revenue)}`}
            </span>
          </div>
          <ul className="flex flex-col gap-1 text-sm">
            {[...st.last_week.entries]
              .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
              .map((e) => (
                <li key={e.user_id} className="flex items-center justify-between gap-3 px-1">
                  <span className="truncate">
                    {e.name}
                    {e.me && <span className="text-muted"> (you)</span>} <span className="text-xs text-muted tabular-nums">guessed {fmtInt(e.visitors)}</span>
                  </span>
                  {e.score != null && <Score value={e.score} />}
                </li>
              ))}
            {st.last_week.keen && st.last_week.keen_score != null && (
              <li className="flex items-center justify-between gap-3 px-1 text-muted">
                <span>
                  Keen Analytics 🤖 <span className="text-xs tabular-nums">guessed {fmtInt(st.last_week.keen.visitors)}</span>
                </span>
                <Score value={st.last_week.keen_score} />
              </li>
            )}
          </ul>
        </div>
      )}

      {/* Leaderboard */}
      {st.leaderboard.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">Leaderboard · last 8 weeks</p>
          <ol className="flex flex-col gap-1 text-sm">
            {st.leaderboard.slice(0, 5).map((p, i) => (
              <li key={p.user_id} className={cx("flex items-center justify-between gap-3 rounded-lg px-2 py-1.5", p.me && "bg-accent/10")}>
                <span className="truncate">
                  <span className="mr-2 text-muted tabular-nums">{i + 1}.</span>
                  {p.name}
                </span>
                <span className="shrink-0 text-xs text-muted tabular-nums">
                  {p.avg_score.toFixed(0)} avg · {p.wins} {p.wins === 1 ? "win" : "wins"} · {p.weeks} wk
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {!st.last_week && st.leaderboard.length === 0 && (
        <p className="text-xs text-muted">Scores appear after the first week ends. Invite teammates to make it a real duel.</p>
      )}
    </Card>
  );
}
