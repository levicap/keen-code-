// Keen Analytics tracker. Measures websites, not people.
//
// Sends: event name, pathname (no query string or fragment), referring
// hostname (first pageview only), viewport width, utm_source/medium/campaign
// and ref parameters, whether an ad click ID was present (never its value),
// how far down each page was scrolled (one percentage, sent when leaving it),
// and custom event properties the site chooses to send.
//
// Never: cookies, fingerprinting, keystrokes, mouse movement, form values,
// page content, or identifiers shared across sites.
//
// Optional features are switched in the dashboard, not on the site: the first
// pageview's response says which are on, and this script then loads v.js
// (Core Web Vitals) and/or h.js (heatmap click positions) itself.
//
// Revenue attribution: keen.ref() resolves to a short-lived signed token
// for the current visit, to pass to Stripe as client_reference_id or
// metadata.keen_ref. Stripe Payment Links (buy.stripe.com) on the page get
// it added automatically. The token identifies no person.
//
// FIRST_PARTY is set at build time. The first-party build (a.p.js) keeps a
// random ID in this site's own localStorage for data-ttl days (default 30).
(function (w, d) {
  var script = d.currentScript;
  if (!script) return;
  var attr = function (n) {
    return script.getAttribute("data-" + n);
  };
  var site = attr("site");
  var base = attr("api") || new URL(script.src).origin;
  var loc = w.location;
  var nav = w.navigator;
  var lastPath, refPromise, loaded;
  var referrer = d.referrer ? new URL(d.referrer).hostname : "";
  var payLinks = 'a[href^="https://buy.stripe.com/"]';

  // A constant condition, so the cookieless build contains none of this code.
  var visitorId = FIRST_PARTY
    ? function () {
        // Stored as "<random UUID> <expiry ms>"; replaced once expired.
        try {
          var s = (localStorage.getItem("keen_vid") || "").split(" ");
          if (!(s[1] > Date.now()))
            localStorage.setItem("keen_vid", (s = [crypto.randomUUID(), Date.now() + (attr("ttl") || 30) * 864e5]).join(" "));
          return s[0];
        } catch (e) {}
      }
    : function () {};

  // Opening the site with #keen-ignore stops counting this browser (the
  // dashboard links there); #keen-count counts it again.
  function blocked() {
    try {
      if (loc.hash == "#keen-ignore") localStorage.setItem("keen_ignore", 1);
      if (loc.hash == "#keen-count") localStorage.removeItem("keen_ignore");
      // keenIgnored tells v.js and h.js, which read no storage themselves.
      if (localStorage.getItem("keen_ignore")) return (w.keenIgnored = 1);
    } catch (e) {}
    return /^(localhost|127\.|\[::1\])/.test(loc.hostname) || loc.protocol == "file:" || nav.webdriver;
  }

  function body(name, props, path) {
    var utm = {};
    new URLSearchParams(loc.search).forEach(function (v, k) {
      if (/^(utm_(source|medium|campaign)|ref)$/.test(k)) utm[k] = v.slice(0, 100);
    });
    return JSON.stringify({
      s: site,
      n: name,
      h: loc.hostname,
      p: path || loc.pathname,
      r: referrer,
      w: w.innerWidth,
      u: utm,
      c: /[?&](gclid|fbclid|msclkid)=/.test(loc.search) ? 1 : 0,
      v: visitorId(),
      pr: props,
    });
  }

  function send(name, props, path) {
    if (blocked()) return;
    var b = body(name, props, path);
    referrer = "";
    nav.sendBeacon(base + "/e", b);
  }

  // The page load's first pageview is sent with fetch to read which optional
  // scripts the site turned on; later events use sendBeacon.
  function hit() {
    if (blocked()) return;
    var b = body("pageview");
    referrer = "";
    if (loaded) return nav.sendBeacon(base + "/e", b);
    loaded = 1;
    fetch(base + "/e", { method: "POST", body: b, keepalive: true })
      .then(function (r) {
        return r.json();
      })
      .then(
        function (f) {
          f.v && load("v");
          f.h && load("h");
        },
        function () {}, // no flags (empty body) or a network error: nothing to load
      );
  }

  function load(n) {
    var s = d.createElement("script");
    s.src = base + "/js/" + n + ".js";
    s.setAttribute("data-site", site);
    s.setAttribute("data-api", base);
    if (script.nonce) s.nonce = script.nonce; // a nonce-based CSP allows it like a.js
    d.head.appendChild(s);
  }

  function ref() {
    return (refPromise =
      refPromise ||
      (blocked()
        ? Promise.resolve(null)
        : fetch(base + "/r", { method: "POST", body: body() })
            .then(function (r) {
              return r.json();
            })
            .then(function (j) {
              return j.ref;
            })));
  }

  // Adds the ref to Stripe Payment Links so the purchase is credited to this visit.
  function decorate(links) {
    if (links.length)
      ref().then(function (t) {
        t &&
          links.forEach(function (a) {
            var u = new URL(a.href);
            u.searchParams.set("client_reference_id", t);
            a.href = u;
          });
      });
  }

  // Scroll depth: the furthest point seen on a page, in percent, sent once as
  // "$scroll" when the visitor leaves it (navigation or hidden tab).
  var depth = 0;
  function measure() {
    depth = Math.max(depth, Math.min(100, Math.round(((w.scrollY + w.innerHeight) / d.documentElement.scrollHeight) * 100) || 0));
  }
  function flush() {
    if (lastPath && depth) send("$scroll", { d: depth }, lastPath);
    depth = 0;
  }
  w.addEventListener("scroll", measure, { passive: true });
  d.addEventListener("visibilitychange", function () {
    if (d.hidden) flush();
  });

  function pageview() {
    if (lastPath != loc.pathname) {
      flush();
      lastPath = loc.pathname;
      hit();
      measure();
      decorate(d.querySelectorAll(payLinks));
    }
  }

  var push = history.pushState;
  history.pushState = function () {
    push.apply(this, arguments);
    pageview();
  };
  w.addEventListener("popstate", pageview);

  // <button data-keen-event="Signup">: counts clicks on elements that opt in.
  d.addEventListener("click", function (e) {
    var el = e.target.closest && e.target.closest("[data-keen-event]");
    if (el) send(el.getAttribute("data-keen-event"));
  });
  // Payment links rendered after load are decorated as the pointer goes down.
  d.addEventListener("pointerdown", function (e) {
    var a = e.target.closest && e.target.closest(payLinks);
    if (a) decorate([a]);
  });

  var queued = (w.keen && w.keen.q) || [];
  w.keen = { track: send, ref: ref };
  queued.forEach(function (args) {
    send.apply(0, args);
  });
  pageview();
})(window, document);
