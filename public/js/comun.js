// Utilidades compartidas por todas las páginas.

/* ---------- funciones encendidas ----------
   Lo marcado con data-f="clave" se esconde hasta que el servidor dice que esa función está encendida
   (la etiqueta <html> recibe la clase f-clave). */
export const funciones = fetch('/api/funciones').then((r) => r.json()).catch(() => ({}));
funciones.then((f) => { for (const [k, v] of Object.entries(f)) document.documentElement.classList.toggle(`f-${k}`, !!v); });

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
  send: 'M4 12l16-8-6 16-2.5-6.5zM11.5 13.5L20 4',
  check: 'M5 12l5 5L20 7',
  menu: 'M4 6h16M4 12h16M4 18h10',
  cog: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-3a7.4 7.4 0 0 0-.1-1.3l2-1.5-2-3.4-2.3 1a7.4 7.4 0 0 0-2.2-1.3L14.5 3h-5l-.3 2.5A7.4 7.4 0 0 0 7 6.8l-2.3-1-2 3.4 2 1.5a7.4 7.4 0 0 0 0 2.6l-2 1.5 2 3.4 2.3-1a7.4 7.4 0 0 0 2.2 1.3l.3 2.5h5l.3-2.5a7.4 7.4 0 0 0 2.2-1.3l2.3 1 2-3.4-2-1.5c.1-.4.1-.9.1-1.3z',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11',
  food: 'M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10M17 3c-2 0-3.5 3-3.5 6.5S15 14 17 14v7',
  pescado: 'M3 12c3-4 7-6 11-6 3 0 5 2 7 6-2 4-4 6-7 6-4 0-8-2-11-6zm0 0L2 9m1 3-1 3M16 11v.01',
  pollo: 'M14.5 4A5.5 5.5 0 0 1 20 9.5c0 4-4.5 6.5-8 6.5l-3 3a2 2 0 1 1-2.8-2.8 2 2 0 1 1 2.8-2.8l3-3c0-3.5 1-6.4 2.5-6.4z',
  pastel: 'M4 21h16v-8H4zM4 16c2 1.5 4 1.5 6 0s4-1.5 6 0 3 1 4 0M12 13V9M12 6v.01M9 9h6',
  vaso: 'M5 8h12v6a6 6 0 0 1-12 0zM17 9h1.5a2.5 2.5 0 0 1 0 5H17M8 3v2M12 3v2',
  carrito: 'M3 4h2l2.5 11h10L20 7H6.5M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm8 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  carne: 'M15.5 4.5c3 1.5 4.5 5 3 8.5s-6 6-10 5-6-4.5-4-8 8-7 11-5.5zM9 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  farmacia: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z',
  lapiz: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4',
  ropa: 'M8 3 3 6l2 4 3-1v12h8V9l3 1 2-4-5-3a4 4 0 0 1-8 0z',
  leaf: 'M5 19C5 10 11 5 20 5c0 9-5 15-14 15zM5 19l7-7',
  bread: 'M4 11c0-3.3 3.6-6 8-6s8 2.7 8 6v8H4zM9 10v9M15 10v9',
  box: 'M3 7l9-4 9 4-9 4-9-4zm0 0v10l9 4 9-4V7M12 11v10',
  tools: 'M14.5 6.5a4 4 0 0 0 5 5L11 20a2.1 2.1 0 0 1-3-3l8.5-8.5',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  nav: 'M3 11l18-8-8 18-2-8z',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 10a7 7 0 0 1 14 0M17 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-4-6.3',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  share: 'M12 3v12M7 8l5-5 5 5M5 14v6h14v-6',
  x: 'M6 6l12 12M18 6 6 18',
  money: 'M3 6h18v12H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 9v.01M18 15v.01',
  bell: 'M6 9a6 6 0 1 1 12 0c0 6 2 8 2 8H4s2-2 2-8m4 11a2 2 0 0 0 4 0',
};
const ALIAS = { bike: 'moto' };              // nombres viejos que apuntan al ícono nuevo
export const ic = (n, s = 22) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONOS[ALIAS[n] || n] || ''}"/></svg>`;

