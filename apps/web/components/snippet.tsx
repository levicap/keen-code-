"use client";

import { useState } from "react";
import { trackingSnippet, type Site } from "@/lib/api";
import { Button } from "./ui";

export function InstallSnippet({ site }: { site: Site }) {
  const code = trackingSnippet(site);
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        Paste this into the <code className="font-mono text-text">&lt;head&gt;</code> of every page on{" "}
        <span className="font-medium text-text">{site.domains[0]}</span>. It’s about 1.2 KB, sets no cookies and
        collects no personal data. It’s the only tag you need: Web Vitals and heatmaps load through it when you turn
        them on in Settings.
      </p>
      <div className="relative">
        <pre className="overflow-x-auto rounded-md border border-border bg-surface-2 p-3 pr-20 font-mono text-xs leading-relaxed">
          {code}
        </pre>
        <Button
          variant="secondary"
          className="absolute top-2 right-2 h-7 px-2 text-xs"
          onClick={async () => {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </div>
  );
}
