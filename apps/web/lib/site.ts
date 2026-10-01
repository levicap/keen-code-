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
export const DESCRIPTION =
  "Simple, cookie-free analytics that shows which traffic brings revenue. Connect Stripe, spot where people drop off and get clear answers, without tracking anyone.";
