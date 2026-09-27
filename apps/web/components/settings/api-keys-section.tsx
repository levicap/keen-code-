"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Field, Input } from "@/components/ui";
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
    <Card className="p-6">
      <h2 className="font-medium">Server-side events</h2>
      <p className="mt-1 text-sm text-muted">
        Send conversions that happen on your backend, such as a completed signup. Pass the <code>ref</code> token from{" "}
        <code>keen.ref()</code> in the browser: the event joins that visit, so it’s attributed to the visit’s source. No IP
        address or other visitor data is sent.
      </p>
      {!canManage ? (
        <p className="mt-4 text-sm text-muted">Only admins can manage API keys.</p>
      ) : (
        <>
          {secret && (
            <div className="mt-4">
              <Alert kind="success">
                <p className="font-medium">Copy this key now — it won’t be shown again.</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <code className="rounded bg-surface px-2 py-1 font-mono text-xs break-all">{secret}</code>
                  <Button
                    variant="secondary"
                    className="h-7"
                    onClick={() => navigator.clipboard.writeText(secret).then(() => setCopied(true))}
                  >
                    {copied ? "Copied" : "Copy"}
                  </Button>
                </div>
              </Alert>
            </div>
          )}
          {revoke.error && (
            <div className="mt-3">
              <Alert>{revoke.error}</Alert>
            </div>
          )}
          <ul className="mt-4 divide-y divide-border rounded-md border border-border">
            {keys.data?.length === 0 && <li className="px-3 py-2 text-sm text-muted">No API keys.</li>}
            {keys.data?.map((k: APIKey) => (
              <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className="min-w-0">
                  <span className="font-medium">{k.name}</span> <span className="font-mono text-xs text-muted">{k.prefix}…</span>
                  <span className="block text-xs text-muted">
                    Created {fmtDateTime(k.created_at)} ·{" "}
                    {k.last_used_at ? `last used ${fmtDateTime(k.last_used_at)}` : "never used"}
                  </span>
                </span>
                <Button
                  variant="ghost"
                  className="h-7 text-danger"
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
            className="mt-4 flex flex-wrap items-end gap-3"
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
            <div className="w-64">
              <Field label="Key name" htmlFor="key-name" error={create.fields.name}>
                <Input id="key-name" placeholder="Backend" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
            </div>
            <Button type="submit" variant="secondary" loading={create.pending} disabled={!name.trim()}>
              Create key
            </Button>
          </form>
          {create.error && (
            <div className="mt-3">
              <Alert>{create.error}</Alert>
            </div>
          )}
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer text-muted hover:text-text">Example request</summary>
            <pre className="mt-2 overflow-x-auto rounded-md bg-surface-2 p-3 text-xs leading-relaxed">{example}</pre>
            <p className="mt-2 text-xs text-muted">
              Keep keys on your server. Requests carrying a browser <code>Origin</code> header are rejected.
            </p>
          </details>
        </>
      )}
    </Card>
  );
}
