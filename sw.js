// Network-first service worker: always asks the server for the latest files
// and falls back to the cached copy only when offline.
//
// `cache: 'no-cache'` matters: GitHub Pages sends max-age=600, so a plain
// fetch() could be served from the browser's HTTP cache for 10 minutes after
// a deploy. no-cache makes every request revalidate (cheap 304s via ETag).
const CACHE = 'tap-trainer-v2';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  ),
);

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // The update check must always hit the network.
  if (url.pathname.endsWith('/version.json')) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request)),
  );
});
