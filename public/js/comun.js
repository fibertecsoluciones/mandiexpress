// Utilidades compartidas por todas las páginas.

/* ---------- íconos (trazos de 24×24) ---------- */
const ICONOS = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  bag: 'M5 8h14l-1 12H6L5 8zm4 0V7a3 3 0 0 1 6 0v1',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 9a8 8 0 0 1 16 0',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zm10 3-5-5',
  pin: 'M12 22s7-6.5 7-12a7 7 0 1 0-14 0c0 5.5 7 12 7 12zm0-9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  back: 'M15 5l-7 7 7 7',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-13v5l3 2',
  // Moto de reparto con caja (se usa en todo lo de entregas)
  moto: 'M5.5 20a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6zm13 0a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6zM8.3 17.2h5.2l3-5.2h-5.5l-2 2.6M16.5 12l-1-4.5h2.5M2.5 7.5h6v4.5h-6z',
  store: 'M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9c0 1.7 1.3 3 3 3s3-1.3 3-3m0 0c0 1.7 1 3 2 3s2-1.3 2-3m0 0c0 1.7 1.3 3 3 3s3-1.3 3-3M10 20v-5h4v5',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z',
  check: 'M5 12l5 5L20 7',
  menu: 'M4 6h16M4 12h16M4 18h10',
  cog: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-3a7.4 7.4 0 0 0-.1-1.3l2-1.5-2-3.4-2.3 1a7.4 7.4 0 0 0-2.2-1.3L14.5 3h-5l-.3 2.5A7.4 7.4 0 0 0 7 6.8l-2.3-1-2 3.4 2 1.5a7.4 7.4 0 0 0 0 2.6l-2 1.5 2 3.4 2.3-1a7.4 7.4 0 0 0 2.2 1.3l.3 2.5h5l.3-2.5a7.4 7.4 0 0 0 2.2-1.3l2.3 1 2-3.4-2-1.5c.1-.4.1-.9.1-1.3z',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11',
  food: 'M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10M17 3c-2 0-3.5 3-3.5 6.5S15 14 17 14v7',
  leaf: 'M5 19C5 10 11 5 20 5c0 9-5 15-14 15zM5 19l7-7',
  bread: 'M4 11c0-3.3 3.6-6 8-6s8 2.7 8 6v8H4zM9 10v9M15 10v9',
  box: 'M3 7l9-4 9 4-9 4-9-4zm0 0v10l9 4 9-4V7M12 11v10',
  tools: 'M14.5 6.5a4 4 0 0 0 5 5L11 20a2.1 2.1 0 0 1-3-3l8.5-8.5',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  nav: 'M3 11l18-8-8 18-2-8z',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 10a7 7 0 0 1 14 0M17 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-4-6.3',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  x: 'M6 6l12 12M18 6 6 18',
  money: 'M3 6h18v12H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 9v.01M18 15v.01',
  bell: 'M6 9a6 6 0 1 1 12 0c0 6 2 8 2 8H4s2-2 2-8m4 11a2 2 0 0 0 4 0',
};
const ALIAS = { bike: 'moto' };              // nombres viejos que apuntan al ícono nuevo
export const ic = (n, s = 22) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONOS[ALIAS[n] || n] || ''}"/></svg>`;

export const CATEGORIAS = [
  ['', 'Todo', 'grid'], ['comida', 'Comida', 'food'], ['verdura', 'Frutas y verduras', 'leaf'],
  ['pan', 'Pan', 'bread'], ['productos', 'Productos', 'box'], ['servicios', 'Servicios', 'tools'],
];
export const icCategoria = (c) => (CATEGORIAS.find((x) => x[0] === c) || CATEGORIAS[0])[2];

/** Barra inferior del cliente. */
export function navCliente(activo) {
  let n = 0;
  try { n = (JSON.parse(localStorage.getItem('misPedidos')) || []).filter((p) => Date.now() - p.fecha < 864e5).length; } catch { /* */ }
  const it = (href, k, label, icono) => `<a href="${href}" ${activo === k ? 'aria-current="page"' : ''}>${ic(icono, 24)}<span>${label}</span>${k === 'pedidos' && n ? `<span class="num">${n}</span>` : ''}</a>`;
  return `<nav class="nav" aria-label="Navegación">${it('/', 'inicio', 'Inicio', 'home')}${it('/pedidos', 'pedidos', 'Mis pedidos', 'receipt')}${it('/login', 'vender', 'Vender', 'store')}</nav>`;
}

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
  el.innerHTML = `${ic('bell', 20)}<span></span>`;
  el.lastChild.textContent = msg;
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


/* ---------- rutas ---------- */
const toLL = (p) => (Array.isArray(p) ? { lat: p[0], lng: p[1] } : p);

