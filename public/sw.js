// Service worker mínimo: guarda la "cáscara" de la app para que abra rápido con mala señal.
// La API y los datos siempre se piden a la red (nunca se sirven viejos).
const CACHE = 'mandi-v2';
const BASE = ['/', '/pedidos', '/css/app.css', '/js/comun.js', '/js/hoy.js', '/js/mispedidos.js', '/img/icono.svg', '/manifest.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/')) return;
  // Red primero; si no hay señal, lo guardado.
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r.ok && (url.pathname.startsWith('/css/') || url.pathname.startsWith('/js/') || url.pathname.startsWith('/img/'))) {
        const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia));
      }
      return r;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match('/'))),
  );
});
