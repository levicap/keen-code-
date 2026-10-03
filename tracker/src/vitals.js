// Keen Analytics Core Web Vitals (optional, loaded as its own script).
//
// Measures the current page load: LCP, INP, CLS, FCP and TTFB, using the
// browser's Performance APIs. Sends five numbers once, when the page is
// hidden or unloaded. No element names, URLs of resources, or interaction
// targets are collected. INP is approximated as the slowest interaction.
(function (w, d) {
  var script = d.currentScript;
  // a.js loads this script itself when vitals are on; a second copy (an old
  // manual tag) does nothing.
  if (!script || !w.PerformanceObserver || w.__keenV) return;
  w.__keenV = 1;
  var site = script.getAttribute("data-site");
  var base = script.getAttribute("data-api") || new URL(script.src).origin;
  var loc = w.location;
  var m = {};
  var sent;
  var clsWindow = 0;
  var clsLast = 0;
  var clsFirst = 0;

  function observe(type, fn, opts) {
    try {
      new PerformanceObserver(function (list) {
        list.getEntries().forEach(fn);
      }).observe(Object.assign({ type: type, buffered: true }, opts));
    } catch (e) {}
  }

  observe("largest-contentful-paint", function (e) {
    m.lcp = e.startTime;
  });
  observe("paint", function (e) {
    if (e.name == "first-contentful-paint") m.fcp = e.startTime;
  });
  // CLS: largest session window (shifts < 1 s apart, window < 5 s). A page
  // with no shifts has CLS 0, which is a measurement, not a missing value.
  if ((PerformanceObserver.supportedEntryTypes || []).indexOf("layout-shift") >= 0) m.cls = 0;
  observe("layout-shift", function (e) {
    if (e.hadRecentInput) return;
    if (e.startTime - clsLast > 1000 || e.startTime - clsFirst > 5000) {
      clsWindow = 0;
      clsFirst = e.startTime;
    }
    clsLast = e.startTime;
    clsWindow += e.value;
    m.cls = Math.max(m.cls || 0, clsWindow);
  });
  observe(
    "event",
    function (e) {
      if (e.interactionId) m.inp = Math.max(m.inp || 0, e.duration);
    },
    { durationThreshold: 40 },
  );
  var nav = performance.getEntriesByType("navigation")[0];
  if (nav) m.ttfb = nav.responseStart;

  function send() {
    // Browsers excluded with #keen-ignore (or ignoreThisBrowser) send
    // nothing: a.js marks them, as v.js itself reads no storage.
    if (sent || w.keenIgnored || /^(localhost|127\.|\[::1\])/.test(loc.hostname) || navigator.webdriver) return;
    sent = 1;
    m.s = site;
    m.h = loc.hostname;
    m.p = loc.pathname;
    m.w = w.innerWidth;
    navigator.sendBeacon(base + "/v", JSON.stringify(m));
  }
  d.addEventListener("visibilitychange", function () {
    if (d.visibilityState == "hidden") send();
  });
  w.addEventListener("pagehide", send);
})(window, document);
