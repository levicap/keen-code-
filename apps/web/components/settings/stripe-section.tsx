"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Field, Input } from "@/components/ui";
import { StatusPill, codeBlock } from "@/components/settings/parts";
import { api } from "@/lib/api";
import { useSubmit } from "@/lib/forms";
import { useStripeStatus, type StripeStatus } from "@/lib/stats";

const PERMISSIONS = [
  ["Charges", "Read"],
  ["Checkout Sessions", "Read"],
  ["Invoices", "Read"],
  ["Products", "Read"],
  ["Webhook Endpoints", "Write"],
];

function relative(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} minutes ago`;
  if (s < 129600) return `${Math.round(s / 3600)} hours ago`;
  return new Date(iso).toLocaleDateString();
}

export function StripeSection({ siteId, disabled }: { siteId: string; disabled: boolean }) {
  const status = useStripeStatus(siteId);
  return (
    <Card className="p-5 sm:p-6">
      <div id="stripe" className="scroll-mt-6">
        <h2 className="text-base font-semibold">Stripe</h2>
        <p className="mt-1 text-[13.5px] text-muted">
          Connect Stripe to attribute revenue to the visits that led to it. Keen Analytics stores only amounts, currencies,
          products and a hashed customer reference. Never names, emails or card details.
        </p>
      </div>
      <div className="mt-5">
        {status.isPending && <p className="text-sm text-muted">Loading…</p>}
        {status.data?.connected ? (
          <Connected siteId={siteId} st={status.data} disabled={disabled} />
        ) : (
          status.data && <ConnectForm siteId={siteId} st={status.data} disabled={disabled} />
        )}
      </div>
    </Card>
  );
}

// StripeBody is the connect form or connection details, without the card.
export function StripeBody({ siteId, disabled }: { siteId: string; disabled: boolean }) {
  const status = useStripeStatus(siteId);
  if (status.isPending) return <p className="text-sm text-muted">Loading…</p>;
  if (!status.data) return null;
  return status.data.connected ? (
    <Connected siteId={siteId} st={status.data} disabled={disabled} />
  ) : (
    <ConnectForm siteId={siteId} st={status.data} disabled={disabled} />
  );
}

function Connected({ siteId, st, disabled }: { siteId: string; st: StripeStatus; disabled: boolean }) {
  const qc = useQueryClient();
  const s = useSubmit();
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
        <dt className="text-muted">Status</dt>
        <dd>
          <StatusPill>
            <span className="size-1.5 rounded-full bg-good" aria-hidden /> Connected ({st.livemode ? "live mode" : "test mode"})
          </StatusPill>
        </dd>
        <dt className="text-muted">Restricted key</dt>
        <dd className="font-mono text-xs">{st.key_hint}</dd>
        <dt className="text-muted">Webhook</dt>
        <dd>{st.webhook === "managed" ? "Registered automatically" : "Configured manually"}</dd>
        <dt className="text-muted">Last event</dt>
        <dd>{st.last_event_at ? relative(st.last_event_at) : "No events received yet"}</dd>
      </dl>
      {s.error && <Alert>{s.error}</Alert>}
      {!disabled && (
        <Button
          variant="secondary"
          className="self-start text-danger!"
          loading={s.pending}
          onClick={() =>
            s.run(async () => {
              await api("DELETE", `/api/v1/sites/${siteId}/stripe`);
              await qc.invalidateQueries({ queryKey: ["stripe", siteId] });
            })
          }
        >
          Disconnect
        </Button>
      )}
    </div>
  );
}

function ConnectForm({ siteId, st, disabled }: { siteId: string; st: StripeStatus; disabled: boolean }) {
  const qc = useQueryClient();
  const { pending, error, fields, run } = useSubmit();
  const [key, setKey] = useState("");
  const [secret, setSecret] = useState("");
  const [manual, setManual] = useState(false);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const res = await api<StripeStatus>("PUT", `/api/v1/sites/${siteId}/stripe`, {
            api_key: key,
            webhook_secret: manual ? secret : "",
          });
          qc.setQueryData(["stripe", siteId], res);
          setKey("");
          setSecret("");
        });
      }}
    >
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
        <li>
          In the Stripe Dashboard, open <span className="text-text">Developers → API keys</span> and create a{" "}
          <span className="text-text">restricted key</span>.
        </li>
        <li>
          Grant exactly these permissions (everything else stays <em>None</em>):
          <ul className="mt-1 mb-1 grid grid-cols-2 gap-x-6 text-xs sm:max-w-sm">
            {PERMISSIONS.map(([res, level]) => (
              <li key={res} className="flex justify-between border-b border-border/60 py-1">
                <span className="text-text">{res}</span>
                <span>{level}</span>
              </li>
            ))}
          </ul>
        </li>
        <li>Paste the key below. Keen Analytics registers its webhook for you.</li>
      </ol>
      {error && <Alert>{error}</Alert>}
      <Field label="Restricted key" htmlFor="stripe-key" error={fields.api_key}>
        <Input
          id="stripe-key"
          type="password"
          autoComplete="off"
          placeholder="rk_live_…"
          required
          disabled={disabled}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
      </Field>
      <details open={manual || !!fields.webhook_secret} onToggle={(e) => setManual((e.target as HTMLDetailsElement).open)}>
        <summary className="cursor-pointer text-sm font-medium text-muted select-none hover:text-text">Local development (Stripe CLI)</summary>
        <div className="mt-3 flex flex-col gap-2 text-sm">
          <p className="text-muted">
            Stripe can&rsquo;t reach a local API. Run the Stripe CLI and paste the signing secret it prints:
          </p>
          <pre className={codeBlock}>
            stripe listen --forward-to {st.webhook_url}
          </pre>
          <Field label="Webhook signing secret" htmlFor="stripe-secret" error={fields.webhook_secret}>
            <Input id="stripe-secret" placeholder="whsec_…" value={secret} onChange={(e) => setSecret(e.target.value)} />
          </Field>
        </div>
      </details>
      <Button type="submit" loading={pending} disabled={disabled} className="self-start">
        Connect Stripe
      </Button>
    </form>
  );
}
