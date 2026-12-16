import { $, esc, api, dinero, toast, ic, iniciales, conectar, formatoTelefono, marcarCampo, hoja, estrellas } from './comun.js';
import { crearMapa } from './mapa.js';

/**
 * "¿Dónde anda el elotero?": los vendedores en ruta se mueven en vivo en el mapa.
 * El cliente toca uno y le pide que pase por su calle. No hay repartidor: el vendedor llega.
 */
let ambulantes = [], m = null, yo = null, encuadrado = false;
$('#icAtras').innerHTML = ic('back');

function leer(k, def) { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } }
function guardar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* */ } }
const hace = (t) => { const s = Math.round((Date.now() - new Date(t)) / 1000); return s < 60 ? 'ahora' : `hace ${Math.round(s / 60)} min`; };

function pintarMapa() {
  if (!m) return;
  const vistos = new Set();
  for (const a of ambulantes) {
    vistos.add(`a${a.id}`);
    m.punto(`a${a.id}`, a, a.color, `<span data-amb="${a.id}" style="display:grid;place-items:center;width:100%;height:100%;cursor:pointer">${esc(iniciales(a.nombre))}</span>`, 40, 1200);
  }
  for (const k of Object.keys(pintarMapa.claves || {})) if (!vistos.has(k)) m.quitar(k);
  pintarMapa.claves = Object.fromEntries([...vistos].map((k) => [k, 1]));
  if (yo) m.punto('yo', yo, '#14111a', 'Tú', 30);
  if (!encuadrado && (ambulantes.length || yo)) { m.encuadrar([...ambulantes, ...(yo ? [yo] : [])], { top: 40, bottom: 40 }); encuadrado = true; }
}

function pintarLista() {
  $('#nAmb').textContent = ambulantes.length ? `${ambulantes.length}` : '';
  $('#lista').innerHTML = ambulantes.map((a) => `<button class="amb-item" data-amb="${a.id}">
    <span class="avatar" style="background:${esc(a.color)};flex:none">${esc(iniciales(a.nombre))}</span>
    <span style="flex:1"><b>${esc(a.nombre)}</b>${estrellas(a.calif) ? ` <span class="estrella-txt">${estrellas(a.calif)}</span>` : ''}<br>
      <span class="m">${esc(a.productos.slice(0, 3).map((x) => x.nombre).join(' · ') || 'Anda vendiendo')}</span><br>
      <span class="m">📍 visto ${hace(a.actualizado)}</span></span>
    <span class="chip brand">Llamar</span></button>`).join('')
    || `<div class="vacio">${ic('pin', 40)}<p><b>Nadie anda en ruta ahorita</b></p><p class="m" style="margin-top:4px">Vuelve más tarde: cuando el elotero o el del pan salgan, aparecen aquí.</p></div>`;
}

async function cargar() {
  try { ({ ambulantes } = await api('/api/ambulantes')); } catch (e) { toast(e.message); }
  pintarLista(); pintarMapa();
}

/** "Que pase por mi calle": se manda tu dirección al vendedor. */
function llamar(a) {
  const c = leer('cliente', {});
  const h = hoja(`<h2>${esc(a.nombre)}</h2>
    <p class="m">${a.productos.map((x) => `${esc(x.nombre)} ${dinero(x.precio)}`).join(' · ') || 'Anda vendiendo'}</p>
    <h3 style="margin-top:14px;font-size:1rem">¿Que pase por tu calle?</h3>
    <label for="lNombre">Tu nombre</label><input id="lNombre" maxlength="60" value="${esc(c.nombre || '')}">
    <label for="lTel">WhatsApp</label><input id="lTel" type="tel" inputmode="tel" maxlength="16" placeholder="10 dígitos" value="${esc(formatoTelefono(c.telefono || ''))}">
    <label for="lDir">Calle y número</label><input id="lDir" maxlength="160" value="${esc(c.direccion || '')}">
    <label for="lNota">¿Qué quieres? (opcional)</label><input id="lNota" maxlength="200" placeholder="3 elotes con todo">
    <button type="button" class="out blk" id="lUbic" style="margin-top:12px">${ic('pin', 18)}Usar mi ubicación (para que te encuentre)</button>
    <p class="m" id="lUbicTxt" style="margin-top:6px">${yo ? '📍 Ubicación lista.' : ''}</p>
    <p class="err" id="lErr"></p>
    <button type="button" class="pri blk" id="lEnviar" style="margin-top:12px">Que pase por mi calle</button>
    <p class="m" style="margin-top:8px;text-align:center">Le pagas directo a él cuando llegue.</p>`);
  h.el.querySelector('#lTel').addEventListener('input', (e) => { e.target.value = formatoTelefono(e.target.value); });
  h.el.addEventListener('click', async (e) => {
    if (e.target.closest('#lUbic')) { ubicarme().then(() => { h.el.querySelector('#lUbicTxt').textContent = yo ? '📍 Ubicación lista.' : 'No pudimos leer tu ubicación.'; }); return; }
    if (!e.target.closest('#lEnviar')) return;
    const cl = { nombre: h.el.querySelector('#lNombre').value.trim(), telefono: h.el.querySelector('#lTel').value.replace(/\D/g, ''),
      direccion: h.el.querySelector('#lDir').value.trim(), ...(yo || {}) };
    const errs = [[h.el.querySelector('#lNombre'), cl.nombre.length < 2 ? 'Escribe tu nombre' : ''],
      [h.el.querySelector('#lTel'), cl.telefono.length !== 10 ? 'Tu WhatsApp debe tener 10 dígitos' : ''],
      [h.el.querySelector('#lDir'), cl.direccion.length < 3 ? 'Escribe tu calle y número' : '']];
    errs.forEach(([el, msg]) => marcarCampo(el, msg));
    if (errs.some(([, msg]) => msg)) return;
    try {
      const r = await api(`/api/ambulantes/${encodeURIComponent(a.slug)}/llamar`, { method: 'POST', body: { cliente: cl, nota: h.el.querySelector('#lNota').value.trim() || undefined } });
      guardar('cliente', { ...c, nombre: cl.nombre, telefono: cl.telefono, direccion: cl.direccion });
      location.href = `/l/${encodeURIComponent(r.token)}`;
    } catch (err) { h.el.querySelector('#lErr').textContent = err.message; }
  });
}

function ubicarme() {
  return new Promise((ok) => {
    if (!navigator.geolocation) { ok(); return; }
    navigator.geolocation.getCurrentPosition((p) => { yo = { lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)) }; pintarMapa(); ok(); },
      () => ok(), { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  });
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-amb]'); if (!b) return;
  const a = ambulantes.find((x) => x.id === Number(b.dataset.amb)); if (a) llamar(a);
});

m = await crearMapa($('#mapa'));
if (m) { m.centrar((await api('/api/config')).centro, 14); }
await cargar();
ubicarme();
conectar({ tipo: 'hoy' }, {
  'ambulante:pos': (x) => {
    const a = ambulantes.find((y) => y.id === x.id);
    if (a) { a.lat = x.lat; a.lng = x.lng; a.actualizado = new Date().toISOString(); pintarMapa(); } else cargar();
  },
  'ambulante:fin': () => cargar(),
});
setInterval(cargar, 60000);
