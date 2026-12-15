// Scoped to the isolated offline laboratory. Never cache authenticated POS pages or APIs.
const CACHE = "mi-negocio-offline-lab-v1";
const FILES = ["./index.html", "./manifest.webmanifest", "./icon.svg"];
const ROOT = new URL("./", self.location.href);
const urls = FILES.map(file => new URL(file, ROOT).href);
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(urls)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("mi-negocio-offline-lab-") && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== ROOT.origin || !url.pathname.startsWith(ROOT.pathname)) return;
  if (event.request.mode === "navigate") {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(urls[0])).then(response => response || fetch(event.request)));
  } else if (urls.includes(url.href)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(event.request)).then(response => response || fetch(event.request)));
  }
});