// Public facts about the marketing site, used for SEO metadata.

// The canonical address of the public website (landing page and docs), e.g.
// https://getkeen.cc. Used for canonical links, the sitemap and social
// previews; set it per deployment.
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

// Keen Analytics tracks its own site. The host is the collector (it serves
// /js/a.js), not the dashboard. Set NEXT_PUBLIC_KEEN_SITE_ID to "" to turn it off.
export const KEEN_SITE_ID = process.env.NEXT_PUBLIC_KEEN_SITE_ID ?? "4v6pq6ngkrl2jxuk";
export const KEEN_HOST = (process.env.NEXT_PUBLIC_KEEN_HOST ?? "https://c.getkeen.cc").replace(/\/+$/, "");

export const SITE_NAME = "Keen Analytics";
export const TAGLINE = "Privacy-first revenue analytics";
export const DESCRIPTION =
  "Cookieless, privacy-first web analytics that shows which traffic sources, campaigns and pages bring revenue. Connect Stripe, find where visitors drop off, and get answers with checked numbers — without tracking people.";
