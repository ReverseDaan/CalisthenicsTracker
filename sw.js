// Service worker: app-shell offline beschikbaar. Verhoog VERSION bij elke release.
const VERSION = 'v11';
const CACHE = `ct-${VERSION}`;
const SHELL = [
  './', './index.html', './css/styles.css', './manifest.webmanifest',
  './js/app.js', './js/store.js', './js/chart.js', './js/defaults.js', './js/firebase-config.js',
  './icons/icon-192.png', './icons/icon-512.png',
  './fonts/archivo-latin-standard-normal.woff2', './fonts/barlow-condensed-latin-700-normal.woff2',
  './fonts/fraunces-latin-standard-normal.woff2', './fonts/fraunces-latin-standard-italic.woff2', './fonts/space-grotesk-latin-wght-normal.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Network-first voor eigen bestanden (altijd de nieuwste versie als je online bent),
// met cache als terugval. Firebase/Google-verkeer gaat ongemoeid door.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('./index.html')))
  );
});
