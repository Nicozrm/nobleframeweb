/* ============================================================================
   NIMBUS — service worker

   There is no server component, so offline is the normal case rather than a
   fallback. Everything is precached at install time and served cache-first;
   the network is only consulted to refresh the cache in the background.

   Bump CACHE when shipping a change — the old cache is deleted on activate.
   ========================================================================== */

const CACHE = 'nimbus-v2';

const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',

  './css/tokens.css',
  './css/shell.css',
  './css/apps.css',

  './js/main.js',
  './js/core.js',
  './js/windows.js',
  './js/shell.js',
  './js/apps.js',
  './js/sound.js',
  './js/ui.js',

  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // addAll fails the whole install if any single request fails, which would
    // leave the app permanently uninstallable over a flaky connection. Cache
    // entries individually and tolerate misses instead.
    await Promise.all(PRECACHE.map(async (url) => {
      try {
        await cache.add(new Request(url, { cache: 'reload' }));
      } catch (err) {
        console.warn('[sw] could not precache', url, err);
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;   // never touch cross-origin

  // Navigations: serve the shell so a deep link or a refresh works offline.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        const cache = await caches.open(CACHE);
        cache.put('./index.html', fresh.clone());
        return fresh;
      } catch {
        const cached = await caches.match('./index.html', { ignoreSearch: true });
        return cached || new Response(
          '<!doctype html><meta charset="utf-8"><title>Offline</title>' +
          '<body style="font:400 15px system-ui;background:#10306a;color:#fff;' +
          'display:grid;place-items:center;height:100vh;margin:0">' +
          '<p>Nimbus is not cached yet. Reconnect once to install it.</p>',
          { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
        );
      }
    })());
    return;
  }

  // Everything else: cache first, then revalidate in the background so the
  // next load picks up a newer build without ever blocking on the network.
  event.respondWith((async () => {
    const cached = await caches.match(request);
    const network = fetch(request).then((response) => {
      if (response && response.ok) {
        caches.open(CACHE).then((cache) => cache.put(request, response.clone()));
      }
      return response;
    }).catch(() => null);

    return cached || (await network) || new Response('', { status: 504, statusText: 'Offline' });
  })());
});
