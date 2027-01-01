// Keeps the app shell available without a connection. Never stores data, sign-in or function pages.
const CACHE = "bloom-shell-2.1.2";
const SHELL = ["./", "app.css", "app.js", "api.js", "demo.js", "i18n.js", "market.js", "feed.js", "frame.js", "manage.js", "catalog.json", "icon.svg", "manifest.webmanifest",
  "shared/bloom-core.js", "shared/bloom-ui.js", "shared/bloom-ui.css", "shared/sample-instruments.json"];
const scope = new URL("./", self.location).pathname;
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("bloom-shell-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  const path = url.pathname.startsWith(scope) ? url.pathname.slice(scope.length) || "./" : null;
  if (e.request.method !== "GET" || url.origin !== self.location.origin || !SHELL.includes(path)) return;
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(path, copy))); }
    return res;
  }).catch(async () => (await caches.match(path, { cacheName: CACHE })) ?? Response.error()));
});
