// Utilidades compartidas por todas las páginas.

export const $ = (s, el = document) => el.querySelector(s);

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const dinero = (n) => '$' + Number(n || 0).toLocaleString('es-MX', { maximumFractionDigits: 2 });

export const cant = (c, unidad) => (unidad === 'pieza' ? `${Number(c)} ×` : `${Number(c)} ${esc(unidad)}`);

export const ESTADOS = {
  enviado: 'Nuevo', aceptado: 'Preparando', listo: 'Listo', en_camino: 'En camino', entregado: 'Entregado', cancelado: 'Cancelado',
};

/** fetch con JSON y errores legibles. */
export async function api(url, { method = 'GET', body } = {}) {
  const r = await fetch(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(d.error || 'Algo salió mal, intenta de nuevo');
    e.status = r.status;
    throw e;
  }
  return d;
}

let tt;
export function toast(msg) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(tt);
  tt = setTimeout(() => el.classList.remove('on'), 3200);
}

/** Conecta a Socket.IO y se une a una sala; vuelve a unirse si se reconecta. */
export function conectar(sala, eventos = {}) {
  if (!window.io) return null;
  const s = window.io();
  s.on('connect', () => s.emit('unirse', sala));
  for (const [ev, fn] of Object.entries(eventos)) s.on(ev, fn);
  return s;
}

/** Revisa la sesión; si no tiene el rol, manda al login. */
export async function requiereRol(rol) {
  const { usuario } = await api('/api/auth/yo');
  if (!usuario || usuario.rol !== rol) {
    location.href = '/login?next=' + encodeURIComponent(location.pathname);
    return new Promise(() => {}); // la página se va al login; no seguimos
  }
  return usuario;
}

export async function salir() {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  location.href = '/login';
}

/** Sonido corto para avisar pedidos nuevos (el navegador lo permite después de un toque del usuario). */
let audio;
export function beep() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 880; g.gain.value = 0.15;
    o.connect(g); g.connect(audio.destination);
    o.start(); o.stop(audio.currentTime + 0.25);
  } catch { /* sin audio */ }
}

export const iniciales = (n) => String(n).split(/\s+/).filter((w) => w.length > 2).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || 'M';

/** Distancia en metros entre dos puntos (para el tiempo estimado). */
export function distancia(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
/** Minutos aproximados en moto/bici por la colonia (~15 km/h, +30% por calles). */
export const minutos = (m) => Math.max(1, Math.round((m * 1.3) / 250));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
