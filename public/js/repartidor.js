import { $, esc, api, dinero, cant, toast, conectar, requiereRol, salir, beep, distancia, minutos, ic, iniciales, pinMapa } from './comun.js';

const usuario = await requiereRol('repartidor');
$('#nombre').textContent = `Hola, ${usuario.nombre}`;
$('#salir').innerHTML = ic('logout', 20);
$('#salir').addEventListener('click', async () => { pararGPS(); await salir(); });

let activo = null, disponibles = [], yo = null, mapa = null, capas = {};
let conectado = true;
try { conectado = localStorage.getItem('repConectado') !== 'no'; } catch { /* */ }

/* ---------- conectado / desconectado (solo en este celular) ---------- */
function pintarConexion() {
  $('#conectado').setAttribute('aria-pressed', conectado);
  $('#onTxt').textContent = conectado ? 'Conectado' : 'Desconectado';
  $('#onSub').textContent = conectado ? 'Recibes mandaditos de tu colonia' : 'No verás mandaditos nuevos';
  $('#bloqueDisp').classList.toggle('oculto', !conectado);
}
$('#conectado').addEventListener('click', () => {
  conectado = !conectado;
  try { localStorage.setItem('repConectado', conectado ? 'si' : 'no'); } catch { /* */ }
  pintarConexion();
  toast(conectado ? 'Estás conectado' : 'Te desconectaste');
});

/* ---------- GPS mientras hay mandadito ---------- */
let watchId = null, ultimoEnvio = 0, wakeLock = null, gpsTxt = '';
async function pedirWakeLock() {
  try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch { /* no soportado */ }
}
function iniciarGPS() {
  if (watchId != null || !navigator.geolocation) return;
  pedirWakeLock();
  watchId = navigator.geolocation.watchPosition((pos) => {
    yo = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    gpsTxt = 'Compartiendo tu ubicación. Deja esta pantalla abierta.';
    const ahora = Date.now();
    if (ahora - ultimoEnvio > 5000) { ultimoEnvio = ahora; api('/api/mandaditos/ubicacion', { method: 'POST', body: yo }).catch(() => {}); }
    actualizarMapa(); if ($('#gps')) $('#gps').textContent = gpsTxt; pintarEta();
  }, () => {
    gpsTxt = 'Activa la ubicación del celular para que el cliente te vea.';
    if ($('#gps')) $('#gps').textContent = gpsTxt;
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}
function pararGPS() {
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = null; yo = null;
  wakeLock?.release().catch(() => {}); wakeLock = null;
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && watchId != null) pedirWakeLock(); });

/* ---------- pintar ---------- */
const destino = (p) => (p.lat != null ? { lat: p.lat, lng: p.lng } : null);
const origen = (p) => (p.puesto_lat != null ? { lat: p.puesto_lat, lng: p.puesto_lng } : null);
const mapsUrl = (ll, txt) => (ll ? `https://www.google.com/maps/dir/?api=1&destination=${ll.lat},${ll.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(txt || '')}`);

function ruta(p) {
  return `<div class="ruta">
    <div><i></i><span><b>${esc(p.puesto_nombre)}</b><br><span class="m">${esc(p.puesto_direccion || 'Recoger en el puesto')}</span></span></div>
    <div><i></i><span><b>${esc(p.cliente_nombre)}</b><br><span class="m">${esc(p.direccion_entrega || '')}${p.referencia ? ` · ${esc(p.referencia)}` : ''}</span></span></div></div>`;
}
const cobro = (p) => (p.metodo_pago === 'efectivo' ? `Cobrar ${dinero(p.total)} en efectivo` : 'Ya pagado por transferencia');

function pintarActivo() {
  if (!activo) { $('#activo').innerHTML = ''; mapa = null; capas = {}; pararGPS(); return; }
  const p = activo;
  const enCamino = p.estado === 'en_camino';
  const principal = enCamino
    ? `<button class="ok" data-acc="entregado">${ic('check', 20)}Entregado y cobrado</button>`
    : p.estado === 'listo' ? `<button class="pri" data-acc="recogido">${ic('bag', 20)}Ya lo recogí</button>`
      : '<p class="m" style="align-self:center">Esperando a que el vendedor lo marque listo…</p>';
  $('#activo').innerHTML = `
    <div class="sec"><h2>${enCamino ? 'Llévalo con el cliente' : 'Ve al puesto'}</h2><span class="chip ${enCamino ? 'brand' : 'info'}">${enCamino ? 'En camino' : p.estado === 'listo' ? 'Listo para recoger' : 'Preparando'}</span></div>
    <div class="mapa-mini" id="mapa"></div>
    <article class="orden">
      <div class="top"><b>Mandadito #${p.id}</b><span class="eta" id="eta" style="margin:0"></span></div>
      <div class="cuerpo">${ruta(p)}
        <ul>${p.items.map((i) => `<li><span>${cant(i.cantidad, i.unidad)} ${esc(i.nombre)}</span></li>`).join('')}</ul>
        <p style="font-weight:700">${ic('money', 18).replace('class="ic"', 'class="ic" style="display:inline;vertical-align:-3px;margin-right:6px"')}${cobro(p)}</p>
        <p class="m" id="gps" style="margin-top:6px">${esc(gpsTxt)}</p>
      </div>
      <div class="acciones">${principal}</div>
      <div class="acciones" style="padding-top:0">
        <a class="btn out" target="_blank" rel="noopener" href="${mapsUrl(enCamino ? destino(p) : origen(p), enCamino ? p.direccion_entrega : p.puesto_nombre)}">${ic('nav', 18)}Cómo llegar</a>
        <a class="btn out" href="https://wa.me/52${esc(p.cliente_tel)}" target="_blank" rel="noopener">${ic('chat', 18)}Cliente</a>
      </div>
    </article>`;
  mapa = null; capas = {};
  actualizarMapa(); pintarEta(); iniciarGPS();
}

