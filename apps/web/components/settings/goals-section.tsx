"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useSubmit } from "@/lib/forms";
import { useGoals, type Goal, type Matcher } from "@/lib/stats";

const KIND_LABEL: Record<Matcher["kind"], string> = { page: "Page", event: "Event", purchase: "Purchase" };

export function GoalsSection({ siteId, disabled }: { siteId: string; disabled: boolean }) {
  const qc = useQueryClient();
  const goals = useGoals(siteId);
  const add = useSubmit();
  const remove = useSubmit();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Matcher["kind"]>("page");
  const [match, setMatch] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["goals", siteId] });

  return (
    <Card className="p-6">
      <h2 className="font-medium">Goals</h2>
      <p className="mt-1 text-sm text-muted">
        Conversions you care about: a page (e.g. /thank-you, or /docs/* for a section), a custom event, or a Stripe
        purchase.
      </p>
      {remove.error && (
        <div className="mt-3">
          <Alert>{remove.error}</Alert>
        </div>
      )}
      <ul className="mt-4 divide-y divide-border rounded-md border border-border">
        {goals.data?.length === 0 && <li className="px-3 py-2 text-sm text-muted">No goals yet.</li>}
        {goals.data?.map((g: Goal) => (
          <li key={g.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <span className="min-w-0 truncate">
              <span className="font-medium">{g.name}</span>{" "}
              <span className="text-muted">
                · {KIND_LABEL[g.kind]}
                {g.kind !== "purchase" && <span className="font-mono"> {g.match}</span>}
              </span>
            </span>
            {!disabled && (
              <Button
                variant="ghost"
                className="h-7"
                onClick={() =>
                  remove.run(async () => {
                    await api("DELETE", `/api/v1/sites/${siteId}/goals/${g.id}`);
                    await refresh();
                  })
                }
              >
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      {!disabled && (
        <form
          className="mt-4 grid items-end gap-3 sm:grid-cols-[1fr_8rem_1fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            add.run(async () => {
              await api("POST", `/api/v1/sites/${siteId}/goals`, { name, kind, match });
              setName("");
              setMatch("");
              await refresh();
            });
          }}
        >
          <Field label="Name" htmlFor="goal-name" error={add.fields.name}>
            <Input id="goal-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Signed up" />
          </Field>
          <Field label="Type" htmlFor="goal-kind">
            <Select id="goal-kind" value={kind} onChange={(e) => setKind(e.target.value as Matcher["kind"])}>
              <option value="page">Page</option>
              <option value="event">Event</option>
              <option value="purchase">Purchase</option>
            </Select>
          </Field>
          <Field label={kind === "event" ? "Event name" : "Path"} htmlFor="goal-match" error={add.fields.match ?? add.error ?? undefined}>
            <Input
              id="goal-match"
              disabled={kind === "purchase"}
              value={kind === "purchase" ? "" : match}
              onChange={(e) => setMatch(e.target.value)}
              placeholder={kind === "purchase" ? "Any Stripe payment" : kind === "page" ? "/thank-you" : "Signup"}
            />
          </Field>
          <Button type="submit" variant="secondary" loading={add.pending}>
            Add goal
          </Button>
        </form>
      )}
    </Card>
  );
}
