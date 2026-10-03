// Keen Analytics heatmaps (optional, loaded as its own script).
//
// Records where on the page visitors click: the position in page pixels, the
// page's width and height, and nothing else. No element names, text, input
// values or selectors are collected. Clicks are sent in one batch when the
// page is hidden or unloaded, so a page view costs at most one request.
(function (w, d) {
  var script = d.currentScript;
  // a.js loads this script itself when heatmaps are on; a second copy (an old
  // manual tag) does nothing.
  if (!script || w.__keenH) return;
  w.__keenH = 1;
  var site = script.getAttribute("data-site");
  var base = script.getAttribute("data-api") || new URL(script.src).origin;
  var loc = w.location;
  var clicks = [];
  var path = loc.pathname;
  var MAX = 50;

  function pageH() {
    var b = d.body;
    var e = d.documentElement;
    return Math.max(b ? b.scrollHeight : 0, e ? e.scrollHeight : 0);
  }

  function send() {
    // Browsers excluded with #keen-ignore (or ignoreThisBrowser) send
    // nothing: a.js marks them, as h.js itself reads no storage.
    if (!clicks.length || w.keenIgnored || /^(localhost|127\.|\[::1\])/.test(loc.hostname) || navigator.webdriver) return;
    navigator.sendBeacon(
      base + "/c",
      JSON.stringify({ s: site, h: loc.hostname, p: path, w: w.innerWidth, ph: pageH(), k: clicks }),
    );
    clicks = [];
  }

  d.addEventListener(
    "click",
    function (e) {
      // Single-page apps: a new path starts a new batch.
      if (loc.pathname != path) {
        send();
        path = loc.pathname;
      }
      if (clicks.length < MAX && e.isTrusted) clicks.push([Math.round(e.pageX), Math.round(e.pageY)]);
    },
    true,
  );
  d.addEventListener("visibilitychange", function () {
    if (d.visibilityState == "hidden") send();
  });
  w.addEventListener("pagehide", send);
})(window, document);