/** [clave, nombre, ícono, grupo]. La misma lista de claves que src/categorias.js. */
export const CATEGORIAS = [
  ['', 'Todo', 'grid'],
  ['comida', 'Comida y antojitos', 'food', 'Comida'], ['casa', 'Cocina de casa', 'home', 'Comida'], ['mariscos', 'Mariscos', 'pescado', 'Comida'],
  ['pollos', 'Pollos', 'pollo', 'Comida'], ['postres', 'Postres y pasteles', 'pastel', 'Comida'], ['bebidas', 'Bebidas', 'vaso', 'Comida'],
  ['pan', 'Pan', 'bread', 'Comida'],
  ['abarrotes', 'Abarrotes', 'carrito', 'Tiendas'], ['verdura', 'Frutas y verduras', 'leaf', 'Tiendas'], ['carnes', 'Carnes', 'carne', 'Tiendas'],
  ['farmacia', 'Farmacia', 'farmacia', 'Tiendas'], ['papeleria', 'Papelería', 'lapiz', 'Tiendas'], ['ropa', 'Ropa y calzado', 'ropa', 'Tiendas'],
  ['productos', 'Otros productos', 'box', 'Tiendas'],
  ['servicios', 'Servicios', 'tools', 'Servicios'],
];
/** Opciones agrupadas para un <select> de categoría. */
export function opcionesCategoria(sel = 'comida') {
  const grupos = [...new Set(CATEGORIAS.filter((c) => c[3]).map((c) => c[3]))];
  return grupos.map((g) => `<optgroup label="${g}">${CATEGORIAS.filter((c) => c[3] === g).map(([k, l]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${l}${k === 'casa' ? ' (vendo desde mi casa)' : k === 'farmacia' ? ' (sin receta)' : ''}</option>`).join('')}</optgroup>`).join('');
}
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

export const dinero = (n) => { const v = Number(n || 0); return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('es-MX', { maximumFractionDigits: 2 }); };

/** Cantidad fácil de leer: ½ kilo, 1 ¼ kilos, 2 litros, 3 órdenes (nada de 0.5). */
const NOMBRE_U = { kg: ['kilo', 'kilos'], litro: ['litro', 'litros'], orden: ['orden', 'órdenes'], paquete: ['paquete', 'paquetes'] };
const FRAC = { 25: '¼', 50: '½', 75: '¾' };
export function cantTxt(c, unidad) {
  const n = Number(c);
  if (unidad === 'pieza') return String(n);
  const [uno, varios] = NOMBRE_U[unidad] || [unidad, unidad];
  const ent = Math.floor(n + 1e-9), resto = Math.round((n - ent) * 100);
  if (resto && !FRAC[resto]) {
    if (unidad === 'kg' && n < 1) return `${Math.round(n * 1000)} gramos`;
    return `${String(n).replace('.', ',')} ${varios}`;
  }
  const num = `${ent || ''}${ent && resto ? ' ' : ''}${resto ? FRAC[resto] : ''}`;
  return `${num} ${n > 1 ? varios : uno}`;
}
/** Indicación del cliente para ese producto */
export const notaItem = (i) => (i?.nota ? `<span class="nota-item">📝 ${esc(i.nota)}</span>` : '');
export const cant = (c, unidad) => (unidad === 'pieza' ? `${Number(c)} ×` : esc(cantTxt(c, unidad)));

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
  s.on('connect', () => [].concat(sala).forEach((x) => s.emit('unirse', x)));
  for (const [ev, fn] of Object.entries(eventos)) s.on(ev, fn);
  return s;
}

/** Revisa la sesión; si no tiene el rol, manda al login. */
export async function requiereRol(rol) {
  const { usuario, como_admin, viendo } = await api('/api/auth/yo');
  if (!usuario || usuario.rol !== rol) {
    location.href = '/login?next=' + encodeURIComponent(location.pathname);
    return new Promise(() => {}); // la página se va al login; no seguimos
  }
  if (como_admin) franjaAdmin(viendo || usuario.nombre);
  else if (rol === 'vendedor' || rol === 'repartidor') {
    setTimeout(mostrarAnuncios, 700);
    let ultima = Date.now();   // si deja Mandi abierta, al volver a la pantalla revisa si hay avisos nuevos
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - ultima > 60000) { ultima = Date.now(); mostrarAnuncios(); }
    });
  }
  return usuario;
}
/** Franja fija "Estás viendo como X · Volver a admin" cuando el admin entró como otra persona. */
function franjaAdmin(quien) {
  const f = document.createElement('div');
  f.className = 'franja-admin';
  f.innerHTML = `<span>👁️ Estás viendo como <b>${esc(quien)}</b>. Lo que hagas aquí es real.</span><button type="button">Volver a admin</button>`;
  f.querySelector('button').addEventListener('click', async () => {
    await api('/api/auth/volver-admin', { method: 'POST' }).catch(() => {});
    location.href = '/admin';
  });
  document.body.prepend(f); document.body.classList.add('con-franja');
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

/**
 * Timbre de pedido nuevo (ding-dong dos veces), más fuerte que beep().
 * El navegador solo deja sonar después de un toque: por eso activarSonido() se llama en el primer toque.
 */
export function timbre() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const t0 = audio.currentTime;
    for (const [f, t] of [[988, 0], [784, 0.22], [988, 0.62], [784, 0.84]]) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + t);
      g.gain.exponentialRampToValueAtTime(0.4, t0 + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + t + 0.2);
      o.connect(g); g.connect(audio.destination);
      o.start(t0 + t); o.stop(t0 + t + 0.22);
    }
  } catch { /* sin audio */ }
}
export async function activarSonido() {
  try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); await audio.resume(); return audio.state === 'running'; } catch { return false; }
}
export const sonidoActivo = () => !!audio && audio.state === 'running';

/** Hoja que sube desde abajo (para elegir opciones, chat, editar). Regresa { el, cerrar }. */
export function hoja(html, { alCerrar } = {}) {
  const capa = document.createElement('div');
  capa.className = 'dialogo-capa';
  capa.innerHTML = `<div class="dialogo hoja" role="dialog" aria-modal="true">${html}</div>`;
  document.body.append(capa);
  requestAnimationFrame(() => capa.classList.add('on'));
  const cerrar = () => { capa.classList.remove('on'); setTimeout(() => capa.remove(), 200); alCerrar?.(); };
  capa.addEventListener('click', (e) => { if (e.target === capa || e.target.closest('[data-cerrar-hoja]')) cerrar(); });
  return { el: capa.querySelector('.dialogo'), cerrar };
}

/**
 * Chat del pedido (cliente ↔ repartidor). `url` = GET/POST de mensajes; `yo` = 'cliente' | 'repartidor'.
 * Los mensajes nuevos llegan por socket: la página llama a chat.agregar(m). Regresa { agregar, cerrar, abierto() }.
 */
export async function abrirChat({ titulo, url, yo, rapidos = [], alCerrar }) {
  let abierta = true;
  const vistos = new Set();
  const h = hoja(`<h2>${esc(titulo)}</h2><p class="m">Se cierra al entregar el pedido. No se comparten teléfonos.</p>
    <div class="chat-lista" id="chatLista" aria-live="polite"></div>
    <div class="chat-rapidos">${rapidos.map((t) => `<button type="button" class="out" data-rapido="${esc(t)}">${esc(t)}</button>`).join('')}</div>
    <form class="chat-form" id="chatForm"><input id="chatTxt" maxlength="300" placeholder="Escribe un mensaje…" autocomplete="off" aria-label="Mensaje">
    <button class="pri" aria-label="Enviar">${ic('send', 20)}</button></form>`, { alCerrar: () => { abierta = false; alCerrar?.(); } });
  const lista = h.el.querySelector('#chatLista');
  const agregar = (m) => {
    if (!m || vistos.has(m.id)) return;
    vistos.add(m.id);
    const hora = new Date(m.creado).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
    const quien = m.de === yo ? '' : `<b class="chat-quien">${{ cliente: 'Cliente', repartidor: 'Repartidor', puesto: 'Puesto' }[m.de] || ''}</b>`;
    lista.insertAdjacentHTML('beforeend', `<div class="burbuja ${m.de === yo ? 'mia' : ''}">${quien}${esc(m.texto)}<small>${hora}</small></div>`);
    lista.scrollTop = lista.scrollHeight;
  };
  const enviar = async (texto) => {
    if (!texto.trim()) return;
    try { const { mensaje } = await api(url, { method: 'POST', body: { texto } }); agregar(mensaje); h.el.querySelector('#chatTxt').value = ''; }
    catch (err) { toast(err.message); }
  };
  h.el.querySelector('#chatForm').addEventListener('submit', (e) => { e.preventDefault(); enviar(h.el.querySelector('#chatTxt').value); });
  h.el.addEventListener('click', (e) => { const r = e.target.closest('[data-rapido]'); if (r) enviar(r.dataset.rapido); });
  try {
    const d = await api(url);
    d.mensajes.forEach(agregar);
    if (!d.mensajes.length) lista.innerHTML = '<p class="m" style="text-align:center;padding:12px 0" id="chatVacio">Aún no hay mensajes.</p>';
    if (!d.abierto) h.el.querySelector('#chatForm').outerHTML = '<p class="m">Este chat ya se cerró.</p>';
  } catch (err) { toast(err.message); }
  const quitarVacio = new MutationObserver(() => lista.querySelector('#chatVacio') && lista.children.length > 1 && lista.querySelector('#chatVacio').remove());
  quitarVacio.observe(lista, { childList: true });
  return { agregar, cerrar: h.cerrar, abierto: () => abierta };
}

/** "★ 4.8 (12)" si ya tiene calificaciones. */
export const estrellas = (c) => (c && Number(c.n) > 0 ? `★ ${Number(c.promedio).toFixed(1)} (${c.n})` : '');

/** Opciones elegidas de un producto: "Salsa: verde · Extras: queso, nopal" */
export function textoOpciones(ops = []) {
  const por = new Map();
  for (const o of ops) por.set(o.grupo, [...(por.get(o.grupo) || []), o.nombre]);
  return [...por].map(([g, n]) => `${g}: ${n.join(', ')}`).join(' · ');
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

/* ---------- "Agrega Mandi a tu pantalla de inicio" ---------- */
// Android/Chrome avisa que se puede instalar; guardamos el aviso para usarlo cuando convenga (después del primer pedido).
let avisoInstalar = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); avisoInstalar = e; });
const yaInstalada = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** Muestra en `el` la invitación a agregar Mandi al inicio del celular, si aplica. */
export function invitarInstalar(el) {
  if (!el || yaInstalada()) return;
  try { if (localStorage.getItem('instalarNo')) return; } catch { /* */ }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const como = avisoInstalar ? '' : ios
    ? '<p class="m" style="margin-top:6px">Toca <b>Compartir</b> abajo en Safari y luego <b>Agregar a inicio</b>.</p>'
    : '<p class="m" style="margin-top:6px">En el menú <b>⋮</b> de tu navegador elige <b>Agregar a pantalla de inicio</b>.</p>';
  el.innerHTML = `<div class="panel" style="margin:16px 0 0;text-align:left;display:flex;gap:12px;align-items:flex-start">
    <span class="logo" style="flex:none;width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;background:var(--brand);color:#fff;font-weight:800">M</span>
    <div style="flex:1"><b>Agrega Mandi a tu pantalla de inicio</b><p class="m" style="margin-top:2px">La próxima vez entras directo, como una app, sin buscar el link.</p>${como}
    <div class="fila" style="margin-top:10px">${avisoInstalar ? '<button type="button" class="pri sm" data-instalar>Agregar</button>' : ''}<button type="button" class="out sm" data-instalar-no>Ahora no</button></div></div></div>`;
  el.onclick = async (e) => {
    if (e.target.closest('[data-instalar]') && avisoInstalar) {
      avisoInstalar.prompt();
      const r = await avisoInstalar.userChoice.catch(() => null);
      avisoInstalar = null;
      if (r?.outcome === 'accepted') { el.innerHTML = ''; toast('¡Listo! Ya tienes Mandi en tu inicio'); }
    } else if (e.target.closest('[data-instalar-no]')) {
      try { localStorage.setItem('instalarNo', '1'); } catch { /* */ }
      el.innerHTML = '';
    }
  };
}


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

/* ---------- UX: diálogo de confirmación ---------- */
/** Hoja inferior para confirmar acciones importantes. Regresa una promesa con true/false. */
export function confirmar({ titulo, texto = '', si = 'Sí', no = 'Cancelar', peligro = false }) {
  return new Promise((resolver) => {
    const previo = document.activeElement;
    const capa = document.createElement('div');
    capa.className = 'dialogo-capa';
    capa.innerHTML = `<div class="dialogo" role="alertdialog" aria-modal="true" aria-labelledby="dlgT" aria-describedby="dlgX">
      <h2 id="dlgT"></h2><p class="m" id="dlgX"></p>
      <div class="fila"><button class="out" data-r="0"></button><button class="${peligro ? 'peligro-lleno' : 'pri'}" data-r="1"></button></div></div>`;
    capa.querySelector('#dlgT').textContent = titulo;
    capa.querySelector('#dlgX').textContent = texto;
    capa.querySelector('[data-r="0"]').textContent = no;
    capa.querySelector('[data-r="1"]').textContent = si;
    const cerrar = (r) => { capa.classList.remove('on'); setTimeout(() => capa.remove(), 200); document.removeEventListener('keydown', tecla); previo?.focus?.(); resolver(r); };
    const tecla = (e) => { if (e.key === 'Escape') cerrar(false); };
    capa.addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) cerrar(b.dataset.r === '1'); else if (e.target === capa) cerrar(false); });
    document.addEventListener('keydown', tecla);
    document.body.append(capa);
    requestAnimationFrame(() => capa.classList.add('on'));
    capa.querySelector('[data-r="0"]').focus();
  });
}

/* ---------- UX: mantener presionado para confirmar ---------- */
/**
 * Convierte un botón en "mantén presionado" (evita toques accidentales, p. ej. en la moto).
 * Con teclado o lector de pantalla pide confirmación con un diálogo.
 */
export function mantenerPresionado(boton, accion, { ms = 900, titulo = '¿Confirmas?' } = {}) {
  let t0 = 0, raf = 0, listo = false;
  boton.classList.add('mantener');
  const fin = () => { cancelAnimationFrame(raf); boton.style.setProperty('--p', 0); boton.classList.remove('presionando'); };
  const paso = (t) => {
    const p = Math.min(1, (t - t0) / ms);
    boton.style.setProperty('--p', p);
    if (p >= 1) { listo = true; fin(); if (navigator.vibrate) navigator.vibrate(40); accion(); return; }
    raf = requestAnimationFrame(paso);
  };
  boton.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    // Captura el dedo: si la pantalla se recorre unos píxeles mientras lo sostiene, no se cancela
    try { boton.setPointerCapture(e.pointerId); } catch { /* */ }
    listo = false; t0 = performance.now(); boton.classList.add('presionando'); raf = requestAnimationFrame(paso);
  });
  // Solo se cancela al levantar el dedo (o si el sistema cancela el toque)
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => boton.addEventListener(ev, fin));
  boton.addEventListener('contextmenu', (e) => e.preventDefault());
  boton.addEventListener('click', async (e) => {
    e.preventDefault(); e.stopPropagation();
    if (e.detail === 0 && !listo && await confirmar({ titulo })) accion();   // teclado
    else if (e.detail > 0 && !listo) toast('Mantén presionado el botón para confirmar');
  });
}

/* ---------- UX: aviso de sin conexión ---------- */
function avisoRed() {
  let el = document.getElementById('sinRed');
  if (navigator.onLine) { el?.classList.remove('on'); return; }
  if (!el) { el = document.createElement('div'); el.id = 'sinRed'; el.className = 'sin-red'; el.setAttribute('role', 'status'); el.textContent = 'Sin conexión. Revisando tu señal…'; document.body.append(el); }
  requestAnimationFrame(() => el.classList.add('on'));
}
addEventListener('online', avisoRed);
addEventListener('offline', avisoRed);
if (typeof document !== 'undefined' && document.readyState !== 'loading') avisoRed(); else addEventListener('DOMContentLoaded', avisoRed);

/* ---------- UX: utilidades de presentación ---------- */
/** "hace 3 min" */
export function haceCuanto(fecha) {
  const min = Math.floor((Date.now() - new Date(fecha).getTime()) / 60000);
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  return `hace ${h} h${min % 60 ? ` ${min % 60} min` : ''}`;
}

/** Siluetas de carga (skeleton). tipo: 'tienda' | 'producto' | 'fila' */
export function esqueleto(n = 3, tipo = 'tienda') {
  const uno = {
    tienda: '<div class="sk-tienda"><div class="sk sk-portada"></div><div class="sk sk-linea" style="width:60%"></div><div class="sk sk-linea" style="width:85%"></div></div>',
    producto: '<div class="prod"><div class="txt"><div class="sk sk-linea" style="width:55%"></div><div class="sk sk-linea" style="width:30%"></div></div><div class="sk" style="width:44px;height:44px;border-radius:14px"></div></div>',
    fila: '<div class="item"><div class="sk" style="width:44px;height:44px;border-radius:14px"></div><div class="txt"><div class="sk sk-linea" style="width:60%"></div><div class="sk sk-linea" style="width:40%"></div></div></div>',
  }[tipo];
  return `<div aria-busy="true" aria-label="Cargando">${uno.repeat(n)}</div>`;
}

/** Formatea un teléfono de 10 dígitos mientras se escribe: 55 1234 5678 */
export function formatoTelefono(v) {
  const d = String(v).replace(/\D/g, '').slice(0, 10);
  return [d.slice(0, 2), d.slice(2, 6), d.slice(6)].filter(Boolean).join(' ');
}

/** Marca un campo como inválido con su mensaje debajo (o lo limpia con msg vacío). */
export function marcarCampo(input, msg) {
  const id = `${input.id}-err`;
  let el = document.getElementById(id);
  if (!msg) { input.removeAttribute('aria-invalid'); el?.remove(); return; }
  input.setAttribute('aria-invalid', 'true');
  if (!el) { el = document.createElement('p'); el.id = id; el.className = 'campo-err'; input.insertAdjacentElement('afterend', el); input.setAttribute('aria-describedby', id); }
  el.textContent = msg;
}

/** Reduce una foto en el celular antes de subirla (data URL JPEG). */
export async function reducirFoto(f, max = 1100) {
  const img = await createImageBitmap(f);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}
/** Avance hacia el bono por meta: "Llevas 4 de 10 pedidos para tu bono de $100". */
export function metaTxt(m, palabra = 'pedidos') {
  if (!m) return '';
  if (m.cobrado) return `<p class="m meta-ok">🎉 Ya ganaste tu bono de ${dinero(m.monto)} por completar ${m.entregas} ${palabra}.</p>`;
  const pct = Math.round((m.llevas / m.entregas) * 100);
  return `<div class="meta"><p class="m">🎁 Llevas <b>${m.llevas} de ${m.entregas}</b> ${palabra} para tu bono de <b>${dinero(m.monto)}</b></p>
    <div class="meta-barra" role="progressbar" aria-valuemin="0" aria-valuemax="${m.entregas}" aria-valuenow="${m.llevas}" aria-label="Avance para el bono"><span style="width:${pct}%"></span></div></div>`;
}
/** Bloque para subir el comprobante de una recarga. */
export const comprobanteHtml = (id) => `<label for="${id}">Foto de tu comprobante</label>
  <div class="foto-cara foto-doc" id="${id}Caja" tabindex="-1"><span class="foto-cara-img" id="${id}Prev" aria-hidden="true"></span>
    <span><b>Obligatoria</b><br><span class="m">Del ticket de OXXO o la captura de tu transferencia.</span>
      <label class="btn out sm" for="${id}" style="margin-top:8px;display:flex;width:max-content" id="${id}Btn">Subir foto</label></span>
    <input type="file" id="${id}" accept="image/*" class="oculto"></div>`;

/* ---------- datos para transferir, cada uno con su botón "Copiar" ---------- */
/** Un renglón: etiqueta, valor y "Copiar". Los números se copian sin espacios (así los acepta la app del banco). */
export function filaCopiar(etiqueta, valor, copiar = null) {
  if (!valor) return '';
  const v = String(valor).trim();
  const copia = copiar ?? (/^[\d\s-]+$/.test(v) ? v.replace(/[\s-]/g, '') : v);
  return `<div class="fila-copiar"><span class="m">${esc(etiqueta)}</span><b>${esc(v)}</b>
    <button type="button" class="out sm" data-copiar-dato="${esc(copia)}" data-que="${esc(etiqueta)}" aria-label="Copiar ${esc(etiqueta)}">${ic('copy', 15)}Copiar</button></div>`;
}
/**
 * Texto de datos (ej. RECARGA_DATOS): cada renglón "Etiqueta: valor" sale con su botón Copiar;
 * los renglones sin ":" se muestran como texto. `extra` agrega renglones al final (ej. el concepto).
 */
export function datosCopiables(texto, extra = []) {
  const lineas = String(texto || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const html = lineas.map((l) => {
    const i = l.indexOf(':');
    return i > 0 && i < 40 && l.slice(i + 1).trim() ? filaCopiar(l.slice(0, i).trim(), l.slice(i + 1).trim()) : `<p class="m" style="margin:6px 0">${esc(l)}</p>`;
  }).join('') + extra.map(([e, v]) => filaCopiar(e, v)).join('');
  return `<div class="datos-copiar">${html}</div>`;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copiar-dato]'); if (!b) return;
  const v = b.dataset.copiarDato;
  try { await navigator.clipboard.writeText(v); }
  catch {
    const t = document.createElement('textarea'); t.value = v; t.setAttribute('readonly', ''); t.style.position = 'absolute'; t.style.left = '-9999px';
    document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch { /* sin portapapeles */ } t.remove();
  }
  toast(`Copiado: ${b.dataset.que || 'dato'}`);
  const antes = b.innerHTML; b.innerHTML = `${ic('check', 15)}Copiado`; setTimeout(() => { b.innerHTML = antes; }, 1500);
});

/* ---------- Verificar la cuenta con INE (se pide después del registro) ---------- */
/** Pinta en `el` la tarjeta para subir INE y selfie. No pinta nada si ya está verificado.
 *  Devuelve el estado { verificado, enviada, nota, rol }. */
export async function montarVerificacion(el, alCambiar) {
  let st;
  try { st = await api('/api/auth/verificacion'); } catch { el.innerHTML = ''; return null; }
  if (st.verificado || (!st.pedir && !st.enviada && !st.nota)) { el.innerHTML = ''; alCambiar?.(st); return st; }
  const rep = st.rol === 'repartidor';
  const porque = rep
    ? (st.bloqueado ? 'Para hacer tu <b>viaje 10</b> y ganar tu <b>bono de $100</b>, necesitamos confirmar que eres tú.' : `¡Ya casi! Te faltan <b>${Math.max(1, 10 - st.entregas)} viajes</b> para tu bono de $100. Para el viaje 10 necesitamos confirmar que eres tú.`)
    : `¡Ya casi llegas a tu bono de $100! Verifica tu cuenta para que tus clientes sepan que tu puesto es de confianza.`;
  if (st.enviada) {
    el.innerHTML = `<div class="verif-caja enviada" role="status"><b>⏳ Estamos revisando tus fotos</b>
      <p class="m">Te avisamos en cuanto quede lista tu cuenta. ${rep ? 'Mientras, ya puedes ver los pedidos.' : ''}</p></div>`;
    alCambiar?.(st); return st;
  }
  const docs = { ine: null, selfie: null };
  el.innerHTML = `<div class="verif-caja">
    <b>🪪 Verifica tu cuenta</b>
    <p class="m">${porque} Solo Mandi ve estas fotos y <b>se borran al revisarlas</b>.</p>
    ${st.nota ? `<p class="verif-nota">${esc(st.nota)}</p>` : ''}
    <div class="foto-cara foto-doc" data-c="ine"><span class="foto-cara-img" aria-hidden="true"></span>
      <span><b>Frente de tu INE</b><br><span class="m">Que se lean tu nombre y tu foto.</span>
      <label class="btn out sm verif-btn">Tomar foto<input type="file" accept="image/*" capture="environment" class="oculto" data-doc="ine"></label></span></div>
    <div class="foto-cara foto-doc" data-c="selfie"><span class="foto-cara-img" aria-hidden="true"></span>
      <span><b>Selfie con tu INE</b><br><span class="m">Sostén tu INE junto a tu cara.</span>
      <label class="btn out sm verif-btn">Tomar selfie<input type="file" accept="image/*" capture="user" class="oculto" data-doc="selfie"></label></span></div>
    <button type="button" class="pri blk verif-enviar" disabled>Enviar fotos</button></div>`;
  const enviar = el.querySelector('.verif-enviar');
  el.querySelectorAll('[data-doc]').forEach((inp) => inp.addEventListener('change', async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    const k = inp.dataset.doc, caja = el.querySelector(`[data-c="${k}"]`);
    try {
      docs[k] = await reducirFoto(f, k === 'ine' ? 1100 : 900);
      caja.querySelector('.foto-cara-img').style.backgroundImage = `url(${docs[k]})`;
      inp.parentElement.firstChild.textContent = 'Cambiar';
    } catch { toast('No se pudo leer la foto. Prueba otra vez.'); }
    enviar.disabled = !(docs.ine && docs.selfie);
  }));
  enviar.addEventListener('click', async () => {
    enviar.disabled = true; enviar.textContent = 'Enviando…';
    try {
      await api('/api/auth/verificacion', { method: 'POST', body: { ine: docs.ine, selfie_ine: docs.selfie } });
      toast('¡Listo! Revisamos tus fotos y te avisamos');
      montarVerificacion(el, alCambiar);
    } catch (e) { toast(e.message); enviar.disabled = false; enviar.textContent = 'Enviar fotos'; }
  });
  alCambiar?.(st); return st;
}

/* ---------- Completar perfil: datos que se piden después del registro (por ahora, la localidad del repartidor) ---------- */
export async function montarPerfil(el) {
  let st;
  try { st = await api('/api/auth/perfil'); } catch { el.innerHTML = ''; return; }
  if (!st.falta.length) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="verif-caja"><b>📍 Completa tu perfil</b>
    <p class="m">¿En qué localidad vives? Así te mandamos viajes cerca de ti.</p>
    <div class="seg" style="margin-top:10px">${st.localidades.map((l) => `<button type="button" data-loc="${esc(l)}" aria-pressed="false">${esc(l)}</button>`).join('')}</div></div>`;
  el.querySelector('.seg').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-loc]'); if (!b) return;
    el.querySelectorAll('[data-loc]').forEach((x) => { x.disabled = true; x.setAttribute('aria-pressed', x === b); });
    try { await api('/api/auth/perfil', { method: 'POST', body: { localidad: b.dataset.loc } }); toast('¡Listo! Guardamos tu localidad'); el.innerHTML = ''; }
    catch (err) { toast(err.message); el.querySelectorAll('[data-loc]').forEach((x) => { x.disabled = false; }); }
  });
}

