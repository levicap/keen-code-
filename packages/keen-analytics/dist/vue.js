import {
  ignoreThisBrowser,
  init,
  ref,
  track
} from "./core-IXFYBAHE.js";

// src/vue.js
var KeenPlugin = {
  install: function(app, options) {
    init(options);
    var api = { track, ref };
    app.provide("keen", api);
    app.config.globalProperties.$keen = api;
  }
};
export {
  KeenPlugin,
  ignoreThisBrowser,
  init,
  ref,
  track
};