function pintarDisponibles() {
  $('#nDisp').textContent = disponibles.length ? `${disponibles.length}` : '';
  $('#disponibles').innerHTML = disponibles.map((p) => `<article class="orden">
    <div class="top"><span class="gana">${dinero(p.envio)}</span><span class="chip ${p.estado === 'listo' ? 'ok' : 'info'}">${p.estado === 'listo' ? 'Listo' : 'Preparando'}</span></div>
    <div class="cuerpo">${ruta(p)}<p class="m">${p.items.reduce((s, i) => s + (i.unidad === 'pieza' ? Number(i.cantidad) : 1), 0)} artículos · ${cobro(p)}</p></div>
    <div class="acciones"><button class="dark" data-tomar="${p.id}" ${activo ? 'disabled' : ''}>${activo ? 'Termina tu mandadito actual' : 'Tomar mandadito'}</button></div>
  </article>`).join('') || `<div class="vacio">${ic('bike', 44)}<p><b>No hay mandaditos por ahora</b></p><p class="m" style="margin-top:4px">Te avisamos en cuanto haya uno.</p></div>`;
}

function pintarEta() {
  const el = $('#eta'); if (!el || !activo) return;
  if (!yo) { el.textContent = ''; return; }
  const meta = activo.estado === 'en_camino' ? destino(activo) : origen(activo);
  if (!meta) { el.textContent = ''; return; }
  const m = distancia(yo, meta);
  el.textContent = `${m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m / 10) * 10 + ' m'} · ${minutos(m)} min`;
}

function actualizarMapa() {
  if (!activo || !window.L || !$('#mapa')) return;
  if (!mapa) {
    mapa = L.map('mapa', { zoomControl: false });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa);
  }
  const punto = (k, ll, color, txt, tam) => {
    if (!ll) return null;
    const pos = [ll.lat, ll.lng];
    if (capas[k]) capas[k].setLatLng(pos);
    else capas[k] = L.marker(pos, { icon: pinMapa(color, txt, tam) }).addTo(mapa);
    return pos;
  };
  const pts = [punto('puesto', origen(activo), '#e4126b', esc(iniciales(activo.puesto_nombre)), 34), punto('casa', destino(activo), '#14111a', ic('home', 16), 34), punto('yo', yo, '#1f6f8a', ic('bike', 18), 40)].filter(Boolean);
  if (!mapa._encuadrado && pts.length) { if (pts.length === 1) mapa.setView(pts[0], 16); else mapa.fitBounds(pts, { padding: [36, 36], maxZoom: 17 }); mapa._encuadrado = pts.length > 1; }
}

/* ---------- acciones ---------- */
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-tomar],[data-acc]'); if (!t) return;
  t.disabled = true;
  try {
    if (t.dataset.tomar) { await api(`/api/mandaditos/${t.dataset.tomar}/tomar`, { method: 'POST' }); toast('Mandadito tomado. Ve al puesto.'); }
    else { await api(`/api/mandaditos/${activo.id}/${t.dataset.acc}`, { method: 'POST' }); toast(t.dataset.acc === 'entregado' ? '¡Entregado! Buen trabajo' : 'Vas en camino'); }
    await cargar(); scrollTo(0, 0);
  } catch (err) { toast(err.message); await cargar(); }
});

async function cargar() {
  const antes = new Set(disponibles.map((p) => p.id));
  const d = await api('/api/mandaditos');
  const cambio = (activo?.id ?? null) !== (d.activo?.id ?? null) || activo?.estado !== d.activo?.estado;
  disponibles = d.disponibles;
  activo = d.activo;
  $('#kGanado').textContent = dinero(d.hoy.total);
  $('#kViajes').textContent = d.hoy.viajes;
  if (conectado && antes.size && !activo && disponibles.some((p) => !antes.has(p.id))) { beep(); toast('¡Hay un mandadito nuevo!'); }
  if (cambio) pintarActivo();
  pintarDisponibles();
}

pintarConexion();
await cargar();
conectar({ tipo: 'repartidores' }, { 'mandaditos:cambio': () => cargar().catch(() => {}) });
setInterval(() => cargar().catch(() => {}), 30000);
