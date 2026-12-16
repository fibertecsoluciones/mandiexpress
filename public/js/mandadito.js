import { $, esc, api, dinero, toast, ic, formatoTelefono, marcarCampo } from './comun.js';
import { elegirUbicacion } from './mapa.js';

/**
 * Mandadito libre: "tráeme / llévame / cómprame". Sin puesto: sale directo a los repartidores.
 * Precio: el mismo por km (de donde se recoge a la casa) + la cuota de Mandi, ya incluida.
 */
const COMPRA_MAX = 500;
let compra = false, envio = null, fuera = null, ubic = null, rec = null, selector = null;

function leer(k, def) { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } }
function guardar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } }

$('#icAtras').innerHTML = ic('back');
$('#ubicarme').innerHTML = `${ic('pin', 20)}Usar mi ubicación actual`;
$('#verMapaRec').innerHTML = `${ic('pin', 20)}Marcar en el mapa (para el precio exacto)`;
$('#compraTxt').textContent = `Le pagas al repartidor lo que diga el ticket, más el envío. Máximo ${dinero(COMPRA_MAX)}.`;

const IDEAS = [
  ['💊 Farmacia', 'Tráeme de la farmacia: '],
  ['🛒 Tienda', 'Cómprame en la tienda: '],
  ['📦 Llevar algo', 'Lleva este paquete a: '],
  ['🔑 Recoger algo', 'Recoge en esta dirección: '],
];
$('#ideas').innerHTML = IDEAS.map(([t], i) => `<button type="button" class="out" data-idea="${i}">${esc(t)}</button>`).join('');
$('#ideas').addEventListener('click', (e) => {
  const b = e.target.closest('[data-idea]'); if (!b) return;
  const t = $('#mandado'); t.value = IDEAS[Number(b.dataset.idea)][1]; t.focus(); t.setSelectionRange(t.value.length, t.value.length);
  marcarCampo(t, '');
});

$('#telefono').addEventListener('input', (e) => { e.target.value = formatoTelefono(e.target.value); marcarCampo(e.target, ''); });
for (const id of ['nombre', 'direccion', 'mandado', 'recDir', 'compraMax']) $('#' + id).addEventListener('input', (e) => marcarCampo(e.target, ''));

$('#compra').addEventListener('click', (e) => {
  const b = e.target.closest('[data-compra]'); if (!b) return;
  compra = b.dataset.compra === 'si';
  for (const x of document.querySelectorAll('[data-compra]')) x.setAttribute('aria-pressed', x === b);
  $('#compraBox').classList.toggle('oculto', !compra);
  pintarTotal();
});

/** Mapa con pin al centro para marcar dónde se recoge (opcional). */
$('#verMapaRec').addEventListener('click', async () => {
  $('#recMapa').classList.remove('oculto');
  $('#verMapaRec').classList.add('oculto');
  selector = await elegirUbicacion($('#recMapa'), { alCambiar: (c) => { rec = c; cotizar(); } });
  const txt = $('#recMapa .picker-txt'); if (txt) txt.textContent = 'Mueve el mapa hasta que el pin quede donde se recoge o se compra.';
});

$('#ubicarme').addEventListener('click', () => {
  if (!navigator.geolocation) { $('#ubicTxt').textContent = 'Tu celular no permite compartir ubicación. Escribe bien tu dirección.'; return; }
  $('#ubicTxt').textContent = 'Buscando tu ubicación…';
  navigator.geolocation.getCurrentPosition((p) => {
    ubic = { lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)) };
    $('#ubicTxt').textContent = '📍 Ubicación lista: el repartidor llegará directo.';
    cotizar();
  }, () => { $('#ubicTxt').textContent = 'No pudimos leer tu ubicación. Escribe bien tu dirección y referencia.'; },
  { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
});

async function cotizar() {
  try {
    const c = await api('/api/mandadito/cotizar', { method: 'POST', body: { recoger: rec || undefined, cliente: ubic || undefined } });
    envio = c.envio; fuera = c.fuera ? c : null;
    if (fuera) toast(`Son unos ${c.km.toLocaleString('es-MX')} km y los mandaditos llegan hasta ${c.radio} km.`);
  } catch { /* se queda el precio anterior */ }
  pintarTotal();
}

function pintarTotal() {
  if (envio == null) { $('#total').textContent = ''; return; }
  $('#total').textContent = fuera ? 'Muy lejos' : `Envío ${dinero(envio)}${compra ? ' + compra' : ''}`;
}

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#err').textContent = '';
  const tope = Number($('#compraMax').value);
  const errores = [
    [$('#mandado'), $('#mandado').value.trim().length < 5 ? 'Cuéntale al repartidor qué necesitas' : ''],
    [$('#recDir'), $('#recDir').value.trim().length < 3 ? 'Escribe dónde se recoge o se compra' : ''],
    [$('#compraMax'), compra && !(tope > 0) ? 'Escribe hasta cuánto puede gastar' : compra && tope > COMPRA_MAX ? `Lo máximo es ${dinero(COMPRA_MAX)}` : ''],
    [$('#direccion'), $('#direccion').value.trim().length < 3 ? 'Escribe a dónde te lo llevamos' : ''],
    [$('#nombre'), $('#nombre').value.trim().length < 2 ? 'Escribe tu nombre' : ''],
    [$('#telefono'), $('#telefono').value.replace(/\D/g, '').length !== 10 ? 'Tu WhatsApp debe tener 10 dígitos' : ''],
  ];
  errores.forEach(([el, msg]) => marcarCampo(el, msg));
  const primero = errores.find(([, msg]) => msg);
  if (primero) { primero[0].scrollIntoView({ behavior: 'smooth', block: 'center' }); primero[0].focus({ preventScroll: true }); return; }
  if (fuera) { $('#err').textContent = `Es muy lejos: los mandaditos llegan hasta ${fuera.radio} km.`; return; }
  const cliente = {
    nombre: $('#nombre').value.trim(), telefono: $('#telefono').value.replace(/\D/g, ''),
    direccion: $('#direccion').value.trim(), referencia: $('#referencia').value.trim() || undefined, ...(ubic || {}),
  };
  $('#enviar').disabled = true; $('#enviar').firstElementChild.textContent = 'Enviando…';
  try {
    const r = await api('/api/mandadito', { method: 'POST', body: {
      mandado: $('#mandado').value.trim(), recoger: { direccion: $('#recDir').value.trim(), ...(rec || {}) },
      compra_max: compra ? tope : 0, cliente,
    } });
    guardar('cliente', { nombre: cliente.nombre, telefono: cliente.telefono, direccion: cliente.direccion, referencia: cliente.referencia });
    if (r.acceso) guardar('acceso', r.acceso);
    const mios = leer('misPedidos', []).filter((x) => x.token !== r.token).slice(0, 19);
    guardar('misPedidos', [{ id: r.id, token: r.token, puesto: 'Mandadito', color: '#e4126b', total: r.total, fecha: Date.now() }, ...mios]);
    location.href = `/p/${encodeURIComponent(r.token)}`;
  } catch (err) {
    $('#err').textContent = err.message;
    $('#enviar').disabled = false; $('#enviar').firstElementChild.textContent = 'Pedir mandadito';
  }
});

const c = leer('cliente', null);
if (c) { $('#nombre').value = c.nombre || ''; $('#telefono').value = formatoTelefono(c.telefono || ''); $('#direccion').value = c.direccion || ''; $('#referencia').value = c.referencia || ''; }
cotizar();
