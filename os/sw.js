/* ============================================================================
   Omega OS — service worker

   The system has no server component, so "offline" is the normal case rather
   than a fallback. Everything the shell needs is precached at install time and
   served cache-first; the network is only consulted to refresh the cache in
   the background.

   Bump CACHE when shipping a change — the old cache is deleted on activate.
   ========================================================================== */

const CACHE = 'omega-os-v2';

const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',

  './fonts/inter-var-latin.woff2',

  './css/tokens.css',
  './css/shell.css',
  './css/overlays.css',
  './css/apps.css',
  './css/compact.css',
  './css/win11.css',

  './js/main.js',
  './js/core/dom.js',
  './js/core/bus.js',
  './js/core/store.js',
  './js/core/icons.js',
  './js/core/sound.js',
  './js/core/fs.js',

  './js/shell/windows.js',
  './js/shell/snap.js',
  './js/shell/menus.js',
  './js/shell/menubar.js',
  './js/shell/dock.js',
  './js/shell/taskbar.js',
  './js/shell/start.js',
  './js/shell/flyouts.js',
  './js/shell/desktop.js',
  './js/shell/wallpaper.js',
  './js/shell/search.js',
  './js/shell/overview.js',
  './js/shell/appgrid.js',
  './js/shell/control.js',
  './js/shell/dialogs.js',
  './js/shell/switcher.js',
  './js/shell/keyboard.js',
  './js/shell/session.js',
  './js/shell/compact.js',

  './js/apps/registry.js',
  './js/apps/files.js',
  './js/apps/terminal.js',
  './js/apps/notes.js',
  './js/apps/web.js',
  './js/apps/webpages.js',
  './js/apps/studio.js',
  './js/apps/forge.js',
  './js/apps/settings.js',
  './js/apps/calc.js',
  './js/apps/activity.js',
  './js/apps/about.js',
  './js/apps/photos.js',
  './js/apps/calendar.js',

  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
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
          '<body style="font:400 15px system-ui;background:#0b0d12;color:#e8e8ee;' +
          'display:grid;place-items:center;height:100vh;margin:0">' +
          '<p>Omega OS is not cached yet. Reconnect once to install it.</p>',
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
