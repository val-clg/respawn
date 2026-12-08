// Service worker: lets Respawn open like an installed app and work offline.
// Bump VERSION whenever app files change so installed copies update.
const VERSION = "respawn-v11";
const SHELL = [
  "./", "index.html", "css/app.css", "js/config.js", "js/app.js", "js/social.js", "js/cloud.js", "js/compress.js", "js/fx3d.js", "manifest.webmanifest",
  "assets/icons/respawn-192.png", "assets/icons/respawn-512.png", "assets/icons/respawn-180.png", "assets/icons/respawn-32.png",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || req.headers.has("range") || /\.mp4($|\?)/.test(req.url)) return; // let video streaming go straight to the network
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // app files: network first so updates show up, cache as offline fallback
    e.respondWith(fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); } return res; })
      .catch(() => caches.match(req).then(r => r || caches.match("index.html"))));
  } else if (/fonts\.(googleapis|gstatic)\.com|cdn\.jsdelivr\.net/.test(url.host)) {
    // fonts and Three.js: cache first, they never change at a pinned version
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); return res; })));
  }
});
