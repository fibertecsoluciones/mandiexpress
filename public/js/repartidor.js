import { $, esc, api, dinero, cant, toast, conectar, requiereRol, salir, beep, distancia, minutos } from './comun.js';

const usuario = await requiereRol('repartidor');
$('#nombre').textContent = `Hola, ${usuario.nombre}`;
$('#salir').addEventListener('click', async () => { pararGPS(); await salir(); });

let activo = null, disponibles = [], yo = null, mapa = null, capas = {};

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
    gpsTxt = 'Compartiendo tu ubicación con el cliente. Deja esta pantalla abierta.';
    const ahora = Date.now();
    if (ahora - ultimoEnvio > 5000) { ultimoEnvio = ahora; api('/api/mandaditos/ubicacion', { method: 'POST', body: yo }).catch(() => {}); }
    actualizarMapa(); $('#gps') && ($('#gps').textContent = gpsTxt); pintarEta();
  }, () => {
    gpsTxt = 'Activa la ubicación del celular para que el cliente te vea en el mapa.';
    $('#gps') && ($('#gps').textContent = gpsTxt);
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

function tarjeta(p, botones) {
  const cobro = p.metodo_pago === 'efectivo' ? `Cobrar ${dinero(p.total)} en efectivo` : 'Ya pagado por transferencia';
  return `<article class="card"><div class="tot"><b>Mandadito #${p.id}</b><span class="pill y">${dinero(p.envio)}</span></div>
    <p style="margin:6px 0"><b>Recoger:</b> ${esc(p.puesto_nombre)}${p.puesto_direccion ? ' · ' + esc(p.puesto_direccion) : ''}<br>
    <b>Entregar:</b> ${esc(p.direccion_entrega || '')}${p.referencia ? ` (${esc(p.referencia)})` : ''} · ${esc(p.cliente_nombre)}</p>
    <ul style="margin:6px 0;padding-left:18px">${p.items.map((i) => `<li>${cant(i.cantidad, i.unidad)} ${esc(i.nombre)}</li>`).join('')}</ul>
    <p class="m">${cobro}</p>${botones}</article>`;
}

function pintar() {
  if (activo) {
    const p = activo;
    const etapa = p.estado === 'en_camino'
      ? `<a class="btn az blk" target="_blank" rel="noopener" href="${mapsUrl(destino(p), p.direccion_entrega)}">Cómo llegar con el cliente</a>
         <button class="ok blk" data-acc="entregado">Entregado y cobrado</button>`
      : `<a class="btn az blk" target="_blank" rel="noopener" href="${mapsUrl(origen(p), p.puesto_nombre)}">Cómo llegar al puesto</a>
         ${p.estado === 'listo' ? '<button class="pri blk" data-acc="recogido">Ya lo recogí</button>' : '<p class="m" style="margin-top:10px">Esperando a que el vendedor lo marque listo…</p>'}`;
    $('#activo').innerHTML = `<h2>Mi mandadito</h2><p class="eta" id="eta"></p><div class="mapa" id="mapa"></div>
      ${tarjeta(p, `${etapa}<a class="btn blk" href="https://wa.me/52${esc(p.cliente_tel)}" target="_blank" rel="noopener">WhatsApp del cliente</a><p class="m" id="gps">${esc(gpsTxt)}</p>`)}`;
    mapa = null; capas = {};
    actualizarMapa(); pintarEta();
    iniciarGPS();
  } else {
    $('#activo').innerHTML = '';
    mapa = null; capas = {};
    pararGPS();
  }
  pintarDisponibles();
}

function pintarDisponibles() {
  $('#disponibles').innerHTML = disponibles.map((p) => tarjeta(p,
    `<button class="acc blk" data-tomar="${p.id}" ${activo ? 'disabled' : ''}>${activo ? 'Termina tu mandadito actual' : 'Tomar mandadito'}</button>`)).join('')
    || '<p class="vacio">No hay mandaditos por ahora. Te avisamos cuando haya uno.</p>';
}

function pintarEta() {
  const el = $('#eta'); if (!el || !activo) return;
  if (!yo) { el.textContent = 'Esperando tu ubicación…'; return; }
  const meta = activo.estado === 'en_camino' ? destino(activo) : origen(activo);
  if (!meta) { el.textContent = ''; return; }
  const m = distancia(yo, meta);
  el.textContent = `${activo.estado === 'en_camino' ? 'A la entrega' : 'Al puesto'}: ${m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m / 10) * 10 + ' m'} · ~${minutos(m)} min`;
}

function actualizarMapa() {
  if (!activo || !window.L || !$('#mapa')) return;
  if (!mapa) {
    mapa = L.map('mapa', { zoomControl: false });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa);
  }
  const punto = (k, ll, color, txt) => {
    if (!ll) return null;
    const pos = [ll.lat, ll.lng];
    if (capas[k]) capas[k].setLatLng(pos);
    else capas[k] = L.circleMarker(pos, { radius: k === 'yo' ? 10 : 8, color: '#fff', weight: 3, fillColor: color, fillOpacity: 1 }).addTo(mapa).bindTooltip(txt);
    return pos;
  };
  const pts = [punto('puesto', origen(activo), '#b5135f', esc(activo.puesto_nombre)), punto('casa', destino(activo), '#22121a', 'Entrega'), punto('yo', yo, '#1f6f8a', 'Tú')].filter(Boolean);
  if (!mapa._encuadrado && pts.length) { pts.length === 1 ? mapa.setView(pts[0], 16) : mapa.fitBounds(pts, { padding: [40, 40], maxZoom: 17 }); mapa._encuadrado = pts.length > 1; }
}

/* ---------- acciones ---------- */
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-tomar],[data-acc]'); if (!t) return;
  t.disabled = true;
  try {
    if (t.dataset.tomar) { await api(`/api/mandaditos/${t.dataset.tomar}/tomar`, { method: 'POST' }); toast('Mandadito tomado. Ve al puesto.'); }
    else { await api(`/api/mandaditos/${activo.id}/${t.dataset.acc}`, { method: 'POST' }); toast(t.dataset.acc === 'entregado' ? '¡Entregado!' : 'Vas en camino'); }
    await cargar();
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
  if (antes.size && !activo && disponibles.some((p) => !antes.has(p.id))) { beep(); toast('Hay un mandadito nuevo'); }
  if (cambio) pintar(); else pintarDisponibles();
}

await cargar();
conectar({ tipo: 'repartidores' }, { 'mandaditos:cambio': () => cargar().catch(() => {}) });
setInterval(() => cargar().catch(() => {}), 30000);
