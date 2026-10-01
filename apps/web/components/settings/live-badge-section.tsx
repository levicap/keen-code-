"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card } from "@/components/ui";
import { API_URL, api, type Site } from "@/lib/api";
import { useSubmit } from "@/lib/forms";
import { keys } from "@/lib/queries";
import { SITE_URL } from "@/lib/site";

// Live badge: an image the site can embed showing how many people are on it
// right now ("23 online now · Keen Analytics"), linking back to Keen.

function CopyCode({ label, code }: { label: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted">{label}</span>
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(code).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            })
          }
          className="text-xs font-semibold text-accent hover:underline"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-lg bg-surface-2 p-3 font-mono text-xs leading-relaxed">{code}</pre>
    </div>
  );
}

export function LiveBadgeSection({ site, disabled }: { site: Site; disabled: boolean }) {
  const qc = useQueryClient();
  const s = useSubmit();
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const src = `${API_URL}/api/v1/badge/${site.public_id}.svg${theme === "dark" ? "?theme=dark" : ""}`;
  const link = `${SITE_URL}/?ref=badge`;
  const html = `<a href="${link}" target="_blank" rel="noopener">\n  <img src="${src}" alt="People on this site right now" height="28">\n</a>`;
  const md = `[![People on this site right now](${src})](${link})`;

  const toggle = (on: boolean) =>
    s.run(async () => {
      const updated = await api<Site>("PATCH", `/api/v1/sites/${site.id}`, { badge_enabled: on });
      qc.setQueryData(keys.site(site.id), updated);
    });

  return (
    <Card className="rounded-xl p-6 shadow-sm">
      <h2 className="font-semibold">Live badge</h2>
      <p className="mt-1 text-sm text-muted">
        Show visitors how many people are on your site right now. It shows only that one number, updates about every 30 seconds, and
        links to Keen Analytics.
      </p>
      <div className="mt-5 flex flex-col gap-5">
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            disabled={disabled || s.pending}
            checked={site.badge_enabled}
            onChange={(e) => toggle(e.target.checked)}
          />
          <span>
            <span className="font-medium">Turn on the live badge</span>
            <span className="block text-muted">While it&rsquo;s off, the badge shows a dash instead of a number.</span>
          </span>
        </label>
        {s.error && <Alert>{s.error}</Alert>}

        {site.badge_enabled && (
          <>
            <div className="flex flex-wrap items-center gap-4">
              <div
                className={
                  theme === "dark"
                    ? "rounded-xl bg-[#0d0e12] px-5 py-4"
                    : "rounded-xl border border-border bg-white px-5 py-4"
                }
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- the live badge itself, as sites embed it */}
                <img src={src} alt="Live badge preview" height={28} />
              </div>
              <div className="flex rounded-lg border border-border bg-surface-2/60 p-0.5 text-xs font-medium">
                {(["light", "dark"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTheme(t)}
                    aria-pressed={theme === t}
                    className={theme === t ? "rounded-md bg-surface px-2.5 py-1 shadow-sm" : "px-2.5 py-1 text-muted hover:text-text"}
                  >
                    {t === "light" ? "Light" : "Dark"}
                  </button>
                ))}
              </div>
            </div>
            <CopyCode label="HTML" code={html} />
            <CopyCode label="Markdown (README, docs)" code={md} />
          </>
        )}
        {!site.badge_enabled && !disabled && (
          <Button variant="secondary" className="self-start" loading={s.pending} onClick={() => toggle(true)}>
            Get the badge
          </Button>
        )}
      </div>
    </Card>
  );
}
