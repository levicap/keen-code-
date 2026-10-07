// Public facts about the marketing site, used for SEO metadata.

// The canonical address of the public website (landing page and docs), e.g.
// https://getkeen.cc. Used for canonical links, the sitemap and social
// previews; set it per deployment.
// Production builds default to the live site, so a missing variable can't
// leak localhost into canonical links, the sitemap or the live badge link.
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || (process.env.NODE_ENV === "production" ? "https://www.getkeen.cc" : "http://localhost:3000")
).replace(/\/+$/, "");

// Keen Analytics tracks its own site. The host is the collector (it serves
// /js/a.js), not the dashboard. Set NEXT_PUBLIC_KEEN_SITE_ID to "" to turn it off.
export const KEEN_SITE_ID = process.env.NEXT_PUBLIC_KEEN_SITE_ID ?? "4v6pq6ngkrl2jxuk";
export const KEEN_HOST = (process.env.NEXT_PUBLIC_KEEN_HOST ?? "https://c.getkeen.cc").replace(/\/+$/, "");

export const SITE_NAME = "Keen Analytics";
export const TAGLINE = "See which traffic makes you money";
// The home page's <title>: brand first, then what people search for (~55 characters).
export const SEO_TITLE = "Keen Analytics: Cookie-Free Analytics That Shows Revenue";
// Shown under the title in search results: keep it near 155 characters.
export const DESCRIPTION =
  "Keen Analytics is privacy-first, cookie-free web analytics that shows which sources, campaigns and pages bring revenue. A simple Google Analytics alternative.";

// Search terms the site is about. Search engines mostly ignore the keywords
// tag; the same terms are worked into titles, headings, copy and the FAQ.
export const KEYWORDS = [
  "Keen Analytics",
  "Keen analytics",
  "getkeen",
  "privacy-first analytics",
  "cookieless analytics",
  "cookie-free web analytics",
  "website analytics without cookies",
  "GDPR-friendly analytics",
  "Google Analytics alternative",
  "Plausible alternative",
  "Fathom alternative",
  "revenue analytics",
  "revenue attribution",
  "marketing attribution",
  "UTM tracking",
  "Stripe analytics",
  "RevenueCat analytics",
  "SaaS analytics",
  "conversion funnels",
  "user journeys",
  "heatmaps",
  "visit replays",
  "Core Web Vitals",
  "real-time analytics",
  "MCP analytics",
];
