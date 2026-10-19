// Questions people (and AI assistants) ask about Keen Analytics. Shown on the
// landing page, published as FAQPage structured data and in /llms.txt, so
// keep every answer factual, self-contained and in plain words.

export const FAQ: { q: string; a: string }[] = [
  {
    q: "What is Keen Analytics?",
    a: "Keen Analytics is cookie-free website analytics that shows which traffic brings revenue. It links visits to payments from Stripe and in-app purchases from RevenueCat, so you can see which sources, campaigns and pages bring paying customers, not just visitors.",
  },
  {
    q: "How is Keen Analytics different from Google Analytics?",
    a: "Keen Analytics sets no cookies by default, never stores IP addresses and doesn't follow people across sites. Visitors are counted with a hash that changes every day, and groups too small to be anonymous are hidden. Revenue attribution, funnels, journeys, heatmaps, visit replays and a live visitor globe are built in, the dashboard is simpler, and the single tracking script is about 1.2 KB. It's a privacy-first Google Analytics alternative focused on what brings revenue.",
  },
  {
    q: "Does Keen Analytics have heatmaps and session replays?",
    a: "Yes. Heatmaps show where visitors click on each page and how far they scroll; they're optional, switched on in Settings, and record only click positions, never text or form input. Visit replays play back a visit step by step, page by page, from the events Keen Analytics already records, without recording anyone's screen.",
  },
  {
    q: "Does Keen Analytics use cookies?",
    a: "No, not by default. In the default mode a visitor is recognised for one day without cookies or local storage. Sites that want multi-day attribution can turn on first-party storage, which keeps a random ID in the browser; that mode may need consent in some places.",
  },
  {
    q: "How does revenue attribution work?",
    a: "The script gives each visit a short-lived reference. Stripe Payment Links on your pages get it automatically; for Stripe Checkout, pass it as client_reference_id. For apps, pass it to RevenueCat as the keen_ref subscriber attribute. When the payment arrives, Keen Analytics credits it to the visit that first brought the customer (first-touch attribution).",
  },
  {
    q: "Which payment providers are supported?",
    a: "Stripe, connected with a read-only restricted key, and RevenueCat, which covers App Store, Google Play and web subscriptions. Keen Analytics stores amounts, currencies, products and a hashed customer reference, never names, emails or card details.",
  },
  {
    q: "How do I install it?",
    a: "Add one script tag to your site, or install the keen-analytics npm package for React, Vue and other JavaScript frameworks. Optional extras such as Core Web Vitals and heatmaps are switched on in Settings; the same tag loads them, so you never edit your site again. Your backend can also send events with an API key. Data appears within seconds.",
  },
  {
    q: "Will it slow down my website?",
    a: "No. The script is about 1.2 KB, loads with defer, and sends data in the background (fetch with keepalive, then the browser's sendBeacon API) so it never blocks the page. Web Vitals and heatmaps add a small file only on sites that turn them on.",
  },
  {
    q: "Is bot and spam traffic filtered out?",
    a: "Yes. Known bots and crawlers, referrer spam and traffic from data-center networks are excluded from human analytics. Bots and AI crawlers have their own report; crawlers that do not run JavaScript require server-side forwarding.",
  },
  {
    q: "What data does Keen Analytics collect?",
    a: "Pages viewed, the referring website, UTM campaign tags, country and region, device type, browser and operating system family, scroll depth and custom events you send. It never stores IP addresses, full user-agent strings, full referrer URLs or personal details.",
  },
  {
    q: "Can I ask an AI assistant about my analytics?",
    a: "Yes. Keen Analytics runs an MCP server, so Claude, Cursor and other AI assistants can answer questions about your traffic, sources, pages, goals and revenue with a read-only API key.",
  },
  {
    q: "What are badges?",
    a: "Ways to stay close to your numbers. Badges unlock as your site reaches milestones (first visit, 1,000 visitors, first sale…).",
  },
  {
    q: "Can I show my live visitor count on my site?",
    a: "Yes, if you choose to. Turn on the live badge in your site settings and embed a small image that shows how many people are on your site right now. It shows only that one number.",
  },
  {
    q: "Can I share my stats publicly?",
    a: "Yes. Each site can have a public, read-only dashboard link that anyone can open without an account. You choose whether it includes revenue.",
  },
];
