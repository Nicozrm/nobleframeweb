/**
 * NobleFrame Service Worker
 * Caching strategies for optimal performance
 */

const CACHE_NAME = 'nobleframe-v1';
const STATIC_ASSETS = [
    '/',
    '/index.html',
    '/css/styles.css',
    '/js/main.js',
    '/images/hero-workspace.jpg'
];

// Install: Cache static assets
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => {
                return cache.addAll(STATIC_ASSETS);
            })
            .then(() => self.skipWaiting())
    );
});

// Activate: Clean up old caches
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames
                    .filter((name) => name !== CACHE_NAME)
                    .map((name) => caches.delete(name))
            );
        }).then(() => self.clients.claim())
    );
});

// Fetch: Cache strategies
self.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);

    // Skip non-GET requests
    if (request.method !== 'GET') return;

    // Skip external requests (fonts, etc.)
    if (url.origin !== self.location.origin) return;

    // HTML: Network First, then Cache
    if (request.headers.get('Accept').includes('text/html')) {
        event.respondWith(networkFirst(request));
        return;
    }

    // CSS/JS: Stale While Revalidate
    if (url.pathname.match(/\.(css|js)$/)) {
        event.respondWith(staleWhileRevalidate(request));
        return;
    }

    // Images: Cache First
    if (url.pathname.match(/\.(jpg|jpeg|png|gif|webp|svg|ico)$/)) {
        event.respondWith(cacheFirst(request));
        return;
    }

    // Default: Network First
    event.respondWith(networkFirst(request));
});

// Cache strategies
async function networkFirst(request) {
    try {
        const networkResponse = await fetch(request);
        const cache = await caches.open(CACHE_NAME);
        cache.put(request, networkResponse.clone());
        return networkResponse;
    } catch (error) {
        const cachedResponse = await caches.match(request);
        if (cachedResponse) return cachedResponse;
        throw error;
    }
}

async function cacheFirst(request) {
    const cachedResponse = await caches.match(request);
    if (cachedResponse) return cachedResponse;
    
    const networkResponse = await fetch(request);
    const cache = await caches.open(CACHE_NAME);
    cache.put(request, networkResponse.clone());
    return networkResponse;
}

async function staleWhileRevalidate(request) {
    const cachedResponse = await caches.match(request);
    
    const fetchPromise = fetch(request).then((networkResponse) => {
        const cache = caches.open(CACHE_NAME);
        cache.then((c) => c.put(request, networkResponse.clone()));
        return networkResponse;
    });

    return cachedResponse || fetchPromise;
}

// Background sync for form submissions (future enhancement)
self.addEventListener('sync', (event) => {
    if (event.tag === 'newsletter-submission') {
        event.waitUntil(syncNewsletterSubmissions());
    }
});

async function syncNewsletterSubmissions() {
    // Implementation for background sync
    console.log('Syncing newsletter submissions...');
}
