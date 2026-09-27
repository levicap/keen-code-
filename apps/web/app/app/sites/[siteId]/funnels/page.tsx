"use client";

import { useParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { StatsToolbar } from "@/components/stats-toolbar";
import { Alert, Button, Card, Field, Input, Select, Spinner, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { useSubmit } from "@/lib/forms";
import { useOrgs, useSite } from "@/lib/queries";
import { fmtInt, fmtPct, useFunnelStats, useFunnels, useStatsParams, type Funnel, type Matcher } from "@/lib/stats";

export default function FunnelsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Funnels />
    </Suspense>
  );
}

function Funnels() {
  const { siteId } = useParams<{ siteId: string }>();
  const funnels = useFunnels(siteId);
  const site = useSite(siteId).data;
  const role = useOrgs().data?.find((o) => o.id === site?.organization_id)?.role;
  const canEdit = role === "owner" || role === "admin";
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  if (funnels.isPending) return <Spinner />;
  if (funnels.error) return <Alert>{funnels.error.message}</Alert>;
  const list = funnels.data;
  const current = list.find((f) => f.id === selected) ?? list[0];

  return (
    <>
      <StatsToolbar />
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <aside className="flex flex-col gap-1">
          {list.map((f) => (
            <button
              key={f.id}
              onClick={() => {
                setSelected(f.id);
                setCreating(false);
              }}
              className={cx(
                "rounded-md px-3 py-2 text-left text-sm",
                f.id === current?.id && !creating ? "bg-accent-soft font-medium" : "text-muted hover:bg-surface-2 hover:text-text",
              )}
            >
              {f.name}
              <span className="block text-xs text-muted">{f.steps.length} steps</span>
            </button>
          ))}
          {canEdit && (
            <Button variant="secondary" className="mt-2" onClick={() => setCreating(true)}>
              New funnel
            </Button>
          )}
        </aside>
        <div>
          {creating ? (
            <CreateFunnel siteId={siteId} onDone={(id) => (setSelected(id), setCreating(false))} />
          ) : current ? (
            <FunnelChart siteId={siteId} funnel={current} canEdit={canEdit} onDeleted={() => setSelected(null)} />
          ) : (
            <Card className="p-6 text-sm text-muted">
              No funnels yet. A funnel shows how many sessions move through steps in order — for example Pricing → Signup →
              Purchase.
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function FunnelChart({ siteId, funnel, canEdit, onDeleted }: { siteId: string; funnel: Funnel; canEdit: boolean; onDeleted: () => void }) {
  const { query } = useStatsParams();
  const stats = useFunnelStats(siteId, funnel.id, query);
  const qc = useQueryClient();
  const del = useSubmit();
  const first = stats.data?.steps[0]?.sessions ?? 0;

  return (
    <Card className={cx("p-5 transition-opacity", stats.isPlaceholderData && "opacity-60")}>
      <div className="mb-5 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-medium">{funnel.name}</h2>
          <p className="text-xs text-muted">Sessions that completed each step in order.</p>
        </div>
        {canEdit && (
          <Button
            variant="ghost"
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
      {!stats.data && <Spinner />}
      <ol className="flex flex-col gap-4">
        {stats.data?.steps.map((s, i) => {
          const prev = i > 0 ? stats.data!.steps[i - 1].sessions : null;
          const width = s.sessions !== null && first ? (s.sessions / first) * 100 : 0;
          return (
            <li key={i}>
              <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                <span>
                  <span className="mr-2 text-muted tabular-nums">{i + 1}</span>
                  {s.name}
                </span>
                <span className="tabular-nums">
                  {s.sessions === null ? (
                    <span className="text-muted">Not enough data</span>
                  ) : (
                    <>
                      <span className="font-medium">{fmtInt(s.sessions)}</span>
                      {s.rate !== null && i > 0 && <span className="ml-2 text-muted">{fmtPct(s.rate)} of step 1</span>}
                    </>
                  )}
                </span>
              </div>
              <div className="h-6 rounded bg-surface-2">
                <div className="h-6 rounded bg-series-1" style={{ width: `${Math.max(width, s.sessions ? 0.5 : 0)}%` }} />
              </div>
              {i > 0 && prev !== null && s.sessions !== null && prev > 0 && (
                <p className="mt-1 text-xs text-muted">
                  {fmtPct(1 - s.sessions / prev)} dropped off after step {i}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

type DraftStep = Matcher & { name: string };

function CreateFunnel({ siteId, onDone }: { siteId: string; onDone: (id: string) => void }) {
  const qc = useQueryClient();
  const { pending, error, fields, run } = useSubmit();
  const [name, setName] = useState("");
  const [steps, setSteps] = useState<DraftStep[]>([
    { name: "Pricing", kind: "page", match: "/pricing" },
    { name: "Purchase", kind: "purchase", match: "" },
  ]);
  const update = (i: number, patch: Partial<DraftStep>) => setSteps(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  return (
    <Card className="p-5">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const f = await api<Funnel>("POST", `/api/v1/sites/${siteId}/funnels`, { name, steps });
            await qc.invalidateQueries({ queryKey: ["funnels", siteId] });
            onDone(f.id);
          });
        }}
      >
        <h2 className="font-medium">New funnel</h2>
        {error && <Alert>{error}</Alert>}
        <Field label="Name" htmlFor="funnel-name" error={fields.name}>
          <Input id="funnel-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Checkout" />
        </Field>
        {fields.steps && <Alert>{fields.steps}</Alert>}
        <ol className="flex flex-col gap-3">
          {steps.map((s, i) => (
            <li key={i} className="grid grid-cols-[auto_1fr_8rem_1fr_auto] items-end gap-2">
              <span className="pb-2 text-sm text-muted tabular-nums">{i + 1}</span>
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
                ✕
              </Button>
            </li>
          ))}
        </ol>
        <div className="flex gap-2">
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
        </div>
      </form>
    </Card>
  );
}
