import { createKeenServer } from "./server.js";

// Compose with an existing middleware/proxy without altering its response,
// redirects, cookies, request headers, or auth decisions.
export function withKeen(handler, options) {
  const keen = createKeenServer(options);
  return async function keenProxy(request, event) {
    const reporting = keen.reportRequest(request);
    if (event?.waitUntil) event.waitUntil(reporting);
    else await reporting; // bounded fallback for custom runtimes
    return handler ? handler(request, event) : undefined;
  };
}