/* ---------- Cambiar mi PIN (botón 🔑 en el panel del puesto y del repartidor) ---------- */
document.addEventListener('click', (e) => {
  if (!e.target.closest('#miPin')) return;
  let d = document.getElementById('dlgPin');
  if (!d) {
    d = document.createElement('dialog'); d.id = 'dlgPin'; d.className = 'dlg-pin';
    d.innerHTML = `<form method="dialog" novalidate><h2 style="margin:0 0 6px">Cambiar mi PIN</h2>
      <label for="pinAct">PIN actual</label><input id="pinAct" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password">
      <label for="pinNue">PIN nuevo (4 a 6 números)</label><input id="pinNue" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password">
      <label for="pinNue2">Repite el PIN nuevo</label><input id="pinNue2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password">
      <p class="err" id="pinErr"></p>
      <div style="display:flex;gap:8px;margin-top:14px"><button type="button" class="out" id="pinNo" style="flex:1">Cancelar</button><button class="pri" id="pinSi" style="flex:1">Guardar</button></div></form>`;
    document.body.appendChild(d);
    d.querySelector('#pinNo').addEventListener('click', () => d.close());
    d.querySelector('form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const act = d.querySelector('#pinAct').value, nue = d.querySelector('#pinNue').value, err = d.querySelector('#pinErr');
      if (nue !== d.querySelector('#pinNue2').value) { err.textContent = 'Los PIN nuevos no coinciden'; return; }
      try { await api('/api/auth/pin', { method: 'POST', body: { actual: act, nuevo: nue } }); d.close(); toast('¡Listo! Tu PIN cambió. Úsalo la próxima vez que entres.'); }
      catch (x) { err.textContent = x.message; }
    });
  }
  d.querySelectorAll('input').forEach((i) => { i.value = ''; }); d.querySelector('#pinErr').textContent = ''; d.showModal();
});