/** Largo total de una ruta [[lat,lng],...] en metros. */
export function largoRuta(path) {
  let m = 0;
  for (let i = 1; i < path.length; i++) m += distancia(toLL(path[i - 1]), toLL(path[i]));
  return m;
}

/** Qué tanto falta de la ruta desde `pos` y qué tan lejos está `pos` de la ruta (desvío), en metros. */
export function avanceRuta(path, pos) {
  if (!path?.length || !pos) return null;
  let i0 = 0, min = Infinity;
  path.forEach((p, i) => { const d = distancia(pos, toLL(p)); if (d < min) { min = d; i0 = i; } });
  let restante = min;
  for (let i = i0 + 1; i < path.length; i++) restante += distancia(toLL(path[i - 1]), toLL(path[i]));
  return { restante, desvio: min };
}

/** Reduce una ruta a máximo `max` puntos (para mandarla al servidor). */
export function submuestra(path, max = 400) {
  if (path.length <= max) return path;
  const paso = Math.ceil(path.length / max);
  const out = path.filter((_, i) => i % paso === 0);
  if (out[out.length - 1] !== path[path.length - 1]) out.push(path[path.length - 1]);
  return out;
}

export const fmtDistancia = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.max(10, Math.round(m / 10) * 10)} m`);

/** Avanza `metros` sobre la ruta desde `pos` (para el modo simulación). */
export function avanzarEnRuta(path, pos, metros) {
  if (!path?.length || !pos) return pos;
  let i0 = 0, min = Infinity;
  path.forEach((p, i) => { const d = distancia(pos, toLL(p)); if (d < min) { min = d; i0 = i; } });
  let cur = pos, resta = metros;
  for (let i = i0 + 1; i < path.length; i++) {
    const sig = toLL(path[i]), d = distancia(cur, sig);
    if (d >= resta) { const f = resta / d; return { lat: cur.lat + (sig.lat - cur.lat) * f, lng: cur.lng + (sig.lng - cur.lng) * f }; }
    resta -= d; cur = sig;
  }
  return cur;
}

/**
 * Sigue el avance de un repartidor sobre una ruta, como en las apps de delivery:
 * pega su posición a la calle (proyección sobre el trazo), avanza siempre hacia adelante
 * (no "salta" a otra parte de la ruta que pase cerca) y da lo que falta y lo recorrido.
 */
export class Seguidor {
  constructor(path) {
    this.path = path.map(toLL);
    this.i = 0;
    // metros desde cada vértice hasta el final
    this.suf = new Array(this.path.length).fill(0);
    for (let k = this.path.length - 2; k >= 0; k--) this.suf[k] = this.suf[k + 1] + distancia(this.path[k], this.path[k + 1]);
    this.total = this.suf[0];
  }

  proyectar(pos, desde, hasta) {
    const kx = 111320 * Math.cos((pos.lat * Math.PI) / 180), ky = 110540;
    let mejor = null;
    for (let k = Math.max(0, desde); k < Math.min(this.path.length - 1, hasta); k++) {
      const A = this.path[k], B = this.path[k + 1];
      const ax = (A.lng - pos.lng) * kx, ay = (A.lat - pos.lat) * ky, bx = (B.lng - pos.lng) * kx, by = (B.lat - pos.lat) * ky;
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / l2)) : 0;
      const d = Math.hypot(ax + t * dx, ay + t * dy);
      if (!mejor || d < mejor.desvio) mejor = { i: k, t, desvio: d, punto: { lat: A.lat + (B.lat - A.lat) * t, lng: A.lng + (B.lng - A.lng) * t } };
    }
    return mejor;
  }

  /** Regresa { punto (pegado a la calle), desvio (m), restante (m), pendiente [[lat,lng]], hecho [[lat,lng]] }. */
  actualizar(pos) {
    if (!pos || this.path.length < 2) return null;
    // Primero busca cerca de donde iba (hacia adelante); si no cuadra, en toda la ruta
    let pr = this.proyectar(pos, this.i - 2, this.i + 40);
    if (!pr || pr.desvio > 60) {
      const todo = this.proyectar(pos, 0, this.path.length);
      if (todo && (!pr || todo.desvio < pr.desvio - 20)) pr = todo;
    }
    this.i = pr.i;
    const p = [pr.punto.lat, pr.punto.lng];
    pr.restante = distancia(pr.punto, this.path[pr.i + 1]) + this.suf[pr.i + 1];
    pr.pendiente = [p, ...this.path.slice(pr.i + 1).map((q) => [q.lat, q.lng])];
    pr.hecho = [...this.path.slice(0, pr.i + 1).map((q) => [q.lat, q.lng]), p];
    return pr;
  }
}