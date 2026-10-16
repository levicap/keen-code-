"use client";

import { useState } from "react";
import { Button, Card } from "@/components/ui";
import { API_URL } from "@/lib/api";

const MCP_URL = `${API_URL}/api/v1/mcp`;

const CLIENTS: { name: string; snippet: string }[] = [
  {
    name: "Claude Code (OAuth: then run /mcp to sign in)",
    snippet: `claude mcp add --transport http keen ${MCP_URL}`,
  },
  {
    name: "Claude Code with an API key",
    snippet: `claude mcp add --transport http keen ${MCP_URL} \
  --header "Authorization: Bearer keen_sk_…"`,
  },
  {
    name: "Cursor / VS Code / others",
    snippet: `{
  "mcpServers": {
    "keen": {
      "url": "${MCP_URL}",
      "headers": { "Authorization": "Bearer keen_sk_…" }
    }
  }
}`,
  },
];

// MCPSection explains how to connect an AI assistant to this site's analytics.
export function MCPSection() {
  const [copied, setCopied] = useState(false);
  return (
    <Card className="mt-6 p-6">
      <h2 className="font-medium">AI assistants (MCP)</h2>
      <p className="mt-1 text-sm text-muted">
        Ask Claude, ChatGPT, Cursor or any MCP client about your traffic, sources,
        pages, goals and revenue, compare periods and filter by anything. Add the
        URL as a connector and sign in with OAuth (the connection covers the whole
        workspace, and admins can let it change goals, funnels and segments), or
        use an API key from above for read-only access to this site only.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <code className="rounded bg-surface-2 px-2 py-1 font-mono text-xs break-all">
          {MCP_URL}
        </code>
        <Button
          variant="secondary"
          className="h-7"
          onClick={() =>
            navigator.clipboard.writeText(MCP_URL).then(() => setCopied(true))
          }
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      {CLIENTS.map((c) => (
        <details key={c.name} className="mt-4 text-sm">
          <summary className="cursor-pointer text-muted hover:text-text">
            {c.name}
          </summary>
          <pre className="mt-2 overflow-x-auto rounded-md bg-surface-2 p-3 text-xs leading-relaxed">
            {c.snippet}
          </pre>
        </details>
      ))}
      <p className="mt-4 text-xs text-muted">
        Try: “Which sources brought the most visitors this month?” or “How did
        signups change compared with last week?”
      </p>
    </Card>
  );
}
