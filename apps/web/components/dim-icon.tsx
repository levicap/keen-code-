import type { ReactNode } from "react";

// Small recognisable marks for breakdown values: browsers, operating systems,
// device types and traffic sources. Inline SVG only (the dashboard's CSP
// blocks outside images such as favicons); anything unknown gets a neutral
// first-letter badge.

const box = "size-4 shrink-0";

function Circle({ color, children }: { color: string; children?: ReactNode }) {
  return (
    <svg viewBox="0 0 16 16" className={box} aria-hidden>
      <circle cx="8" cy="8" r="8" fill={color} />
      {children}
    </svg>
  );
}

function Letter({
  text,
  bg,
  fg = "#fff",
}: {
  text: string;
  bg: string;
  fg?: string;
}) {
  return (
    <svg viewBox="0 0 16 16" className={box} aria-hidden>
      <rect width="16" height="16" rx="4" fill={bg} />
      <text
        x="8"
        y="11.6"
        textAnchor="middle"
        fontSize="10"
        fontWeight="700"
        fontFamily="system-ui, sans-serif"
        fill={fg}
      >
        {text}
      </text>
    </svg>
  );
}

function Stroke({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${box} text-muted`}
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}

const GLOBE =
  "M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18";

const APPLE = (
  <svg viewBox="0 0 24 24" className={box} fill="currentColor" aria-hidden>
    <path d="M16.4 12.6c0-2.5 2-3.7 2.1-3.8-1.2-1.7-3-1.9-3.6-2-1.5-.2-3 .9-3.8.9-.8 0-2-.9-3.3-.9-1.7 0-3.3 1-4.2 2.5-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8s2 .8 3.3.8c1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9-.1 0-2.8-1-2.8-4.1zM14 5.1c.7-.9 1.2-2 1-3.1-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.6 2.9-1.4z" />
  </svg>
);

const GOOGLE = (
  <svg viewBox="0 0 48 48" className={box} aria-hidden>
    <path
      fill="#EA4335"
      d="M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.8-6.8C35.9 2.4 30.5 0 24 0 14.6 0 6.5 5.4 2.6 13.2l8 6.2C12.4 13.7 17.7 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M47 24.5c0-1.6-.2-3.1-.4-4.5H24v9h12.9c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 7.2-10.4 7.2-17.7z"
    />
    <path
      fill="#FBBC05"
      d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.1.8-4.6l-8-6.2C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.9-6.2z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-8 6.2C6.5 42.6 14.6 48 24 48z"
    />
  </svg>
);

const GITHUB = (
  <svg viewBox="0 0 24 24" className={box} fill="currentColor" aria-hidden>
    <path d="M12 .5a12 12 0 00-3.8 23.4c.6.1.8-.3.8-.6v-2.1c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1.1-.8.1-.7.1-.7 1.2.1 1.9 1.2 1.9 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 016 0C17.3 4.7 18.3 5 18.3 5c.7 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0012 .5z" />
  </svg>
);

const X_LOGO = (
  <svg viewBox="0 0 24 24" className={box} fill="currentColor" aria-hidden>
    <path d="M18.2 2h3.4l-7.4 8.5L23 22h-6.8l-5.3-7-6.1 7H1.4l7.9-9.1L1 2h7l4.8 6.4L18.2 2zm-1.2 18h1.9L7.1 4H5.1l11.9 16z" />
  </svg>
);

// Threads: its "@"-like mark, in ink so it reads in both themes.
const THREADS = (
  <svg
    viewBox="0 0 24 24"
    className={box}
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    aria-hidden
  >
    <path d="M17.5 8.2C16.6 5.4 14.6 3.5 12 3.5 7.6 3.5 4.5 7 4.5 12s3.1 8.5 7.5 8.5c3.4 0 6.2-2 6.2-5 0-3.4-3.6-4.4-6.3-3.6-2 .6-2.6 2.6-1.6 3.8 1.3 1.6 4.5 1.1 5.1-2 .4-2-.3-4.2-2.6-4.6-1.3-.2-2.4.2-3 .9" />
  </svg>
);

const WINDOWS = (
  <svg viewBox="0 0 16 16" className={box} aria-hidden>
    <path
      fill="#0078D4"
      d="M0 2.2l6.5-.9v6.3H0zM7.3 1.2L16 0v7.6H7.3zM0 8.4h6.5v6.3L0 13.8zM7.3 8.4H16V16l-8.7-1.2z"
    />
  </svg>
);

const CHROME = (
  <svg viewBox="0 0 16 16" className={box} aria-hidden>
    <path
      fill="#DB4437"
      d="M8 0a8 8 0 016.9 4H8a4 4 0 00-3.8 2.7L1.9 2.8A8 8 0 018 0z"
    />
    <path
      fill="#0F9D58"
      d="M1.9 2.8l2.3 3.9A4 4 0 007 11.9l-2.3 3.9A8 8 0 011.9 2.8z"
    />
    <path
      fill="#FFCD40"
      d="M14.9 4A8 8 0 014.7 15.8L7 11.9A4 4 0 0011.5 6L14.9 4z"
    />
    <circle cx="8" cy="8" r="3" fill="#4285F4" stroke="#fff" strokeWidth="1" />
  </svg>
);

const ANDROID = (
  <svg viewBox="0 0 16 16" className={box} aria-hidden>
    <path
      fill="#3DDC84"
      d="M2 11a6 6 0 0112 0zM4.6 5.6L3.4 3.6M11.4 5.6l1.2-2"
      stroke="#3DDC84"
      strokeWidth="1"
      strokeLinecap="round"
    />
    <circle cx="5.5" cy="8.8" r=".8" fill="#fff" />
    <circle cx="10.5" cy="8.8" r=".8" fill="#fff" />
  </svg>
);

function browserIcon(v: string): ReactNode {
  const s = v.toLowerCase();
  if (s.includes("chrome") && !s.includes("edge")) return CHROME;
  if (s.includes("firefox"))
    return (
      <Circle color="#FF7139">
        <circle cx="8" cy="8" r="4" fill="#7542E5" />
      </Circle>
    );
  if (s.includes("safari"))
    return (
      <Circle color="#1B8FF0">
        <path d="M11 5L7 7 5 11l4-2z" fill="#fff" />
      </Circle>
    );
  if (s.includes("edge"))
    return (
      <Circle color="#0C8E8F">
        <circle cx="9.5" cy="9" r="3.5" fill="#35C1F1" />
      </Circle>
    );
  if (s.includes("opera"))
    return (
      <Circle color="#FF1B2D">
        <ellipse cx="8" cy="8" rx="2.4" ry="4.6" fill="#fff" />
      </Circle>
    );
  if (s.includes("samsung"))
    return (
      <Circle color="#7B5BF0">
        <circle
          cx="8"
          cy="8"
          r="3.4"
          fill="none"
          stroke="#fff"
          strokeWidth="1.6"
        />
      </Circle>
    );
  if (s.includes("brave")) return <Letter text="B" bg="#FB542B" />;
  return null;
}

function osIcon(v: string): ReactNode {
  const s = v.toLowerCase();
  if (s.includes("windows")) return WINDOWS;
  if (s.includes("mac") || s === "ios" || s.includes("ipados")) return APPLE;
  if (s.includes("android")) return ANDROID;
  if (s.includes("chrome")) return CHROME;
  if (s.includes("linux") || s.includes("ubuntu"))
    return <Letter text="L" bg="#1f2937" fg="#FCC624" />;
  return null;
}

function deviceIcon(v: string): ReactNode {
  const s = v.toLowerCase();
  if (s === "mobile")
    return (
      <Stroke d="M8 3h8a1 1 0 011 1v16a1 1 0 01-1 1H8a1 1 0 01-1-1V4a1 1 0 011-1zm3 15h2" />
    );
  if (s === "tablet")
    return (
      <Stroke d="M6 3h12a1 1 0 011 1v16a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1zm5 15h2" />
    );
  if (s === "desktop") return <Stroke d="M3 5h18v11H3zM9 20h6m-3-4v4" />;
  return null;
}

// Sources are matched on their name or the referrer domain.
function sourceIcon(v: string): ReactNode {
  const s = v.toLowerCase();
  if (s === "direct" || s === "(none)") return <Stroke d={GLOBE} />;
  if (s.includes("google")) return GOOGLE;
  if (s.includes("github")) return GITHUB;
  if (s === "x" || s.includes("twitter") || s === "t.co" || s.includes("x.com"))
    return X_LOGO;
  if (s.includes("facebook") || s === "fb")
    return <Letter text="f" bg="#1877F2" />;
  if (s.includes("threads")) return THREADS;
  if (s.includes("instagram")) return <Letter text="◎" bg="#E1306C" />;
  if (s.includes("linkedin")) return <Letter text="in" bg="#0A66C2" />;
  if (s.includes("reddit"))
    return (
      <Circle color="#FF4500">
        <circle cx="8" cy="9" r="3.4" fill="#fff" />
      </Circle>
    );
  if (s.includes("youtube")) return <Letter text="▶" bg="#FF0000" />;
  if (s.includes("bing")) return <Letter text="b" bg="#008373" />;
  if (s.includes("duckduckgo"))
    return (
      <Circle color="#DE5833">
        <circle cx="8" cy="7" r="3" fill="#fff" />
      </Circle>
    );
  if (s.includes("product hunt") || s.includes("producthunt"))
    return <Letter text="P" bg="#DA552F" />;
  if (s.includes("hacker news") || s.includes("ycombinator"))
    return <Letter text="Y" bg="#FF6600" />;
  if (s.includes("chatgpt") || s.includes("openai"))
    return <Letter text="✦" bg="#10A37F" />;
  if (s.includes("newsletter") || s.includes("email") || s.includes("mail"))
    return <Stroke d="M3 6h18v12H3zM3 6l9 7 9-7" />;
  if (s.includes("tiktok")) return <Letter text="♪" bg="#111" />;
  if (s.includes("pinterest")) return <Letter text="P" bg="#E60023" />;
  if (s.includes("yahoo")) return <Letter text="Y" bg="#6001D2" />;
  return null;
}

export type IconDim =
  "browser" | "os" | "device" | "source" | "referrer" | "medium" | "campaign";

// DimIcon returns the mark for a value, or a letter badge as a fallback.
export function DimIcon({ dim, value }: { dim: IconDim; value: string }) {
  const icon =
    dim === "browser"
      ? browserIcon(value)
      : dim === "os"
        ? osIcon(value)
        : dim === "device"
          ? deviceIcon(value)
          : dim === "source" || dim === "referrer"
            ? sourceIcon(value)
            : null;
  if (icon) return <span className="flex shrink-0 items-center">{icon}</span>;
  const first = (value || "?")
    .replace(/^www\./, "")
    .charAt(0)
    .toUpperCase();
  return (
    <span
      aria-hidden
      className="flex size-4 shrink-0 items-center justify-center rounded bg-surface-2 text-[9px] font-bold text-muted"
    >
      {first}
    </span>
  );
}

export const ICON_DIMS = new Set<string>([
  "browser",
  "os",
  "device",
  "source",
  "referrer",
  "medium",
  "campaign",
]);
