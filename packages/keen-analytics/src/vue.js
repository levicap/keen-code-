import { init, track, ref } from "./index.js";

export { init, track, ref, ignoreThisBrowser } from "./index.js";

// app.use(KeenPlugin, { site: "…", host: "https://c.example.com" })
export var KeenPlugin = {
  install: function (app, options) {
    init(options);
    var api = { track: track, ref: ref };
    app.provide("keen", api);
    app.config.globalProperties.$keen = api;
  },
};
