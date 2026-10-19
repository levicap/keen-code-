// Server-only transport. No browser tracker code or framework imports here.
export const SDK_VERSION = "0.2.0";

export function eligiblePage(request) {
  const url = new URL(request.url);
  const h = request.headers;
  return request.method === "GET" && !/^\/(?:api|_next)(?:\/|$)/.test(url.pathname)
    && !/\.(?:js|mjs|css|map|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|json|xml|txt|pdf|mp4|webm)$/i.test(url.pathname)
    && !/^\/(?:healthz?|readyz?|livez)(?:\/|$)/.test(url.pathname)
    && !h.has("next-router-prefetch") && !h.has("rsc") && !url.searchParams.has("_rsc")
    && !/prefetch/i.test([h.get("purpose"), h.get("sec-purpose")].join(" "))
    && h.get("sec-gpc") !== "1";
}

export function createKeenServer(options = {}) {
  if (typeof window !== "undefined") throw new Error("keen-analytics/server is server-only");
  const env = typeof process !== "undefined" ? process.env : {};
  const host = options.host ?? env.KEEN_COLLECTOR_URL;
  const site = options.site ?? env.KEEN_SITE_ID;
  const key = options.key ?? env.KEEN_CRAWLER_KEY;
  const fetcher = options.fetch ?? globalThis.fetch;
  let checkedAt = 0;
  let checking;

  function configured() {
    if (!host || !site || !/^keen_sk_[a-z2-7]{52}$/.test(key || "")) return false;
    try {
      const u = new URL(host);
      return !u.username && !u.password && !u.search && !u.hash && u.pathname === "/"
        && (u.protocol === "https:" || (u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)));
    } catch { return false; }
  }
  async function post(endpoint, body) {
    if (!configured()) return { ok: false, code: "configuration" };
    try {
      const response = await fetcher(host.replace(/\/$/, "") + endpoint, {
        method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(body), redirect: "error", cache: "no-store",
        signal: AbortSignal.timeout(Math.max(100, Math.min(options.timeoutMs ?? 1500, 5000))),
      });
      if (!response.ok) return { ok: false, code: `http_${response.status}` };
      return { ok: true, ...await response.json() };
    } catch { return { ok: false, code: "network" }; }
  }
  async function checkConnection(hostname, runtime = false) {
    // Idempotent connectivity check; it never writes a bot/human event.
    return post("/api/v1/bot-connection", { hostname, site, sdk_version: SDK_VERSION, runtime });
  }
  async function heartbeat(hostname) {
    if (Date.now() - checkedAt < 5 * 60_000) return;
    if (!checking) checking = checkConnection(hostname, true).then(result => {
      if (result.ok) checkedAt = Date.now();
      return result;
    }).finally(() => { checking = undefined; });
    return checking;
  }
  async function reportRequest(request) {
    try {
      if (!eligiblePage(request) || !configured()) return { ok: true, skipped: true };
      const url = new URL(request.url);
      // Next.js can use an internal bind address in request.url. Host is the
      // requested virtual host; the collector checks it against this site's
      // registered domains. Never use arbitrary X-Forwarded-Host here.
      const hostHeader = request.headers.get("host");
      const hostname = hostHeader && /^[a-z0-9.\-:[\]]+$/i.test(hostHeader)
        ? new URL(`http://${hostHeader}`).hostname : url.hostname;
      await heartbeat(hostname);
      // Never trust caller-supplied X-Forwarded-For by default. A deployment
      // must supply a trusted address resolver; otherwise verification is off.
      const clientIP = options.clientIP ? await options.clientIP(request) : "";
      return await post("/api/v1/bot-events", { hostname,
        path: url.pathname, user_agent: (request.headers.get("user-agent") || "").slice(0, 2048),
        client_ip: clientIP || "", sdk_version: SDK_VERSION });
    } catch { return { ok: false, code: "request" }; }
  }
  return { checkConnection, reportRequest };
}
