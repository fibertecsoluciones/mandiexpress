// Link de entrega (sin cuenta): quien lleva el pedido del puesto ve a dónde va,
// comparte su ubicación con el cliente mientras la página está abierta y entrega con el código.
import { $, esc, api, dinero, toast, ic, distancia, fmtDistancia, abrirChat, cant } from './comun.js';
import { crearMapa } from './mapa.js';

const token = location.pathname.split('/').pop();
let ped = null, mapa = null, vigia = null, ultimoEnvio = 0, candado = null;

function terminado(msg) {
  if (vigia != null) navigator.geolocation.clearWatch(vigia);
  candado?.release?.().catch(() => {});
  $('#mapa').classList.add('oculto'); $('#gps').classList.add('oculto'); $('#entregar').classList.add('oculto');
  $('#titulo').textContent = 'Entrega';
  $('#datos').innerHTML = `<div style="text-align:center;padding:12px 0">${ic('check', 48)}<h2 style="margin-top:8px">${esc(msg)}</h2><p class="m">Ya puedes cerrar esta página.</p></div>`;
}

async function cargar() {
  try { ({ pedido: ped } = await api(`/api/entrega/${encodeURIComponent(token)}`)); }
  catch (e) { terminado(e.message); return; }
  $('#titulo').textContent = `Entrega de ${ped.puesto}`;
  $('#datos').innerHTML = `<span class="m">Pedido #${ped.id}</span>
    <h2 style="margin:2px 0 4px">${esc(ped.cliente)}</h2>
    <p>${esc(ped.direccion || '')}${ped.referencia ? `<br><span class="m">${esc(ped.referencia)}</span>` : ''}</p>
    ${ped.notas ? `<p class="m" style="margin-top:4px">Nota: ${esc(ped.notas)}</p>` : ''}
    <p class="m" style="margin-top:6px">${ped.items.map((i) => `${cant(i.cantidad, i.unidad || 'pieza')} ${esc(i.nombre)}`).join(' · ')}</p>
    <div class="linea total" style="margin-top:8px"><span>${ped.cobrar ? 'Cobrar al entregar' : 'Ya está pagado'}</span><span>${ped.cobrar ? dinero(ped.cobrar) : '—'}</span></div>
    <button type="button" class="btn out blk" style="margin-top:10px" id="btnChatEnt">${ic('chat', 18)}Escribirle a ${esc(ped.cliente.split(' ')[0])}</button>
    <p class="m" style="margin-top:6px;text-align:center">Al colgar, regresa a esta página para que el cliente te siga viendo.</p>`;
  $('#entregar').classList.remove('oculto');
  pintarMapa(null);
  compartir();
}

async function pintarMapa(yo) {
  mapa ||= await crearMapa($('#mapa'));
  if (!mapa) { $('#mapa').classList.add('oculto'); return; }
  const pts = [mapa.punto('casa', { lat: ped.lat, lng: ped.lng }, '#14111a', ic('home', 18), 36), yo && mapa.punto('yo', yo, '#1f6f8a', ic('moto', 18), 40, 800)].filter(Boolean);
  // Encuadra al inicio (él y la casa); después el mapa lo va siguiendo sin brincar
  if (!pintarMapa.listo || pts.length > 1 && !pintarMapa.ambos) { mapa.encuadrar(pts, { top: 50, left: 50, right: 50, bottom: 50 }); pintarMapa.listo = true; pintarMapa.ambos = pts.length > 1; }
  else if (yo) mapa.seguir(yo);
}

/** Ubicación en vivo: se manda a lo más cada 5 s mientras la página esté abierta. */
function compartir() {
  const caja = $('#gps'); caja.classList.remove('oculto');
  if (!('geolocation' in navigator)) { caja.innerHTML = '<p class="m">Tu celular no comparte ubicación. Entrega normal con el código.</p>'; return; }
  caja.innerHTML = '<p class="m">Pidiendo tu ubicación…</p>';
  // Que la pantalla no se apague mientras entrega (si el celular lo permite)
  navigator.wakeLock?.request('screen').then((c) => { candado = c; }).catch(() => {});
  vigia = navigator.geolocation.watchPosition(async (pos) => {
    const yo = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    const falta = ped.lat != null ? distancia(yo, { lat: Number(ped.lat), lng: Number(ped.lng) }) : null;
    caja.innerHTML = `${falta != null ? `<p style="font-size:1.3rem;font-weight:800;margin-bottom:4px">${falta < 60 ? 'Ya llegaste' : `Te faltan ${fmtDistancia(falta)}`}</p>` : ''}
      <p style="display:flex;gap:8px;align-items:center;color:#08744a;font-weight:700">${ic('check', 18)}Compartiendo tu ubicación con el cliente</p>
      <p class="m">Deja esta página abierta mientras entregas.</p>`;
    pintarMapa(yo);
    if (Date.now() - ultimoEnvio < 5000) return;
    ultimoEnvio = Date.now();
    try { await api(`/api/entrega/${encodeURIComponent(token)}/ubicacion`, { method: 'POST', body: yo }); }
    catch (e) { if (/entreg|camino|existe/.test(e.message)) terminado(e.message); }
  }, () => {
    caja.innerHTML = '<p class="m">No diste permiso de ubicación. El cliente no verá la moto en el mapa, pero puedes entregar normal con su código.</p>';
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !candado && ped) navigator.wakeLock?.request('screen').then((c) => { candado = c; }).catch(() => {});
});

$('#codigo').addEventListener('input', () => { $('#err').textContent = ''; });
$('#btnEntregar').addEventListener('click', async () => {
  const codigo = $('#codigo').value.replace(/\D/g, '');
  if (codigo.length !== 4) { $('#err').textContent = 'Escribe los 4 números que te da el cliente'; $('#codigo').focus(); return; }
  const b = $('#btnEntregar'); b.disabled = true;
  try { await api(`/api/entrega/${encodeURIComponent(token)}/entregar`, { method: 'POST', body: { codigo } }); toast('¡Entregado!'); terminado('¡Pedido entregado!'); }
  catch (e) { $('#err').textContent = e.message; b.disabled = false; }
});

cargar();

/* Chat con el cliente (sin su teléfono) */
document.addEventListener('click', (e) => {
  if (!e.target.closest('#btnChatEnt')) return;
  const tok = location.pathname.split('/').pop();
  abrirChat({ titulo: 'Chat con el cliente', url: `/api/entrega/${encodeURIComponent(tok)}/chat`, yo: 'puesto', rapidos: ['Ya voy en camino', 'Ya llegué, ¿sales?', 'No encuentro la casa'] });
});