/* ---------- Avisos (notificaciones push) ---------- */
const b64 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
export const avisosPosibles = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
/** Pide el permiso del celular en el mismo toque (Entrar / Hacer pedido), sin tarjeta extra.
 *  Regresa una promesa que se resuelve sola a los 15 s si la persona no contesta, para no frenar nada. */
export function pedirPermisoAvisos() {
  if (!avisosPosibles()) return Promise.resolve('no');   // iPhone en Safari: no existe Notification (no truena)
  if (Notification.permission !== 'default') return Promise.resolve(Notification.permission);
  const p = Notification.requestPermission().catch(() => 'default');
  return Promise.race([p, new Promise((r) => setTimeout(() => r('default'), 15000))]);
}
/** Pide permiso (si hace falta) y liga este celular al usuario o al pedido. Regresa true si quedó activo. */
export async function activarAvisos({ token = null, preguntar = true } = {}) {
  if (!avisosPosibles()) return false;
  try {
    if (Notification.permission === 'denied') return false;
    if (Notification.permission !== 'granted') { if (!preguntar) return false; if (await Notification.requestPermission() !== 'granted') return false; }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) { const { clave } = await api('/api/push/clave'); sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(clave) }); }
    await api('/api/push/suscribir', { method: 'POST', body: { sub: sub.toJSON(), token } });
    return true;
  } catch { return false; }
}
/** Tarjeta "Activa los avisos" (solo si hace falta). Si ya dio permiso, se liga en silencio. */
export async function tarjetaAvisos(dondeSel, { titulo, texto, token = null } = {}) {
  if (!avisosPosibles()) return;
  if (Notification.permission === 'granted') { activarAvisos({ token, preguntar: false }); return; }
  const donde = document.querySelector(dondeSel); if (!donde) return;
  const negado = Notification.permission === 'denied';
  const t = document.createElement('div');
  t.className = 'tarjeta-avisos';
  t.innerHTML = `<div class="ta-ico" aria-hidden="true">🔔</div><div class="ta-txt"><b>${esc(titulo)}</b><span>${esc(negado ? 'Los avisos están bloqueados. Actívalos en los ajustes del navegador: Configuración del sitio → Notificaciones → Permitir.' : texto)}</span></div>
    ${negado ? '' : '<button type="button" class="pri sm">Activar avisos</button>'}<button type="button" class="ta-x" aria-label="Cerrar">×</button>`;
  t.querySelector('.ta-x').addEventListener('click', () => t.remove());
  t.querySelector('.pri')?.addEventListener('click', async () => {
    const ok = await activarAvisos({ token });
    if (ok) { t.remove(); toast('🔔 ¡Listo! Te avisaremos aunque Mandi esté cerrada'); }
    else if (Notification.permission === 'denied') t.querySelector('span').textContent = 'Los avisos quedaron bloqueados. Actívalos en Configuración del sitio → Notificaciones.';
  });
  donde.before(t);
}

