"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Alert, Button } from "@/components/ui";
import { StatusPill, SwitchRow, codeBlock } from "@/components/settings/parts";
import { api } from "@/lib/api";
import { useSubmit } from "@/lib/forms";
import { useRevenueCatStatus, type RevenueCatStatus } from "@/lib/stats";

function relative(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} minutes ago`;
  if (s < 129600) return `${Math.round(s / 3600)} hours ago`;
  return new Date(iso).toLocaleDateString();
}

function Copyable({ label, value, secret }: { label: string; value: string; secret?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [shown, setShown] = useState(!secret);
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[13px] font-semibold">{label}</span>
      <div className="flex items-center gap-2">
        <code className="flex h-10 min-w-0 flex-1 items-center truncate rounded-[11px] border border-border bg-surface-2/60 px-3 font-mono text-xs">
          {shown ? value : "Bearer " + "•".repeat(24)}
        </code>
        {secret && (
          <Button type="button" variant="secondary" className="shrink-0" onClick={() => setShown((v) => !v)}>
            {shown ? "Hide" : "Show"}
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          className="shrink-0"
          onClick={() => {
            void navigator.clipboard.writeText(value).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </div>
  );
}

const SNIPPET = `// On your website, before sending the visitor to the app or paywall:
const ref = await keen.ref();

// In the app, once you know the user (RevenueCat SDK):
Purchases.setAttributes({ keen_ref: ref });`;

// RevenueCatBody is the connect button or connection details, for the
// integrations dialog.
export function RevenueCatBody({ siteId, disabled }: { siteId: string; disabled: boolean }) {
  const status = useRevenueCatStatus(siteId);
  const qc = useQueryClient();
  const s = useSubmit();
  if (status.isPending) return <p className="text-sm text-muted">Loading…</p>;
  const st = status.data;
  if (!st) return null;

  const save = (body: { sandbox: boolean; rotate?: boolean }) =>
    s.run(async () => {
      const res = await api<RevenueCatStatus>("PUT", `/api/v1/sites/${siteId}/revenuecat`, body);
      qc.setQueryData(["revenuecat", siteId], res);
    });

  if (!st.connected) {
    return (
      <div className="flex flex-col gap-4 text-sm">
        <p className="text-muted">
          Record purchases and subscriptions from the App Store, Google Play and RevenueCat Web Billing. RevenueCat sends each
          purchase to Keen Analytics by webhook; no API key is needed.
        </p>
        {s.error && <Alert>{s.error}</Alert>}
        <Button className="self-start" loading={s.pending} disabled={disabled} onClick={() => save({ sandbox: false })}>
          Connect RevenueCat
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 text-sm">
      <dl className="grid gap-x-8 gap-y-2 sm:grid-cols-[max-content_1fr]">
        <dt className="text-muted">Status</dt>
        <dd>
          <StatusPill>
            <span className="size-1.5 rounded-full bg-good" aria-hidden /> Connected
          </StatusPill>
        </dd>
        <dt className="text-muted">Last event</dt>
        <dd>{st.last_event_at ? relative(st.last_event_at) : "No events received yet"}</dd>
      </dl>

      {st.authorization && (
        <div className="flex flex-col gap-3">
          <p className="text-muted">
            In RevenueCat, open <span className="text-text">Integrations → Webhooks</span>, add a webhook with these values, then
            click <span className="text-text">Send test event</span>.
          </p>
          <Copyable label="Webhook URL" value={st.webhook_url} />
          <Copyable label="Authorization header value" value={st.authorization} secret />
        </div>
      )}

      <div className="flex flex-col gap-2">
        <p className="font-semibold">Link purchases to visits</p>
        <p className="text-muted">
          To see which sources and campaigns bring paying users, pass the visit&rsquo;s reference to RevenueCat as the{" "}
          <code className="font-mono text-xs">keen_ref</code> subscriber attribute. Revenue is recorded either way.
        </p>
        <pre className={codeBlock}>{SNIPPET}</pre>
      </div>

      <SwitchRow
        disabled={disabled || s.pending}
        checked={st.sandbox}
        onChange={(e) => save({ sandbox: e.target.checked })}
        title="Record sandbox purchases"
        description="For testing. Turn it off before going live so test purchases don’t count."
      />

      {s.error && <Alert>{s.error}</Alert>}
      {!disabled && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={s.pending} onClick={() => save({ sandbox: st.sandbox, rotate: true })}>
            New authorization value
          </Button>
          <Button
            variant="secondary"
            className="text-danger!"
            loading={s.pending}
            onClick={() =>
              s.run(async () => {
                await api("DELETE", `/api/v1/sites/${siteId}/revenuecat`);
                await qc.invalidateQueries({ queryKey: ["revenuecat", siteId] });
              })
            }
          >
            Disconnect
          </Button>
        </div>
      )}
    </div>
  );
}
