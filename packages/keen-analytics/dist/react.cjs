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

// src/react.js
var react_exports = {};
__export(react_exports, {
  KeenAnalytics: () => KeenAnalytics,
  ignoreThisBrowser: () => ignoreThisBrowser,
  init: () => init,
  ref: () => ref,
  track: () => track
});
module.exports = __toCommonJS(react_exports);
var import_react = require("react");

// src/index.js
var KEY = "__keenLoading";
function browser() {
  return typeof window != "undefined" && typeof document != "undefined";
}
function queue() {
  var s = window.keen = window.keen || {};
  s.q = s.q || [];
  return s;
}
function init(options) {
  if (!browser()) return Promise.resolve();
  if (window[KEY]) return window[KEY];
  if (!options || !options.site || !options.host) throw new Error("keen: init({ site, host }) needs your site ID and collector URL");
  var host = options.host.replace(/\/+$/, "");
  queue();
  var loading = window[KEY] = new Promise(function(resolve, reject) {
    var s = document.createElement("script");
    s.src = host + (options.firstParty ? "/js/a.p.js" : "/js/a.js");
    s.defer = true;
    s.setAttribute("data-site", options.site);
    if (options.firstParty && options.ttlDays) s.setAttribute("data-ttl", String(options.ttlDays));
    if (options.nonce) s.nonce = options.nonce;
    s.onload = resolve;
    s.onerror = function() {
      window[KEY] = null;
      reject(new Error("keen: could not load " + s.src));
    };
    document.head.appendChild(s);
    if (options.vitals) {
      var v = document.createElement("script");
      v.src = host + "/js/v.js";
      v.defer = true;
      v.setAttribute("data-site", options.site);
      if (options.nonce) v.nonce = options.nonce;
      document.head.appendChild(v);
    }
  });
  loading.catch(function() {
  });
  return loading;
}
function track(name, props) {
  if (!browser()) return;
  var s = queue();
  if (s.track) s.track(name, props);
  else s.q.push([name, props]);
}
function ref() {
  if (!browser() || !window[KEY]) return Promise.resolve(null);
  return window[KEY].then(
    function() {
      return window.keen.ref();
    },
    function() {
      return null;
    }
  );
}
function ignoreThisBrowser(ignore) {
  if (!browser()) return;
  try {
    if (ignore === false) localStorage.removeItem("keen_ignore");
    else localStorage.setItem("keen_ignore", "1");
  } catch (e) {
  }
}

// src/react.js
function KeenAnalytics(props) {
  var site = props.site, host = props.host;
  (0, import_react.useEffect)(
    function() {
      init(props);
    },
    [site, host]
  );
  return null;
}
