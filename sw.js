// Chillara service worker. tools/build.mjs rewrites the VERSION and FILES lines below.
const VERSION = 'khata-27e40f298159216a';
const FILES = [
  './app.js',
  './categories.js',
  './coins.js',
  './core.js',
  './core.wasm',
  './dom.js',
  './fonts/OFL-Baloo.txt',
  './fonts/baloo-chettan-malayalam.woff2',
  './format.js',
  './habits.js',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512-maskable.png',
  './icons/icon-512.png',
  './',
  './kit.js',
  './manifest.webmanifest',
  './motion.js',
  './sheets.js',
  './store.js',
  './styles.css',
  './vendor/LICENSES.txt',
  './vendor/icons.js',
  './vendor/ui.css',
  './vendor/ui.js',
  './views.js',
];

const PREFIX = 'khata-';
const APP_URL = new URL('./', self.location.href).href;
const PRECACHE = new Set(FILES.map((f) => new URL(f, self.location.href).href));

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await Promise.all(FILES.map(async (f) => {
      const href = new URL(f, self.location.href).href;
      const res = await fetch(href, { cache: 'reload' });
      if (!res.ok) throw new Error(`Missing ${f} (HTTP ${res.status})`);
      await cache.put(href, res);
    }));
  })());
});

// Waits for the page to ask, so it can show "Update ready" first.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'update') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && name !== VERSION) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    // Same app shell for every address in scope, so "?add=1" and friends work offline.
    event.respondWith(caches.open(VERSION).then((c) => c.match(APP_URL)).then((hit) => hit || fetch(req)));
    return;
  }

  const key = url.origin + url.pathname;
  if (!PRECACHE.has(key)) return; // never cache anything that was not precached
  event.respondWith(caches.open(VERSION).then((c) => c.match(key)).then((hit) => hit || fetch(req)));
});
