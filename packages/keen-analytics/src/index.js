// Keen Analytics for npm. Loads the Keen Analytics tracker script from your Keen Analytics
// collector and exposes track() and ref(). The tracker itself does the
// measuring; this package only loads it, so the npm install and the plain
// <script> tag behave identically.
//
// Safe to import during server-side rendering: every function does nothing
// without a browser.

// Kept on window so separately bundled copies (CommonJS entries) share it.
var KEY = "__keenLoading";

function browser() {
  return typeof window != "undefined" && typeof document != "undefined";
}

function queue() {
  var s = (window.keen = window.keen || {});
  s.q = s.q || [];
  return s;
}

export function init(options) {
  if (!browser()) return Promise.resolve();
  if (window[KEY]) return window[KEY];
  if (!options || !options.site || !options.host) throw new Error("keen: init({ site, host }) needs your site ID and collector URL");
  var host = options.host.replace(/\/+$/, "");
  queue();
  var loading = (window[KEY] = new Promise(function (resolve, reject) {
    var s = document.createElement("script");
    s.src = host + (options.firstParty ? "/js/a.p.js" : "/js/a.js");
    s.defer = true;
    s.setAttribute("data-site", options.site);
    if (options.firstParty && options.ttlDays) s.setAttribute("data-ttl", String(options.ttlDays));
    if (options.nonce) s.nonce = options.nonce;
    s.onload = resolve;
    s.onerror = function () {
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
  }));
  // A blocked script (ad blocker, CSP) must never break the host app.
  loading.catch(function () {});
  return loading;
}

// track records a custom event. Calls made before the script loads are queued.
export function track(name, props) {
  if (!browser()) return;
  var s = queue();
  if (s.track) s.track(name, props);
  else s.q.push([name, props]);
}

// ref resolves to a short-lived token for this visit (or null), to pass to
// Stripe as client_reference_id or metadata.keen_ref.
export function ref() {
  if (!browser() || !window[KEY]) return Promise.resolve(null);
  return window[KEY].then(
    function () {
      return window.keen.ref();
    },
    function () {
      return null;
    },
  );
}

// ignoreThisBrowser stops (or resumes) counting visits from this browser,
// e.g. for your own team.
export function ignoreThisBrowser(ignore) {
  if (!browser()) return;
  try {
    if (ignore === false) localStorage.removeItem("keen_ignore");
    else localStorage.setItem("keen_ignore", "1");
  } catch (e) {}
}
