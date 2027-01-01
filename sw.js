/**
 * FltSumm Service Worker (sw.js)
 * Offline-first precaching of core app shell + opportunistic caching of CDN libraries (pdf.js & jsPDF).
 */
const CACHE_NAME = 'fltsumm-efb-v121';
const MAX_CACHE_BYTES = 20 * 1024 * 1024; // 20 MB offline app cache budget

const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './airports.js',
  './parser.js',
  './briefing.js',
  './briefing_ui.js',
  './crew_report.js',
  './announcements.js',
  './ftl.js',
  './allowances.js',
  './roster.js',
  './sync.js',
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

function isCoreRequest(req) {
  try {
    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return false;
    return CORE_ASSETS.some((asset) => new URL(asset, self.location.href).pathname === url.pathname);
  } catch (_) {
    return false;
  }
}

async function trimCacheToBudget(cache) {
  try {
    const keys = await cache.keys();
    let total = 0;
    const entries = [];
    for (const req of keys) {
      const res = await cache.match(req);
      if (!res) continue;
      let size = Number(res.headers.get('content-length')) || 0;
      if (!size) {
        try {
          size = (await res.clone().arrayBuffer()).byteLength;
        } catch (_) {
          size = 0;
        }
      }
      total += size;
      entries.push({ req, size, core: isCoreRequest(req) });
    }
    if (total <= MAX_CACHE_BYTES) return;
    for (const item of entries) {
      if (total <= MAX_CACHE_BYTES) break;
      if (item.core) continue;
      await cache.delete(item.req);
      total -= item.size;
    }
  } catch (_) {
    /* best-effort cache budget trim */
  }
}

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
      await trimCacheToBudget(cache);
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

/** Versioned CDN libraries (pdf.js, jsPDF, Tesseract): cache-first within 20 MB budget. */
async function cacheFirst(request) {
  const cached = await caches.match(request, { cacheName: CACHE_NAME });
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && (response.type === 'basic' || response.type === 'cors')) {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, response.clone());
    trimCacheToBudget(cache);
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.hostname === 'api.github.com') return; // device sync: always live, never cached
  const sameOrigin = url.origin === self.location.origin;
  event.respondWith(sameOrigin ? appShell(request) : cacheFirst(request));
});
