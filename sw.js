/* Mi Ruta LTH - Service Worker v1
   Hace que la app abra offline. Cambia VERSION cuando actualices el HTML
   para forzar la recarga del cache. */

const VERSION = 'v0.4.12';
const CACHE_SHELL = 'mirutalth-shell-' + VERSION;
const CACHE_TILES = 'mirutalth-tiles';   // sin version, se queda entre updates
const CACHE_LIBS  = 'mirutalth-libs-' + VERSION;

/* App shell: lo mínimo para abrir sin señal */
const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png'
];

/* Librerías externas (Leaflet + MarkerCluster, CDN unpkg) */
const LIBS = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.css',
  'https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.Default.css',
  'https://unpkg.com/leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js'
];

const TILE_HOST = /\/\/[a-z]\.tile\.openstreetmap\.org\//i;
const TILE_MAX  = 400; // guarda hasta 400 cuadritos de mapa (zonas donde visita)

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const shell = await caches.open(CACHE_SHELL);
    await shell.addAll(SHELL).catch(()=>{});
    const libs  = await caches.open(CACHE_LIBS);
    // Las libs se piden con no-cors para que caigan al cache aunque opaquen
    await Promise.all(LIBS.map(u => fetch(u, { mode: 'no-cors' }).then(r => libs.put(u, r)).catch(()=>{})));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map(k => {
      if (k.startsWith('mirutalth-') && k !== CACHE_SHELL && k !== CACHE_TILES && k !== CACHE_LIBS) return caches.delete(k);
    }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // 1. App shell (misma origen)
  if (url.origin === self.location.origin) {
    e.respondWith(staleWhileRevalidate(req, CACHE_SHELL));
    return;
  }

  // 2. Libs CDN (unpkg)
  if (url.hostname === 'unpkg.com') {
    e.respondWith(cacheFirst(req, CACHE_LIBS));
    return;
  }

  // 3. Tiles OSM
  if (TILE_HOST.test(url.href)) {
    e.respondWith(cacheFirstTiles(req));
    return;
  }

  // 4. Apps Script (datos del Sheet) - NO cachear, la app ya tiene IndexedDB
  //    y debe hablar con el server cuando haya red.
});

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req);
  const fetchP = fetch(req).then(r => {
    if (r && r.ok) cache.put(req, r.clone());
    return r;
  }).catch(() => null);
  return cached || fetchP || new Response('', { status: 503 });
}

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const r = await fetch(req, { mode: req.mode === 'navigate' ? 'navigate' : 'cors' });
    if (r && (r.ok || r.type === 'opaque')) cache.put(req, r.clone());
    return r;
  } catch (e) {
    return cached || new Response('', { status: 503 });
  }
}

async function cacheFirstTiles(req) {
  const cache = await caches.open(CACHE_TILES);
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const r = await fetch(req);
    if (r && r.ok) {
      cache.put(req, r.clone());
      trimCache(CACHE_TILES, TILE_MAX);
    }
    return r;
  } catch (e) {
    return cached || new Response('', { status: 503 });
  }
}

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length > maxEntries) {
    // elimina los primeros (más antiguos)
    const toDelete = keys.length - maxEntries;
    for (let i = 0; i < toDelete; i++) await cache.delete(keys[i]);
  }
}
