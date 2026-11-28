/* Service worker: instala la app y los tiles para uso sin conexión. */

const SHELL_CACHE = 'busline-shell-v14';
const SHELL_FILES = [
  './', 'index.html', 'manifest.webmanifest', 'config.json',
  'css/style.css', 'js/kml.js', 'js/store.js', 'js/auth.js', 'js/auth-ui.js', 'js/app.js',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'vendor/capacitor/capacitor.js', 'vendor/capacitor/geolocation.js',
  'vendor/leaflet/images/layers.png', 'vendor/leaflet/images/layers-2x.png',
  'vendor/leaflet/images/marker-icon.png', 'vendor/leaflet/images/marker-icon-2x.png',
  'vendor/leaflet/images/marker-shadow.png',
  'data/manifest.json', 'data/notices.json', 'data/users.json', 'tiles-list.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/logo.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    let tiles = [];
    try {
      const res = await fetch('tiles-list.json');
      if (res.ok) tiles = await res.json();
    } catch { /* sin tiles adicionales */ }
    const available = [];
    for (const url of SHELL_FILES.concat(tiles)) {
      try {
        const res = await fetch(url, { method: 'HEAD' });
        if (res.ok) available.push(url);
      } catch { /* archivo no presente */ }
    }
    await cache.addAll(available);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('busline-shell-') && k !== SHELL_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.cache === 'no-store') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const cached = await cache.match(request);
    const network = fetch(request).then((res) => {
      if (res.ok) {
        cache.put(request, res.clone()).catch(() => {});
        return res;
      }
      return cached || res;
    }).catch(() => cached);
    return network || cached || Response.error();
  })());
});
