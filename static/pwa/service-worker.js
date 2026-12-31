const CACHE_PREFIX = 'rupio-public-assets-';
const CACHE_NAME = `${CACHE_PREFIX}v2`;
const PRECACHE_URLS = [
  '/static/css/style.css?v=130',
  '/static/css/pwa.css?v=1',
  '/static/js/script.js?v=57',
  '/static/js/pwa.js?v=1',
  '/static/images/1.png',
  '/static/images/pwa-icon-192.png',
  '/static/images/pwa-icon-512.png',
  '/static/images/pwa-maskable-192.png',
  '/static/images/pwa-maskable-512.png',
  '/static/images/apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.add('/offline.html');
    await Promise.all(PRECACHE_URLS.map(async url => {
      try {
        const request = new Request(url, { cache: 'reload', credentials: 'omit' });
        const response = await fetch(request);
        if (response.ok && response.type === 'basic') {
          await cache.put(request, response.clone());
        }
      } catch (error) {
        // A missing optional shell asset must not prevent the worker installing.
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

function isPublicCdnAsset(url, destination) {
  if (url.hostname === 'fonts.googleapis.com') {
    return destination === 'style' && url.pathname === '/css2';
  }
  if (url.hostname === 'fonts.gstatic.com') {
    return destination === 'font';
  }
  if (url.hostname === 'cdn.jsdelivr.net') {
    const knownPackage = url.pathname.startsWith('/npm/bootstrap@5.3.3/')
      || url.pathname.startsWith('/npm/bootstrap-icons@1.11.3/')
      || url.pathname.startsWith('/npm/chart.js@4.4.4/');
    return knownPackage && ['style', 'script', 'font'].includes(destination);
  }
  return false;
}

function isImmutablePublicAsset(url, destination) {
  if (url.origin === self.location.origin) {
    return url.pathname.startsWith('/static/') && url.searchParams.has('v');
  }
  if (url.hostname === 'fonts.gstatic.com') {
    return destination === 'font';
  }
  if (url.hostname === 'cdn.jsdelivr.net') {
    return isPublicCdnAsset(url, destination);
  }
  return false;
}

async function cacheFirstPublicAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response.ok || response.type === 'opaque') {
    await cache.put(request, response.clone());
  }
  return response;
}

async function networkFirstPublicAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response.ok || response.type === 'opaque') {
      await cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    return cached || Response.error();
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('authorization')) return;

  const url = new URL(request.url);
  if (url.origin === self.location.origin && request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => {
      const offline = await caches.match('/offline.html', { cacheName: CACHE_NAME });
      return offline || Response.error();
    }));
    return;
  }

  if (url.origin === self.location.origin && url.pathname.startsWith('/static/')) {
    event.respondWith(
      isImmutablePublicAsset(url, request.destination)
        ? cacheFirstPublicAsset(request)
        : networkFirstPublicAsset(request)
    );
    return;
  }

  if (isPublicCdnAsset(url, request.destination)) {
    event.respondWith(
      isImmutablePublicAsset(url, request.destination)
        ? cacheFirstPublicAsset(request)
        : networkFirstPublicAsset(request)
    );
  }
});
