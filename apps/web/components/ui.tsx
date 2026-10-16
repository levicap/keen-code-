import Image from "next/image";
import Link from "next/link";
import mascot from "@/public/mascot/kee-k.webp";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

// compact hides the wordmark on phones (the mark stays), for tight headers.
export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <Link href="/" className={cx("inline-flex items-center gap-2 font-semibold tracking-tight", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- tiny static brand mark */}
      <img src="/logo.svg" alt="" width={28} height={28} className="size-7 shrink-0" />
      <span className={compact ? "max-sm:sr-only" : undefined}>Keen Analytics</span>
    </Link>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  loading?: boolean;
};

export function Button({ variant = "primary", loading, className, disabled, children, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cx(
        "inline-flex h-10 items-center justify-center gap-2 rounded-[11px] px-4 text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--ring) disabled:cursor-not-allowed disabled:opacity-60",
        variant === "primary" && "bg-accent text-on-accent hover:bg-accent-strong",
        variant === "secondary" && "border border-border bg-surface text-text hover:bg-surface-2",
        variant === "danger" && "bg-danger text-white shadow-sm hover:opacity-90",
        variant === "ghost" && "text-muted hover:bg-surface-2 hover:text-text",
        className,
      )}
    >
      {loading && <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
      {children}
    </button>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  htmlFor: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-[13px] font-semibold">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-sm text-danger" id={`${htmlFor}-error`}>
          {error}
        </p>
      ) : (
        hint && <p className="text-sm text-muted">{hint}</p>
      )}
    </div>
  );
}

const inputClass =
  "h-11 w-full rounded-xl border border-border bg-surface px-3.5 text-[14.5px] text-text placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-(--ring) aria-invalid:border-danger";

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={cx(inputClass, className)} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...rest} className={cx(inputClass, "pr-8", className)}>
      {children}
    </select>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx("rounded-[18px] border border-border bg-surface", className)}>{children}</div>
  );
}

export function Alert({ kind = "error", children }: { kind?: "error" | "info" | "success"; children: ReactNode }) {
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={cx(
        "rounded-xl px-4 py-3 text-sm",
        kind === "error" && "bg-danger-soft text-danger",
        kind !== "error" && "bg-accent-soft text-text",
      )}
    >
      {children}
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[28px] font-bold tracking-[-0.02em]">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-[14.5px] text-muted">{description}</p>}
      </div>
      {actions}
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted" role="status">
      <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />
      {label}…
    </div>
  );
}

// Kee, the Keen mascot. Decorative unless a label is given.
export function Mascot({ className, label, priority }: { className?: string; label?: string; priority?: boolean }) {
  return (
    <Image
      src={mascot}
      alt={label ?? ""}
      aria-hidden={label ? undefined : true}
      priority={priority}
      sizes="240px"
      className={cx("h-auto drop-shadow-[0_14px_20px_rgba(20,30,120,0.22)]", className)}
    />
  );
}

// Segmented: a compact tab control (one choice of a few), as on the dashboard panels.
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  size = "md",
  className,
}: {
  value: T;
  options: readonly { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  label: string;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={cx("inline-flex max-w-full gap-0.5 overflow-x-auto rounded-[10px] bg-surface-2 p-[3px]", className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cx(
              "shrink-0 rounded-lg px-2.5 font-medium whitespace-nowrap transition-colors",
              size === "sm" ? "h-7 text-[12.5px]" : "h-8 text-[13px]",
              active ? "bg-surface text-text shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-text",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
