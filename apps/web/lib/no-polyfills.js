// Replaces Next.js's built-in polyfill module (see next.config.ts). The app
// targets browsers from 2023 on (browserslist in package.json), which have
// every feature it polyfills (Array.prototype.at, Object.hasOwn, trimStart…)
// natively, so shipping it was ~14 KB of dead code on every page.
export {};
