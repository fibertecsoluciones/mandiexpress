// Service worker de Mandi Express.
// Solo guarda CSS, JS e imágenes propias para que la app abra rápido con mala señal.
// Las páginas, la API y Socket.IO nunca pasan por aquí: siempre van directo a la red.
const CACHE = 'mandi-v29';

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

/* ---------- Notificaciones push: llegan aunque Mandi esté cerrada o el celular bloqueado ---------- */
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Mandi Express', body: e.data && e.data.text() }; }
  // Aviso del admin: el celular confirma que sí le llegó
  const confirmar = (abierto) => fetch('/api/anuncios/recibido', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ t: d.anuncio, abierto }) }).catch(() => {});
  e.waitUntil(Promise.all([d.anuncio ? confirmar(false) : null, self.registration.showNotification(d.title || 'Mandi Express', {
    body: d.body || '',
    icon: '/img/icono-192.png',
    badge: '/img/icono-192.png',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    requireInteraction: !!d.sonar,          // los pedidos se quedan en pantalla hasta que los vean
    silent: false,
    // vibración larga y fuerte (lo más que permite el celular para una página/app web)
    vibrate: d.sonar ? [800, 200, 800, 200, 800, 200, 1200] : [400, 150, 400],
    data: { url: d.url || '/', anuncio: d.anuncio || null },
    actions: [{ action: 'ver', title: d.anuncio ? 'Ver aviso' : d.url && d.url.startsWith('/p/') ? 'Ver mi pedido' : 'Ver pedido' }],
  })]));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  const t = e.notification.data && e.notification.data.anuncio;
  if (t) fetch('/api/anuncios/recibido', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t, abierto: true }) }).catch(() => {});
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => {
    const w = ws.find((x) => x.url.startsWith(url)) || ws.find((x) => new URL(x.url).origin === self.location.origin);
    if (w) { w.focus(); return w.navigate ? w.navigate(url).catch(() => {}) : null; }
    return self.clients.openWindow(url);
  }));
});
