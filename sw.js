/* Service worker: network-first, offline fallback. BUMP THE VERSION on every release. */
const VERSION = 'gx-v20';
const CORE = ['./', 'index.html', 'supervisor.html', 'css/app.css', 'js/auth.js', 'js/store.js', 'js/app.js', 'js/forms.js', 'js/sup.js', 'js/audit.js', 'js/apk.js', 'js/voice.js', 'js/fx.js', 'js/kpix.js', 'js/updater.js', 'js/boot.js',
  'js/core/decrypt.js', 'js/core/xlsx_mini.js', 'js/core/build_core.js', 'vendor/jszip.min.js', 'vendor/cfb.min.js',
  'assets/genex-logo-white.png', 'assets/rakib-hossain.jpg', 'assets/genex-logo-purple.png', 'manifest.webmanifest', 'config.json', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' }))).catch(() => {})).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url); if (url.origin !== location.origin) return; // never touch Google / GitHub calls
  // the cache key ignores the query string (so data/dashboard.json?v=123 and data/dashboard.json are the same entry)
  const key = new Request(url.origin + url.pathname);
  e.respondWith(fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(key, copy)); } return res; })
    .catch(() => caches.match(key).then(r => r || caches.match('index.html'))));
});
