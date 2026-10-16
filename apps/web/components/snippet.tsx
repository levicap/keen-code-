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
        <pre className="overflow-x-auto rounded-xl bg-[#1a1a19] p-4 pr-24 font-mono text-[13px] leading-relaxed text-[#e9e7e1]">
          {code}
        </pre>
        <Button
          variant="secondary"
          className="absolute top-3 right-3 h-8 border-0 px-3 text-[13px]"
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
