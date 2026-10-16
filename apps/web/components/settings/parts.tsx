import type { ChangeEvent, ReactNode } from "react";
import { Card, cx } from "@/components/ui";

// Shared building blocks for the site settings tabs.

// Dark code block, as in the docs and install guide.
export const codeBlock =
  "overflow-x-auto rounded-xl bg-[#1a1a19] p-3.5 font-mono text-[12.5px] leading-relaxed text-[#e9e7e1]";

// SettingsCard is one settings group: a card with a 16px title, an optional
// one-line description and optional actions on the right of the title.
export function SettingsCard({
  title,
  description,
  actions,
  icon,
  className,
  titleClassName,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  icon?: ReactNode;
  className?: string;
  titleClassName?: string;
  children?: ReactNode;
}) {
  return (
    <Card className={cx("flex flex-col gap-4 p-5 sm:p-6", className)}>
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-3">
          {icon}
          <h2 className={cx("min-w-0 flex-1 text-base font-semibold", titleClassName)}>{title}</h2>
          {actions}
        </div>
        {description && <p className="text-[13.5px] leading-normal text-muted">{description}</p>}
      </div>
      {children}
    </Card>
  );
}

// SwitchRow is a checkbox drawn as a switch, with a title and a hint.
export function SwitchRow({
  checked,
  onChange,
  disabled,
  title,
  description,
  className,
}: {
  checked: boolean;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  disabled?: boolean;
  title: ReactNode;
  description?: ReactNode;
  className?: string;
}) {
  return (
    <label className={cx("flex items-start gap-3.5 text-sm", disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer", className)}>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={onChange} />
      <span
        aria-hidden
        className="relative mt-0.5 h-6 w-10 shrink-0 rounded-full bg-muted/35 transition-colors peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-(--ring) after:absolute after:top-[3px] after:left-[3px] after:size-[18px] after:rounded-full after:bg-white after:shadow-[0_1px_2px_rgba(0,0,0,0.2)] after:transition-transform peer-checked:after:translate-x-4 motion-reduce:after:transition-none"
      />
      <span className="min-w-0">
        <span className="block text-[14.5px] font-semibold">{title}</span>
        {description && <span className="mt-0.5 block text-[13.5px] leading-normal text-muted">{description}</span>}
      </span>
    </label>
  );
}

// StatusPill marks a connection's state.
export function StatusPill({ tone = "good", children }: { tone?: "good" | "neutral" | "warning"; children: ReactNode }) {
  return (
    <span
      className={cx(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-[3px] text-xs font-semibold whitespace-nowrap",
        tone === "good" && "bg-good-soft text-good",
        tone === "warning" && "bg-warning-soft text-warning",
        tone === "neutral" && "bg-surface-2 text-muted",
      )}
    >
      {children}
    </span>
  );
}

// BrandTile is the square logo tile on an integration card.
export function BrandTile({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span
      aria-hidden
      style={{ background: color }}
      className="flex size-9 shrink-0 items-center justify-center rounded-[10px] text-base font-bold text-white"
    >
      {children}
    </span>
  );
}
