"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { api, COLLECTOR_URL, type Site } from "@/lib/api";
import { useInstallStatus } from "@/lib/stats";
import { Alert, Button, Card } from "@/components/ui";

type CrawlerStatus = {
  status: "not_connected" | "configured" | "connected" | "idle";
  last_check_at: string | null;
  last_runtime_at: string | null;
  sdk_version: string;
  coverage: string;
};
const labels = {not_connected:"Not connected",configured:"Collector checked · awaiting website request",connected:"Connected",idle:"Idle · no recent website request"};

export function CrawlerConnectionStatus({ siteId }: { siteId: string }) {
  const browser = useInstallStatus(siteId, true);
  const server = useQuery({queryKey:["crawler-status",siteId],queryFn:() => api<CrawlerStatus>("GET",`/api/v1/sites/${siteId}/crawler-status`),refetchInterval:5000});
  return <Card className="mb-[18px] p-5 text-sm" aria-label="Tracking connection status">
    <h2 className="font-semibold">Tracking connections</h2>
    <p className="mt-3">Browser tracking: <strong>{browser.error ? "Check unavailable" : browser.isPending ? "Checking…" : browser.data?.has_events ? "Receiving events" : "No recent events"}</strong></p>
    <p className="mt-2">Server crawler tracking: <strong>{server.error ? "Check unavailable" : server.isPending ? "Checking…" : labels[server.data!.status]}</strong></p>
    {server.error && <Alert>{server.error.message}</Alert>}
    {server.data?.last_check_at && <p className="mt-2 text-xs text-muted">Last collector check: {new Date(server.data.last_check_at).toLocaleString()} · SDK {server.data.sdk_version}</p>}
    {server.data?.last_runtime_at && <p className="mt-1 text-xs text-muted">Last website request check: {new Date(server.data.last_runtime_at).toLocaleString()}</p>}
    <p className="mt-3 text-xs leading-relaxed text-muted">{server.data?.coverage ?? "Full crawler coverage requires the server SDK; the browser script alone cannot measure crawlers that do not run JavaScript."} Connectivity checks never add traffic. Idle can mean the site has no requests; it does not prove a failure.</p>
    <Link href={`/app/sites/${siteId}/settings?tab=installation`} className="mt-3 inline-block text-accent hover:underline">Next.js setup →</Link>
  </Card>;
}

export function CrawlerSDKSetup({ site, canManage }: { site: Site; canManage: boolean }) {
  const [secret,setSecret] = useState<string | null>(null);
  const [pending,setPending] = useState(false);
  const [error,setError] = useState("");
  const command = `npm install keen-analytics@^0.2.0\nnpx keen setup --host ${JSON.stringify(COLLECTOR_URL)} --site ${JSON.stringify(site.public_id)} --hostname ${JSON.stringify(site.domains[0])}`;
  return <>
    <CrawlerConnectionStatus siteId={site.id} />
    <Card className="p-5 text-sm leading-relaxed">
      <h2 className="font-semibold">Automatic crawler reporting for Next.js</h2>
      <p className="mt-2 text-muted">Install once; Keen reports page requests automatically afterward. Your existing browser tracker stays unchanged. Requires a Next.js server deployment, not static export.</p>
      <ol className="mt-4 list-decimal space-y-3 pl-5">
        <li>Create a dedicated server ingestion key. It cannot read analytics through MCP or send conversion events.
          {canManage ? <Button className="mt-2 block" disabled={pending || !!secret} onClick={async () => {
            setPending(true); setError("");
            try { const result = await api<{secret:string}>("POST",`/api/v1/sites/${site.id}/api-keys`,{name:"Next.js crawler SDK",scope:"crawler_ingest"}); setSecret(result.secret); }
            catch(e) { setError(e instanceof Error ? e.message : "Could not create key."); } finally { setPending(false); }
          }}>{pending ? "Creating…" : secret ? "Key created" : "Create ingestion-only key"}</Button> : <p className="text-muted">Ask a site admin to create the ingestion key.</p>}
          {error && <Alert>{error}</Alert>}
          {secret && <div className="mt-3 rounded-lg bg-warning-soft p-3"><p>Shown once. Paste into the installer’s hidden prompt. Never use NEXT_PUBLIC_ for this key.</p><code className="mt-2 block break-all select-all">{secret}</code></div>}
        </li>
        <li>Run in your website’s Next.js app directory. The installer previews changes, checks the collector, and creates the correct middleware/proxy for your Next.js version.
          <pre className="mt-2 overflow-x-auto rounded-lg bg-surface-2 p-3 text-xs">{command}</pre>
        </li>
        <li>Restart the website and open a page. For deployment, add the generated server-only environment values to your hosting project and redeploy. Existing middleware is never overwritten; the installer explains how to wrap it.</li>
      </ol>
      <p className="mt-4 text-xs text-muted">User-agent classification works without proxy configuration. IP verification requires a trusted client-address resolver; arbitrary forwarding headers are never trusted automatically. This release is local/source-ready; install from your checkout until the npm release is published.</p>
      <Link href="/docs#bots" className="mt-3 inline-block text-accent hover:underline">SDK guide and existing middleware example →</Link>
    </Card>
  </>;
}
