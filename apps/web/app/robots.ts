import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// Public pages are crawlable; the dashboard and account flows are private
// (they also send X-Robots-Tag: noindex, see next.config.ts).
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/app/", "/login", "/forgot-password", "/reset-password", "/invite", "/signup/complete"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
