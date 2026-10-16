"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Spinner } from "@/components/ui";
import { api } from "@/lib/api";

type Grant = {
  id: string;
  client_name: string;
  organization_id: string;
  organization_name: string;
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
};

const when = (iso: string) => new Date(iso).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });

// ConnectedApps lists the AI assistants (MCP clients) the user connected with
// OAuth, and disconnects them.
export function ConnectedApps() {
  const qc = useQueryClient();
  const grants = useQuery({
    queryKey: ["oauth-grants"],
    queryFn: async () => (await api<{ grants: Grant[] }>("GET", "/api/v1/oauth/grants")).grants,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api("DELETE", `/api/v1/oauth/grants/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["oauth-grants"] }),
  });

  return (
    <Card className="mb-6 p-6">
      <h2 className="font-medium">Connected apps</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted">
        AI assistants you connected to Keen Analytics over MCP. Each one acts as you in one workspace. Disconnecting stops it
        immediately.
      </p>
      {grants.error && <Alert>{grants.error.message}</Alert>}
      {revoke.error && <Alert>{revoke.error.message}</Alert>}
      {grants.isPending && <Spinner />}
      {grants.data?.length === 0 && <p className="mt-4 text-sm text-muted">No apps connected.</p>}
      {grants.data && grants.data.length > 0 && (
        <ul className="mt-4 divide-y divide-border rounded-xl border border-border">
          {grants.data.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="truncate font-medium">{g.client_name}</div>
                <div className="text-xs text-muted">
                  {g.organization_name} · {g.scopes.includes("write") ? "Read and change" : "Read only"} · connected {when(g.created_at)}
                  {g.last_used_at && ` · last used ${when(g.last_used_at)}`}
                </div>
              </div>
              <Button variant="secondary" className="h-8" loading={revoke.isPending && revoke.variables === g.id} onClick={() => revoke.mutate(g.id)}>
                Disconnect
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
