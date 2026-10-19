"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Field, Input } from "@/components/ui";
import { SettingsCard, codeBlock } from "@/components/settings/parts";
import { COLLECTOR_URL, api } from "@/lib/api";
import { useSubmit } from "@/lib/forms";
import { fmtDateTime, useAPIKeys, type APIKey } from "@/lib/lifecycle";

// APIKeysSection manages keys for sending events from the site's backend.
export function APIKeysSection({ siteId, canManage }: { siteId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const keys = useAPIKeys(siteId, canManage);
  const create = useSubmit();
  const revoke = useSubmit();
  const [name, setName] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["api-keys", siteId] });

  const example = `curl ${COLLECTOR_URL}/api/v1/events \\
  -H "Authorization: Bearer ${secret ?? "keen_sk_…"}" \\
  -H "Content-Type: application/json" \\
  -d '{"name": "trial_started", "ref": "<keen.ref() from the browser>", "props": {"plan": "pro"}}'`;

  return (
    <SettingsCard
      title="Server-side events"
      description={
        <>
          Send conversions that happen on your backend, such as a completed signup. Pass the <code className="font-mono text-[12.5px]">ref</code> token from{" "}
          <code className="font-mono text-[12.5px]">keen.ref()</code> in the browser: the event joins that visit, so it’s attributed to the visit’s source. No IP
          address or other visitor data is sent.
        </>
      }
    >
      {!canManage ? (
        <p className="text-sm text-muted">Only admins can manage API keys.</p>
      ) : (
        <>
          {secret && (
            <div className="rounded-xl bg-warning-soft px-3.5 py-3 text-[13.5px]">
              <p className="font-semibold">Copy this key now. It won’t be shown again.</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="rounded-lg bg-surface px-2 py-1 font-mono text-xs break-all">{secret}</code>
                <Button
                  variant="secondary"
                  className="h-8"
                    onClick={() => navigator.clipboard.writeText(secret).then(() => setCopied(true))}
                  >
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
            </div>
          )}
          {revoke.error && <Alert>{revoke.error}</Alert>}
          <ul className="divide-y divide-border/60 rounded-xl border border-border">
            {keys.data?.length === 0 && <li className="px-3.5 py-3 text-sm text-muted">No API keys.</li>}
            {keys.data?.map((k: APIKey) => (
              <li key={k.id} className="flex min-h-12 flex-wrap items-center justify-between gap-3 px-3.5 py-2 text-sm">
                <span className="min-w-0">
                  <span className="font-semibold">{k.name}</span> <span className="font-mono text-xs text-muted">{k.prefix}…</span>
                  <span className="ml-2 text-xs text-muted">{k.scope === "crawler_ingest" ? "Crawler ingestion only" : "Site events + MCP read"}</span>
                  <span className="block text-xs text-muted">
                    Created {fmtDateTime(k.created_at)} ·{" "}
                    {k.last_used_at ? `last used ${fmtDateTime(k.last_used_at)}` : "never used"}
                  </span>
                </span>
                <Button
                  variant="secondary"
                  className="h-8 text-danger!"
                  onClick={() =>
                    revoke.run(async () => {
                      await api("DELETE", `/api/v1/sites/${siteId}/api-keys/${k.id}`);
                      await refresh();
                    })
                  }
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              create.run(async () => {
                const res = await api<{ secret: string }>("POST", `/api/v1/sites/${siteId}/api-keys`, { name });
                setSecret(res.secret);
                setCopied(false);
                setName("");
                await refresh();
              });
            }}
          >
            <div className="w-full sm:w-64">
              <Field label="Key name" htmlFor="key-name" error={create.fields.name}>
                <Input id="key-name" placeholder="Backend" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
            </div>
            <Button type="submit" loading={create.pending} disabled={!name.trim()} className="h-11">
              Create key
            </Button>
          </form>
          {create.error && <Alert>{create.error}</Alert>}
          <details className="text-sm">
            <summary className="cursor-pointer font-medium text-muted hover:text-text">Example request</summary>
            <pre className={`mt-2 ${codeBlock}`}>{example}</pre>
            <p className="mt-2 text-xs text-muted">
              Keep keys on your server. Requests carrying a browser <code>Origin</code> header are rejected.
            </p>
          </details>
        </>
      )}
    </SettingsCard>
  );
}
