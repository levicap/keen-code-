"use client";

import { useState } from "react";

// A code sample with a copy button.
export function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="group relative my-4 overflow-hidden rounded-xl border border-border bg-[#0f1117] text-[13px] leading-relaxed text-slate-200">
      {lang && (
        <span className="absolute top-2 left-3 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">{lang}</span>
      )}
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(code).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
        className="absolute top-2 right-2 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-semibold text-slate-300 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-white/10 focus:opacity-100"
      >
        {copied ? "Copied" : "Copy"}
      </button>
      <pre className="overflow-x-auto px-4 pt-7 pb-4">
        <code>{code}</code>
      </pre>
    </div>
  );
}
