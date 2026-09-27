"use client";

import { useEffect, useState } from "react";
import { cx } from "@/components/ui";

type Theme = "light" | "dark" | "system";
const KEY = "keen-theme";

// Applied before first paint (see app/layout.tsx) so the page never flashes
// the wrong theme. Keep in sync with apply().
export const themeScript = `try{var t=localStorage.getItem("${KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

function apply(t: Theme) {
  const el = document.documentElement;
  if (t === "system") delete el.dataset.theme;
  else el.dataset.theme = t;
  try {
    if (t === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, t);
  } catch {
    // Storage unavailable (private mode): the choice lasts for this page only.
  }
}

const ICONS: Record<Theme, string> = {
  light: "M12 3v2m0 14v2M5.6 5.6l1.4 1.4m10 10 1.4 1.4M3 12h2m14 0h2M5.6 18.4 7 17m10-10 1.4-1.4M16 12a4 4 0 11-8 0 4 4 0 018 0z",
  dark: "M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z",
  system: "M4 5h16v11H4zM8 20h8m-4-4v4",
};

const LABELS: Record<Theme, string> = { light: "Light", dark: "Dark", system: "System" };

// ThemeToggle switches between light, dark and the system setting.
export function ThemeToggle({ className }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>("system");
  useEffect(() => {
    const t = document.documentElement.dataset.theme;
    // Sync with the value the pre-paint script applied.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTheme(t === "light" || t === "dark" ? t : "system");
  }, []);

  return (
    <div
      role="radiogroup"
      aria-label="Colour theme"
      className={cx("inline-flex rounded-full border border-border bg-surface-2 p-0.5", className)}
    >
      {(["light", "system", "dark"] as Theme[]).map((t) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={theme === t}
          aria-label={LABELS[t]}
          title={`${LABELS[t]} theme`}
          onClick={() => {
            apply(t);
            setTheme(t);
          }}
          className={cx(
            "flex size-7 items-center justify-center rounded-full transition-colors",
            theme === t ? "bg-surface text-text shadow-sm" : "text-muted hover:text-text",
          )}
        >
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-4"
          >
            <path d={ICONS[t]} />
          </svg>
        </button>
      ))}
    </div>
  );
}
