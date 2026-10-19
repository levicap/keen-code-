var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/next.js
var next_exports = {};
__export(next_exports, {
  withKeen: () => withKeen
});
module.exports = __toCommonJS(next_exports);

// src/server.js
var SDK_VERSION = "0.2.0";
function eligiblePage(request) {
  const url = new URL(request.url);
  const h = request.headers;
  return request.method === "GET" && !/^\/(?:api|_next)(?:\/|$)/.test(url.pathname) && !/\.(?:js|mjs|css|map|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|json|xml|txt|pdf|mp4|webm)$/i.test(url.pathname) && !/^\/(?:healthz?|readyz?|livez)(?:\/|$)/.test(url.pathname) && !h.has("next-router-prefetch") && !h.has("rsc") && !url.searchParams.has("_rsc") && !/prefetch/i.test([h.get("purpose"), h.get("sec-purpose")].join(" ")) && h.get("sec-gpc") !== "1";
}
function createKeenServer(options = {}) {
  var _a, _b, _c, _d;
  if (typeof window !== "undefined") throw new Error("keen-analytics/server is server-only");
  const env = typeof process !== "undefined" ? process.env : {};
  const host = (_a = options.host) != null ? _a : env.KEEN_COLLECTOR_URL;
  const site = (_b = options.site) != null ? _b : env.KEEN_SITE_ID;
  const key = (_c = options.key) != null ? _c : env.KEEN_CRAWLER_KEY;
  const fetcher = (_d = options.fetch) != null ? _d : globalThis.fetch;
  let checkedAt = 0;
  let checking;
  function configured() {
    if (!host || !site || !/^keen_sk_[a-z2-7]{52}$/.test(key || "")) return false;
    try {
      const u = new URL(host);
      return !u.username && !u.password && !u.search && !u.hash && u.pathname === "/" && (u.protocol === "https:" || u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname));
    } catch (e) {
      return false;
    }
  }
  async function post(endpoint, body) {
    var _a2;
    if (!configured()) return { ok: false, code: "configuration" };
    try {
      const response = await fetcher(host.replace(/\/$/, "") + endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(Math.max(100, Math.min((_a2 = options.timeoutMs) != null ? _a2 : 1500, 5e3)))
      });
      if (!response.ok) return { ok: false, code: `http_${response.status}` };
      return { ok: true, ...await response.json() };
    } catch (e) {
      return { ok: false, code: "network" };
    }
  }
  async function checkConnection(hostname, runtime = false) {
    return post("/api/v1/bot-connection", { hostname, site, sdk_version: SDK_VERSION, runtime });
  }
  async function heartbeat(hostname) {
    if (Date.now() - checkedAt < 5 * 6e4) return;
    if (!checking) checking = checkConnection(hostname, true).then((result) => {
      if (result.ok) checkedAt = Date.now();
      return result;
    }).finally(() => {
      checking = void 0;
    });
    return checking;
  }
  async function reportRequest(request) {
    try {
      if (!eligiblePage(request) || !configured()) return { ok: true, skipped: true };
      const url = new URL(request.url);
      const hostHeader = request.headers.get("host");
      const hostname = hostHeader && /^[a-z0-9.\-:[\]]+$/i.test(hostHeader) ? new URL(`http://${hostHeader}`).hostname : url.hostname;
      await heartbeat(hostname);
      const clientIP = options.clientIP ? await options.clientIP(request) : "";
      return await post("/api/v1/bot-events", {
        hostname,
        path: url.pathname,
        user_agent: (request.headers.get("user-agent") || "").slice(0, 2048),
        client_ip: clientIP || "",
        sdk_version: SDK_VERSION
      });
    } catch (e) {
      return { ok: false, code: "request" };
    }
  }
  return { checkConnection, reportRequest };
}

// src/next.js
function withKeen(handler, options) {
  const keen = createKeenServer(options);
  return async function keenProxy(request, event) {
    const reporting = keen.reportRequest(request);
    if (event == null ? void 0 : event.waitUntil) event.waitUntil(reporting);
    else await reporting;
    return handler ? handler(request, event) : void 0;
  };
}
