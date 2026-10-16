"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { SettingsCard, codeBlock } from "@/components/settings/parts";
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
    <SettingsCard
      title="AI assistants (MCP)"
      description="Ask Claude, ChatGPT, Cursor or any MCP client about your traffic, sources, pages, goals and revenue, compare periods and filter by anything. Add the URL as a connector and sign in with OAuth (the connection covers the whole workspace, and admins can let it change goals, funnels and segments), or use an API key from above for read-only access to this site only."
    >
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 rounded-[10px] bg-surface-2 px-3 py-2 font-mono text-[12.5px] break-all">
          {MCP_URL}
        </code>
        <Button
          variant="secondary"
          className="h-9"
          onClick={() =>
            navigator.clipboard.writeText(MCP_URL).then(() => setCopied(true))
          }
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      {CLIENTS.map((c) => (
        <details key={c.name} className="text-sm">
          <summary className="cursor-pointer font-medium text-muted hover:text-text">
            {c.name}
          </summary>
          <pre className={`mt-2 ${codeBlock}`}>
            {c.snippet}
          </pre>
        </details>
      ))}
      <p className="text-xs text-muted">
        Try: “Which sources brought the most visitors this month?” or “How did
        signups change compared with last week?”
      </p>
    </SettingsCard>
  );
}
