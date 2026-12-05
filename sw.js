/**
 * FltSumm Service Worker (sw.js)
 * Offline-first precaching of core app shell + opportunistic caching of CDN libraries (pdf.js & jsPDF).
 */
const CACHE_NAME = 'fltsumm-efb-v49';

const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './airports.js',
  './parser.js',
  './crew_report.js',
  './announcements.js',
  './app.js',
  './manifest.json',
  './icon.svg'
];

const OPTIONAL_CDN_ASSETS = [
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Bypass the browser's HTTP cache so a new release never stores stale files
      await cache.addAll(CORE_ASSETS.map((url) => new Request(url, { cache: 'reload' })));
      // Best-effort cache for CDN scripts so PDF parse/export also work offline once visited online
      await Promise.allSettled(
        OPTIONAL_CDN_ASSETS.map((url) =>
          fetch(url, { mode: 'cors' }).then((res) => {
            if (res.ok) return cache.put(url, res);
          })
        )
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('fltsumm') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

/**
 * App shell (same-origin): cache-first from this release's cache, so the app opens instantly
 * on slow airport / cockpit Wi-Fi or offline. Every file in CACHE_NAME was installed together,
 * so HTML, CSS and JS always match. New releases arrive via the service worker update check
 * (a changed sw.js installs the new set; the page then reloads once onto it).
 */
async function appShell(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = (await cache.match(request, { ignoreSearch: true })) ||
    (request.mode === 'navigate' ? await cache.match('./index.html') : null);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && response.type === 'basic') cache.put(request, response.clone());
  return response;
}

/** Versioned CDN libraries (pdf.js, jsPDF): cache-first, they never change at a pinned URL. */
async function cacheFirst(request) {
  const cached = await caches.match(request, { cacheName: CACHE_NAME });
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && (response.type === 'basic' || response.type === 'cors')) {
    const cache = await caches.open(CACHE_NAME);
    cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const sameOrigin = new URL(request.url).origin === self.location.origin;
  event.respondWith(sameOrigin ? appShell(request) : cacheFirst(request));
});
