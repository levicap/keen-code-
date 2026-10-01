import { FAQ } from "@/lib/faq";
import { DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";

// /llms.txt (https://llmstxt.org): a plain-Markdown summary of the product
// for AI assistants and answer engines, with links to the pages to read.
export const dynamic = "force-static";

export function GET() {
  const body = `# ${SITE_NAME}

> ${DESCRIPTION}

${SITE_NAME} is privacy-friendly web analytics for businesses that want to know which traffic makes money. It connects website visits to revenue from Stripe and RevenueCat without cookies, fingerprinting or storing IP addresses.

Key facts:

- No cookies by default; visitors are counted with a hash that changes daily. IP addresses are never stored.
- Revenue attribution: payments from Stripe and in-app purchases from RevenueCat (App Store, Google Play, web) are credited to the source, campaign and page that first brought the customer.
- Reports: traffic sources, UTM campaigns, pages, scroll depth, countries, devices, goals, funnels, user journeys, Core Web Vitals, a live 3D visitor globe and automatic insights.
- Privacy: groups too small to be anonymous are hidden; bots, referrer spam and data-center traffic are filtered out.
- Install: one script tag (about 1 KB), or the keen-analytics npm package for React, Vue and other frameworks; server-side events API.
- Public read-only dashboards can be shared by link.
- Engagement: milestone badges and levels, Keen Wrapped (a shareable month or year in review), Forecast Duel (team predictions of weekly visitors and revenue, scored on accuracy) and an optional live "online now" badge for websites.

## Docs

- [Install guide](${SITE_URL}/docs): script tag, npm package, custom events, Stripe and server-side events.
- [Using ${SITE_NAME}](${SITE_URL}/docs/guide): every report, goals, funnels, journeys, privacy settings.

## FAQ

${FAQ.map((f) => `### ${f.q}\n\n${f.a}`).join("\n\n")}

## Optional

- [Home page](${SITE_URL}/)
- [Sign up](${SITE_URL}/signup)
`;
  return new Response(body, {
    headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
