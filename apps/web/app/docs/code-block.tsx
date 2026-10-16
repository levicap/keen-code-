"use client";

import { useState } from "react";

// A code sample with a copy button. Code blocks stay dark in both themes.
export function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="group relative my-4 overflow-hidden rounded-xl bg-[#1a1a19] font-mono text-[13px] leading-[1.65] text-[#e9e7e1]">
      {lang && (
        <span className="absolute top-2.5 left-4 font-sans text-[10.5px] font-semibold tracking-[0.06em] text-[#8a8983] uppercase">
          {lang}
        </span>
      )}
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(code).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
        className="absolute top-2 right-2 h-7 rounded-[7px] bg-white/10 px-2.5 font-sans text-[11.5px] font-semibold text-[#e9e7e1] opacity-0 transition-opacity group-hover:opacity-100 hover:bg-white/15 focus:opacity-100 [@media(hover:none)]:opacity-100"
      >
        {copied ? "Copied" : "Copy"}
      </button>
      <pre className="overflow-x-auto px-4 pt-8 pb-4">
        <code>{code}</code>
      </pre>
    </div>
  );
}
