// Service worker de Mandi Express.
// Solo guarda CSS, JS e imágenes propias para que la app abra rápido con mala señal.
// Las páginas, la API y Socket.IO nunca pasan por aquí: siempre van directo a la red.
const CACHE = 'mandi-v10';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const esEstatico = (url) => url.origin === self.location.origin
  && (url.pathname.startsWith('/css/') || url.pathname.startsWith('/js/') || url.pathname.startsWith('/img/'));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !esEstatico(url)) return; // el navegador lo maneja normal

  // Red primero (siempre la versión más nueva); si no hay señal, la copia guardada.
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); }
        return r;
      })
      .catch(() => caches.match(e.request).then((r) => r || Response.error())),
  );
});
