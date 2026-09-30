import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// Private areas: the dashboard and account flows (they also send
// X-Robots-Tag: noindex, see next.config.ts) and public dashboards, which
// show customers' data.
const PRIVATE = ["/app/", "/login", "/forgot-password", "/reset-password", "/invite", "/signup/complete", "/share/"];

// AI search and assistant crawlers, welcomed explicitly so answer engines
// (ChatGPT, Claude, Perplexity, Gemini, Apple Intelligence…) can read and
// cite the public pages. Same rules as everyone else.
const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot-Extended",
  "Bingbot",
  "DuckAssistBot",
  "MistralAI-User",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: PRIVATE },
      { userAgent: AI_CRAWLERS, allow: ["/", "/llms.txt"], disallow: PRIVATE },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
