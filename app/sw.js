// Service worker: caches the app shell, dashboard, AND the AI model + WASM so screening works fully offline after first load.
// SPDX-License-Identifier: MIT
const CACHE = "hatua-v0.4.0";
const SHELL = [
  "./",
  "./index.html",
  "./app.js",
  "./screening.js",
  "./ml_features.js",
  "./caregiver_plans.js",
  "./store.js",
  "./styles.css",
  "./manifest.webmanifest",
  "./icon.svg",
];

self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting())
  )
);

self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
);

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = e.request.url;
  // Never cache dynamic API sync requests
  if (url.includes("/api/v1/") || url.includes("/fhir/")) return;

  e.respondWith(
    caches.match(e.request).then(
      (hit) =>
        hit ||
        fetch(e.request).then((res) => {
          if (
            res.ok &&
            (url.startsWith(self.location.origin) || url.includes("mediapipe") || url.includes("chart.js"))
          ) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy));
          }
          return res;
        })
    )
  );
});
