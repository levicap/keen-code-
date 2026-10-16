"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Alert, Button, Logo, Select, Spinner } from "@/components/ui";
import { api, API_URL, type Org } from "@/lib/api";
import { useSession } from "@/lib/session";

type ConsentInfo = {
  client: { name: string; redirect_host: string };
  scopes: string[];
  organizations: Org[];
};

// The OAuth consent screen: an AI assistant (an MCP client) asks for access
// to one workspace's analytics. The API validates the request; this page
// shows it, and the member approves or declines.
export default function AuthorizePage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-12">
      <Logo className="mb-8 text-xl" />
      <div className="w-full max-w-md rounded-[18px] border border-border/80 bg-surface p-7 shadow-[0_8px_30px_-12px_rgba(16,24,40,0.12)]">
        <Suspense fallback={<Spinner />}>
          <Consent />
        </Suspense>
      </div>
    </main>
  );
}

function Consent() {
  const params = useSearchParams();
  const router = useRouter();
  const session = useSession();
  const query = params.toString();
  const [info, setInfo] = useState<ConsentInfo | null>(null);
  const [error, setError] = useState("");
  const [org, setOrg] = useState("");
  const [allowWrite, setAllowWrite] = useState(true);
  const [busy, setBusy] = useState(false);

  const signedOut = session.isFetched && !session.data;
  useEffect(() => {
    if (signedOut) router.replace(`/login?next=${encodeURIComponent(`/oauth/authorize?${query}`)}`);
  }, [signedOut, router, query]);

  useEffect(() => {
    if (!session.data) return;
    let stop = false;
    fetch(`${API_URL}/api/v1/oauth/authorize?${query}`, { credentials: "include" })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (stop) return;
        if (data?.redirect_to) {
          // The client sent an invalid request: it learns why through its redirect URI.
          window.location.assign(data.redirect_to);
          return;
        }
        if (!res.ok) {
          setError(data?.error_description ?? data?.error?.message ?? "This authorization request is invalid.");
          return;
        }
        setInfo(data);
        setOrg(data.organizations[0]?.id ?? "");
      })
      .catch(() => !stop && setError("Can't reach Keen Analytics. Check your connection and try again."));
    return () => {
      stop = true;
    };
  }, [session.data, query]);

  const decide = async (approve: boolean) => {
    setBusy(true);
    setError("");
    try {
      const out = await api<{ redirect_to: string }>("POST", "/api/v1/oauth/authorize", {
        query,
        organization_id: org,
        approve,
        allow_write: allowWrite,
      });
      window.location.assign(out.redirect_to);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  };

  if (error) {
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-lg font-bold">Can&rsquo;t connect this app</h1>
        <Alert>{error}</Alert>
      </div>
    );
  }
  if (!info) return <Spinner />;

  const chosen = info.organizations.find((o) => o.id === org);
  const wantsWrite = info.scopes.includes("write");
  const canWrite = chosen?.role === "owner" || chosen?.role === "admin";

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-lg font-bold tracking-tight">
          Connect <span className="text-accent">{info.client.name}</span> to Keen Analytics?
        </h1>
        <p className="mt-1 text-sm text-muted">
          The app will act as you, {session.data?.email}. After you approve, you&rsquo;ll be sent to{" "}
          <span className="font-semibold text-text">{info.client.redirect_host}</span>. Only continue if you started this
          from an app you trust: the app&rsquo;s name is set by the app itself.
        </p>
      </div>

      {info.organizations.length === 0 ? (
        <Alert>You aren&rsquo;t a member of any workspace yet.</Alert>
      ) : (
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Workspace
          <Select value={org} onChange={(e) => setOrg(e.target.value)}>
            {info.organizations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </Select>
        </label>
      )}

      <div className="flex flex-col gap-2 rounded-2xl bg-surface-2 p-4 text-sm">
        <div className="font-medium">It will be able to:</div>
        <ul className="ml-4 list-disc space-y-1 text-muted">
          <li>Read the analytics of every site in this workspace: traffic, pages, goals, funnels, revenue and insights.</li>
          <li>Small groups stay hidden, as on your dashboard. It never sees IP addresses or other raw data.</li>
        </ul>
        {wantsWrite && (
          <label className="mt-2 flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={allowWrite && canWrite}
              disabled={!canWrite}
              onChange={(e) => setAllowWrite(e.target.checked)}
            />
            <span>
              Also create and delete goals, funnels and segments, and refresh insights
              {!canWrite && <span className="block text-xs text-muted">Needs the admin role in this workspace.</span>}
            </span>
          </label>
        )}
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="secondary" disabled={busy} onClick={() => decide(false)}>
          Decline
        </Button>
        <Button loading={busy} disabled={!org} onClick={() => decide(true)}>
          Allow access
        </Button>
      </div>
      <p className="text-xs text-muted">You can disconnect the app at any time from your account settings.</p>
    </div>
  );
}