/* ---------- Avisos del admin: ventana dentro de la app con botón "Enterado" ---------- */
let anunciosAbiertos = false;
export async function mostrarAnuncios() {
  if (anunciosAbiertos) return;
  let lista = [];
  try { lista = (await api('/api/anuncios/pendientes')).anuncios || []; } catch { return; }
  if (!lista.length) return;
  anunciosAbiertos = true;
  for (const a of lista) {
    await new Promise((listo) => {
      const capa = document.createElement('div');
      capa.className = 'dialogo-capa';
      capa.innerHTML = `<div class="dialogo anuncio" role="alertdialog" aria-modal="true" aria-labelledby="anT">
        <div class="an-ico" aria-hidden="true">📢</div><p class="an-de">Aviso de Mandi Express</p>
        <h2 id="anT"></h2><p class="an-msg"></p>
        <button class="pri blk" type="button">Enterado ✅</button></div>`;
      capa.querySelector('#anT').textContent = a.titulo;
      capa.querySelector('.an-msg').textContent = a.mensaje;
      capa.querySelector('button').addEventListener('click', async (e) => {
        e.target.disabled = true;
        try { await api(`/api/anuncios/${a.id}/enterado`, { method: 'POST' }); } catch { /* se vuelve a mostrar la próxima vez */ }
        capa.classList.remove('on'); setTimeout(() => { capa.remove(); listo(); }, 200);
      });
      document.body.append(capa);
      requestAnimationFrame(() => capa.classList.add('on'));
    });
  }
  anunciosAbiertos = false;
}
