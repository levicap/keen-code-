"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Alert, Button } from "@/components/ui";
import { SettingsCard, SwitchRow, codeBlock } from "@/components/settings/parts";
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
        <span className="text-[13px] font-semibold">{label}</span>
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(code).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            })
          }
          className="inline-flex h-8 items-center rounded-[9px] border border-border bg-surface px-3 text-[13px] font-semibold hover:bg-surface-2"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className={codeBlock}>{code}</pre>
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
    <SettingsCard
      title="Live badge"
      description="Show visitors how many people are on your site right now. It shows only that one number, updates about every 30 seconds, and links to Keen Analytics."
    >
      <div className="flex flex-col gap-5">
        <SwitchRow
          disabled={disabled || s.pending}
          checked={site.badge_enabled}
          onChange={(e) => toggle(e.target.checked)}
          title="Turn on the live badge"
          description="While it’s off, the badge shows a dash instead of a number."
        />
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
              <div className="flex rounded-[10px] bg-surface-2 p-[3px] text-[12.5px] font-medium">
                {(["light", "dark"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTheme(t)}
                    aria-pressed={theme === t}
                    className={
                      theme === t
                        ? "h-7 rounded-lg bg-surface px-2.5 text-text shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                        : "h-7 rounded-lg px-2.5 text-muted hover:text-text"
                    }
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
    </SettingsCard>
  );
}
