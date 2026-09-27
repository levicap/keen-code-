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

export {
  init,
  track,
  ref,
  ignoreThisBrowser
};
