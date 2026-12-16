// Service worker: caches the app shell AND the AI model + WASM so screening works fully offline after first load.
const CACHE = "hatua-v0.3.0";
const SHELL = ["./", "./index.html", "./app.js", "./screening.js", "./store.js", "./styles.css", "./manifest.webmanifest", "./icon.svg"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
    const url = e.request.url;
    if (res.ok && (url.startsWith(self.location.origin) || url.includes("mediapipe"))) {
      const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy));
    }
    return res;
  })));
});
