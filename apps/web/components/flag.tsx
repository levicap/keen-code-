import { cx } from "./ui";
import { canonicalCountry } from "@/lib/stats";

// Flag shows a country's flag as a small same-origin SVG (public/flags,
// copied from flag-icons), so it looks the same on every system; Windows has
// no flag emoji. Unknown codes get a neutral globe.
export function Flag({ code, className }: { code: string | undefined | null; className?: string }) {
  const c = canonicalCountry((code ?? "").toUpperCase()).toLowerCase();
  if (!/^[a-z]{2}$/.test(c)) {
    return (
      <span aria-hidden className={cx("inline-flex h-3 w-4 shrink-0 items-center justify-center text-[10px] leading-none", className)}>
        🌐
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- tiny static flag
    <img
      src={`/flags/${c}.svg`}
      alt=""
      aria-hidden
      width={16}
      height={12}
      loading="lazy"
      className={cx("inline-block h-3 w-4 shrink-0 rounded-[2px] object-cover shadow-[0_0_0_1px_rgba(0,0,0,0.08)]", className)}
    />
  );
}
