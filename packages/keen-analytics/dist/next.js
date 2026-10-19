import {
  createKeenServer
} from "./core-TFZZXJGB.js";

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
export {
  withKeen
};
