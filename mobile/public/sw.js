// PetAuto web app service worker. Registered by src/main.tsx only when the app
// is served by the API under /app or /clinic (never inside the Capacitor app).
//
// - Navigations: network first, falling back to the cached index.html, so the
//   installed app opens offline and the newest build is used whenever online.
// - Build assets (/assets/*, hashed file names): stale-while-revalidate.
// - The API (/v1/*) and everything else: never cached.
const VERSION = 'v1';
const PAGE_CACHE = `petauto-page-${VERSION}`;
const ASSET_CACHE = `petauto-assets-${VERSION}`;
const KEEP = new Set([PAGE_CACHE, ASSET_CACHE]);
// The scope the worker was registered with: "/app/" or "/clinic/".
const scopePath = new URL(self.registration.scope).pathname;
const INDEX = new URL(`${scopePath}index.html`, self.location.origin).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(PAGE_CACHE)
      .then((cache) => cache.add(new Request(INDEX, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/v1/')) return; // the API is never cached

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(PAGE_CACHE).then((cache) => cache.put(INDEX, copy));
          }
          return res;
        })
        .catch(() => caches.match(INDEX).then((hit) => hit ?? Response.error())),
    );
    return;
  }

  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        const refresh = fetch(request)
          .then((res) => {
            if (res.ok) cache.put(request, res.clone());
            return res;
          })
          .catch(() => hit);
        return hit ?? refresh;
      }),
    );
  }
});
