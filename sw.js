/* Service worker: network-first, offline shell fallback. BUMP THE VERSION on every release. */
const VERSION = 'gx-60';
/* Only the static shell is precached. NEVER cache data/*.json or config.json here:
 * they contain agent performance data (names, IDs, phone numbers) and an attacker with
 * device access could read them even after logout - and cached PII would survive data updates.
 * The offline fallback below serves only the login shell, never previously fetched data. */
const CORE = ['./', 'index.html', 'supervisor.html', 'mentor.html', 'css/app.css', 'js/auth.js', 'js/store.js', 'js/app.js', 'js/forms.js', 'js/sup.js', 'js/audit.js', 'js/apk.js', 'js/voice.js', 'js/learn.js', 'js/fx.js', 'js/blob.js', 'js/dtask.js', 'js/maudit-core.js', 'js/maudit.js', 'js/kpix.js', 'js/updater.js', 'js/boot.js',
  'js/core/decrypt.js', 'js/core/xlsx_mini.js', 'js/core/build_core.js', 'vendor/jszip.min.js', 'vendor/cfb.min.js',
  'assets/genex-logo-white.png', 'assets/rakib-hossain.jpg', 'assets/genex-logo-purple.png', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' }))).catch(() => {})).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url); if (url.origin !== location.origin) return; // never touch Google / GitHub calls
  // PII-bearing or always-fresh responses must never come from (or be written to) the cache
  // (works on both https://site/ and https://site/repo/ project-pages paths)
  const p = url.pathname.replace(/^.*\//, '');
  const isData = /\/data\/(dashboard|\d{4}-\d{2})\.json$/.test(url.pathname) || p === 'months.json' || p === 'config.json';
  if (isData) return; // let the page handle failures with its own error banners
  // the cache key ignores the query string (so css/app.css?v=21 and css/app.css are the same entry)
  const key = new Request(url.origin + url.pathname);
  e.respondWith(fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(key, copy)); } return res; })
    .catch(() => caches.match(key).then(r => r || caches.match('index.html'))));
});
