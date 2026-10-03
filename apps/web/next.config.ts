import type { NextConfig } from "next";
import path from "node:path";

const isDev = process.env.NODE_ENV === "development";
const apiURL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080";
const basemap = process.env.NEXT_PUBLIC_BASEMAP_URL ?? "";
// Our own tracker (see lib/site.ts): loaded from and reporting to the collector.
const keenHost = process.env.NEXT_PUBLIC_KEEN_SITE_ID === "" ? "" : (process.env.NEXT_PUBLIC_KEEN_HOST ?? "https://c.getkeen.cc");
const origin = (u: string) => {
  try {
    return new URL(u).origin;
  } catch {
    return ""; // relative URL: same origin
  }
};
const secure = apiURL.startsWith("https://");

// The dashboard only talks to its own origin, the Keen Analytics API and (optionally)
// a basemap host. MapLibre runs its worker from /maplibre and builds images
// from blobs. Inline scripts are needed by Next.js without nonces; pages stay
// statically rendered.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} ${origin(keenHost)}`.trim(),
  "style-src 'self' 'unsafe-inline'",
  // The API serves the live badge image (shown as a preview in settings).
  `img-src 'self' blob: data: ${origin(apiURL)}`.trim(),
  "font-src 'self'",
  `connect-src 'self' ${origin(apiURL)} ${origin(basemap)} ${origin(keenHost)}`.replace(/\s+/g, " ").trim(),
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  // Visit replays show the site's live page in a sandboxed frame.
  `frame-src https:${isDev ? " http:" : ""}`,
  "frame-ancestors 'self'",
  ...(secure ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=(), browsing-topics=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(secure ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }] : []),
];

const nextConfig: NextConfig = {
  // Docker images use a self-contained server (NEXT_OUTPUT=standalone);
  // Netlify builds use its own runtime and leave this unset.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  // Trace dependencies from the monorepo root (pnpm workspace).
  outputFileTracingRoot: path.join(__dirname, "../.."),
  poweredByHeader: false,
  // Publish source maps so browser tools (and Lighthouse) can map the
  // minified code back to the source.
  productionBrowserSourceMaps: true,
  experimental: {
    // Put the (small) stylesheet in the HTML instead of a separate,
    // render-blocking request.
    inlineCss: true,
  },
  turbopack: {
    resolveAlias: {
      // Drop Next.js's legacy polyfills: every browser in our browserslist
      // supports what they add. See lib/no-polyfills.js.
      "../build/polyfills/polyfill-module": "./lib/no-polyfills.js",
      "next/dist/build/polyfills/polyfill-module": "./lib/no-polyfills.js",
    },
  },
  async headers() {
    // The dashboard and account flows are private: keep them out of search
    // results even if a link to them is found.
    const noindex = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];
    return [
      { source: "/(.*)", headers: securityHeaders },
      ...["/app/:path*", "/app", "/login", "/forgot-password", "/reset-password", "/invite", "/signup/complete", "/share/:path*"].map((source) => ({
        source,
        headers: noindex,
      })),
    ];
  },
};

export default nextConfig;
