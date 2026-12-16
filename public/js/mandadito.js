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
let entrega = null;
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
for (const id of ['nombre', 'referencia', 'mandado', 'recDir', 'compraMax']) $('#' + id).addEventListener('input', (e) => marcarCampo(e.target, ''));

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

/** ¿A dónde te lo llevamos? Mapa con pin al centro (como en los puestos). */
const abrirEntrega = async () => entrega || (entrega = await elegirUbicacion($('#mapaEntrega'), {
  inicial: ubic, conGps: false,
  texto: ubic ? 'Si no es aquí, mueve el mapa hasta que el pin quede sobre tu casa.' : 'Toca "Usar mi ubicación actual" o mueve el mapa hasta tu casa.',
  alCambiar: (c) => { ubic = { lat: Number(c.lat.toFixed(6)), lng: Number(c.lng.toFixed(6)) }; marcarCampo($('#mapaEntrega'), ''); $('#ubicTxt').textContent = '📍 Listo: el repartidor llega directo a este punto.'; cotizar(); },
}));
$('#ubicarme').addEventListener('click', async () => {
  if (!navigator.geolocation) { $('#ubicTxt').textContent = 'Tu celular no permite compartir ubicación: mueve el mapa hasta tu casa.'; return; }
  const b = $('#ubicarme'); b.disabled = true; b.textContent = 'Buscando tu ubicación…';
  const s = await abrirEntrega();
  navigator.geolocation.getCurrentPosition((p) => {
    s?.irA({ lat: p.coords.latitude, lng: p.coords.longitude });
    b.disabled = false; b.innerHTML = `${ic('pin', 20)}Usar mi ubicación actual`;
  }, () => {
    b.disabled = false; b.innerHTML = `${ic('pin', 20)}Usar mi ubicación actual`;
    $('#ubicTxt').textContent = 'No pudimos leer tu ubicación (revisa el permiso). Mueve el mapa hasta tu casa.';
  }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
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
  if (envio == null || !ubic) { $('#total').textContent = !ubic ? 'Marca tu ubicación' : ''; return; }
  $('#total').textContent = fuera ? 'Muy lejos' : `Envío ${dinero(envio)}${compra ? ' + compra' : ''}`;
}

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#err').textContent = '';
  const tope = Number($('#compraMax').value);
  const errores = [
    [$('#mandado'), $('#mandado').value.trim().length < 5 ? 'Cuéntale al repartidor qué necesitas' : ''],
    [$('#recDir'), $('#recDir').value.trim().length < 3 ? 'Escribe dónde se recoge o se compra' : ''],
    [$('#compraMax'), compra && !(tope > 0) ? 'Escribe hasta cuánto puede gastar' : compra && tope > COMPRA_MAX ? `Lo máximo es ${dinero(COMPRA_MAX)}` : ''],
    [$('#mapaEntrega'), !ubic ? 'Marca en el mapa a dónde te lo llevamos' : ''],
    [$('#referencia'), $('#referencia').value.trim().length < 3 ? 'Dale una pista al repartidor: color de la casa, portón…' : ''],
    [$('#nombre'), $('#nombre').value.trim().length < 2 ? 'Escribe tu nombre' : ''],
    [$('#telefono'), $('#telefono').value.replace(/\D/g, '').length !== 10 ? 'Tu WhatsApp debe tener 10 dígitos' : ''],
  ];
  errores.forEach(([el, msg]) => marcarCampo(el, msg));
  const primero = errores.find(([, msg]) => msg);
  if (primero) { primero[0].scrollIntoView({ behavior: 'smooth', block: 'center' }); primero[0].focus({ preventScroll: true }); return; }
  if (fuera) { $('#err').textContent = `Es muy lejos: los mandaditos llegan hasta ${fuera.radio} km.`; return; }
  const cliente = {
    nombre: $('#nombre').value.trim(), telefono: $('#telefono').value.replace(/\D/g, ''),
    referencia: $('#referencia').value.trim(), ...(ubic || {}),
  };
  $('#enviar').disabled = true; $('#enviar').firstElementChild.textContent = 'Enviando…';
  try {
    const r = await api('/api/mandadito', { method: 'POST', body: {
      mandado: $('#mandado').value.trim(), recoger: { direccion: $('#recDir').value.trim(), ...(rec || {}) },
      compra_max: compra ? tope : 0, cliente,
    } });
    guardar('cliente', { nombre: cliente.nombre, telefono: cliente.telefono, referencia: cliente.referencia, lat: cliente.lat, lng: cliente.lng });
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
if (c) {
  $('#nombre').value = c.nombre || ''; $('#telefono').value = formatoTelefono(c.telefono || ''); $('#referencia').value = c.referencia || '';
  if (c.lat != null && c.lng != null) ubic = { lat: Number(c.lat), lng: Number(c.lng) };
}
abrirEntrega();
cotizar();
