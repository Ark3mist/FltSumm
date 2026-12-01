/**
 * FltSumm Service Worker (sw.js)
 * Offline-first precaching of core app shell + opportunistic caching of CDN libraries (pdf.js & jsPDF).
 */
const CACHE_NAME = 'fltsumm-efb-v25';

const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './airports.js',
  './parser.js',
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
      await cache.addAll(CORE_ASSETS);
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
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

const NETWORK_TIMEOUT_MS = 4000;

/**
 * App shell (same-origin): network-first so every file comes from the same deployed
 * version while online; falls back to the cache offline or on a slow network.
 * Cloudflare Access redirects (opaqueredirect) and 401/403 blocks are passed straight
 * through without falling back to cache.
 */
async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const fresh = fetch(
      new Request(request.url, {
        cache: 'no-cache',
        credentials: 'same-origin',
        redirect: 'manual'
      })
    );
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), NETWORK_TIMEOUT_MS));
    const response = await Promise.race([fresh, timeout]);

    if (response && (response.type === 'opaqueredirect' || response.status === 401 || response.status === 403)) {
      return response;
    }
    if (response && response.ok) {
      cache.put(request, response.clone());
      return response;
    }
    throw new Error(`HTTP ${response && response.status}`);
  } catch (err) {
    const cached = (await cache.match(request, { ignoreSearch: true })) ||
      (request.mode === 'navigate' ? await cache.match('./index.html') : null);
    if (cached) return cached;
    throw err;
  }
}

/** Versioned CDN libraries (pdf.js, jsPDF): cache-first, they never change at a pinned URL. */
async function cacheFirst(request) {
  const cached = await caches.match(request);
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
  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;

  // Never cache Cloudflare Access identity/logout endpoints
  if (sameOrigin && url.pathname.startsWith('/cdn-cgi/')) {
    event.respondWith(
      fetch(new Request(request.url, { cache: 'no-store', credentials: 'same-origin', redirect: 'manual' }))
    );
    return;
  }

  event.respondWith(sameOrigin ? networkFirst(request) : cacheFirst(request));
});
