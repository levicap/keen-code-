import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// The public pages search engines should index. Everything else is private
// (/app) or blocked in robots.ts (login, invites, share links).
//
// Update `updated` when a page's content changes meaningfully: a date that
// changes on every build tells search engines nothing, and they learn to
// ignore it.
const PAGES: {
  path: string;
  updated: string;
  priority: number;
  changeFrequency: "weekly" | "monthly" | "yearly";
  images?: string[];
}[] = [
  {
    path: "/",
    updated: "2026-10-08",
    priority: 1,
    changeFrequency: "weekly",
    images: ["/opengraph-image", "/mascot/kee-k.png", "/mascot/earth.svg"],
  },
  { path: "/docs", updated: "2026-10-03", priority: 0.8, changeFrequency: "monthly" },
  { path: "/docs/guide", updated: "2026-10-07", priority: 0.8, changeFrequency: "monthly" },
  { path: "/signup", updated: "2026-09-29", priority: 0.5, changeFrequency: "monthly" },
  { path: "/terms", updated: "2026-09-30", priority: 0.3, changeFrequency: "yearly" },
  { path: "/privacy", updated: "2026-10-14", priority: 0.3, changeFrequency: "yearly" },
];

export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.map((p) => ({
    url: `${SITE_URL}${p.path}`,
    lastModified: new Date(`${p.updated}T00:00:00Z`),
    changeFrequency: p.changeFrequency,
    priority: p.priority,
    ...(p.images && { images: p.images.map((i) => `${SITE_URL}${i}`) }),
  }));
}
