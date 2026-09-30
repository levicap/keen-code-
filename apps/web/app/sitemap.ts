import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// The public pages. Update when adding a marketing or docs page.
export default function sitemap(): MetadataRoute.Sitemap {
  const page = (path: string, priority: number, changeFrequency: "weekly" | "monthly") => ({
    url: `${SITE_URL}${path}`,
    lastModified: new Date(),
    changeFrequency,
    priority,
  });
  return [page("/", 1, "weekly"), page("/docs", 0.8, "monthly"), page("/docs/guide", 0.8, "monthly"), page("/signup", 0.5, "monthly"), page("/terms", 0.3, "monthly")];
}
