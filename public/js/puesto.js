import { $, esc, api, dinero, toast, ic, iniciales, esqueleto, formatoTelefono, marcarCampo, invitarInstalar } from './comun.js';

const slug = decodeURIComponent(location.pathname.slice(1));
const KEY = `carrito:${slug}`;
let puesto, productos = [], envio = 45, envioKm = null;
let carrito = leer(KEY, {});              // { productoId: cantidad }
let modo = 'domicilio', pago = 'efectivo', ubic = null;
let lejos = null;   // { km, radio } si el cliente está fuera del área de entrega

function leer(k, def) { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } }
function guardar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } }

const paso = (p) => (p.unidad === 'pieza' ? 1 : 0.5);
const fmtCant = (c, u) => (u === 'pieza' ? String(c) : `${c} ${u}`);

$('#icAtras').innerHTML = ic('back');
$('#regresar').innerHTML = ic('back');
$('#ubicarme').innerHTML = `${ic('pin', 20)}Usar mi ubicación actual`;
$('#icOk').innerHTML = ic('check', 48);
$('#wa').innerHTML = `${ic('chat', 20)}Enviar por WhatsApp`;
$('#productos').innerHTML = esqueleto(4, 'producto');
// Teléfono con formato mientras se escribe, y los errores se quitan al corregir
$('#telefono').addEventListener('input', (e) => { e.target.value = formatoTelefono(e.target.value); marcarCampo(e.target, ''); });
for (const id of ['nombre', 'direccion']) $('#' + id).addEventListener('input', (e) => marcarCampo(e.target, ''));

function lineas() {
  return productos.filter((p) => carrito[p.id] > 0 && p.disponible).map((p) => ({ p, c: carrito[p.id], imp: p.precio * carrito[p.id] }));
}
const subtotal = () => lineas().reduce((s, l) => s + l.imp, 0);
const aDomicilio = () => modo === 'domicilio' && puesto.lleva_domicilio;
const envioActual = () => (aDomicilio() ? envio : 0);
const totalActual = () => subtotal() + envioActual();
const piezas = () => lineas().reduce((s, l) => s + (l.p.unidad === 'pieza' ? l.c : 1), 0);

function pintarTienda() {
  document.title = `${puesto.nombre} · Mandi Express`;
  $('#portada').style.backgroundColor = puesto.color;
  $('#info').innerHTML = `
    <div style="display:flex;gap:12px;align-items:center">
      <span class="avatar" style="background:${esc(puesto.color)};border-radius:16px;width:54px;height:54px;font-size:1.15rem">${esc(iniciales(puesto.nombre))}</span>
      <div style="flex:1"><h1>${esc(puesto.nombre)}</h1>
      <span class="chip ${puesto.abierto_hoy ? 'ok' : 'no'}" style="margin-top:6px">${puesto.abierto_hoy ? 'Abierto' : 'Cerrado hoy'}</span></div>
    </div>
    <div class="meta" style="margin-top:14px">
      ${puesto.horario ? `<span>${ic('clock', 16)}${esc(puesto.horario)}</span>` : ''}
      <span>${ic(puesto.lleva_domicilio ? 'bike' : 'store', 16)}${!puesto.lleva_domicilio ? 'Solo para recoger'
        : puesto.entrega_propia ? `Entrega propia del puesto${puesto.envio_fijo ? ' · ' + dinero(envio) : ''}` : 'Envío según distancia'}</span>
    </div>
    ${puesto.entrega_propia ? '<span class="chip propia" style="margin-top:10px">🛵 Este puesto tiene su propio mandadito</span>' : ''}`;
  $('#productos').innerHTML = productos.map((p) => {
    const c = carrito[p.id] || 0, puede = p.disponible && puesto.abierto_hoy;
    const ctrl = !puede ? '<span class="chip no">Agotado</span>'
      : c ? `<div class="stepper"><button type="button" data-menos="${p.id}" aria-label="Quitar uno de ${esc(p.nombre)}">${ic('minus', 18)}</button><output>${esc(fmtCant(c, p.unidad))}</output><button type="button" data-mas="${p.id}" aria-label="Agregar ${esc(p.nombre)}">${ic('plus', 18)}</button></div>`
        : `<button type="button" class="mas" data-mas="${p.id}" aria-label="Agregar ${esc(p.nombre)}">${ic('plus', 22)}</button>`;
    return `<div class="prod ${puede ? '' : 'agotado'}">${p.foto_id ? `<img class="prod-foto" src="/img/p/${p.foto_id}" alt="" loading="lazy">` : ''}<div class="txt"><b>${esc(p.nombre)}</b>
      <span class="m">${p.unidad !== 'pieza' ? 'Por ' + esc(p.unidad) : 'Por pieza'}</span>
      <span class="precio">${dinero(p.precio)}</span></div>${ctrl}</div>`;
  }).join('') || `<div class="vacio">${ic('bag', 40)}<p>Este puesto aún no tiene productos.</p></div>`;
  const ls = lineas();
  $('#barra').classList.toggle('oculto', !ls.length);
  $('#verPedido').innerHTML = `<span style="display:flex;align-items:center;gap:10px"><span class="cuenta">${piezas()}</span>Ver pedido</span><span class="total">${dinero(subtotal())}</span>`;
}

function pintarPedido() {
  $('#nomTienda').textContent = puesto.nombre;
  $('#lineas').innerHTML = lineas().map((l) => `<div class="linea"><span>${esc(fmtCant(l.c, l.p.unidad))}${l.p.unidad === 'pieza' ? ' ×' : ''} ${esc(l.p.nombre)}</span><b>${dinero(l.imp)}</b></div>`).join('')
    + `<div class="linea m"><span>Subtotal</span><span>${dinero(subtotal())}</span></div>`
    + (envioActual() ? `<div class="linea m"><span>Envío${puesto.envio_fijo || envioKm != null || ubic ? '' : ' (comparte tu ubicación para el precio exacto)'}</span><span>${dinero(envioActual())}</span></div>` : '')
    + `<div class="linea total"><span>Total</span><span>${dinero(totalActual())}</span></div>`
    + (pago === 'transferencia' ? `<p class="m" style="margin-top:6px">Transfieres ${dinero(subtotal())} al puesto${aDomicilio() ? ` y pagas ${dinero(envioActual())} de envío en efectivo al recibir` : ''}.</p>` : '');
  const opt = (grupo, k, l, sub, sel) => `<button type="button" data-${grupo}="${k}" aria-pressed="${sel}">${l}<small>${sub}</small></button>`;
  $('#modos').innerHTML = puesto.lleva_domicilio
    ? (lejos
      ? `<button type="button" disabled aria-disabled="true">A domicilio<small>Solo hasta ${lejos.radio} km</small></button>`
      : opt('modo', 'domicilio', puesto.entrega_propia ? 'Entrega del puesto' : 'A domicilio', '+' + dinero(envio), modo === 'domicilio'))
      + opt('modo', 'recoger', 'Paso a recoger', 'Gratis', modo === 'recoger')
    : opt('modo', 'recoger', 'Paso a recoger', 'Este puesto no lleva', true);
  $('#modos').style.gridTemplateColumns = puesto.lleva_domicilio ? '' : '1fr';
  if (!puesto.acepta_transferencia) pago = 'efectivo';
  $('#pagos').innerHTML = opt('pago', 'efectivo', 'Efectivo', 'Al recibir', pago === 'efectivo')
    + (puesto.acepta_transferencia ? opt('pago', 'transferencia', 'Transferencia', 'Al puesto', pago === 'transferencia')
      : `<button type="button" disabled aria-disabled="true">Transferencia<small>Este puesto aún no la recibe</small></button>`);
  $('#dirBox').classList.toggle('oculto', modo !== 'domicilio');
  $('#lejosTxt')?.remove();
  if (lejos) $('#modos').insertAdjacentHTML('afterend', `<p class="m" id="lejosTxt" style="margin-top:8px;background:var(--warn-soft);padding:8px 10px;border-radius:10px">Estás a unos ${lejos.km.toLocaleString('es-MX')} km y este puesto entrega hasta ${lejos.radio} km. Puedes pasar a recogerlo.</p>`);
  $('#total').textContent = dinero(totalActual());
}

function ver(v) {
  for (const id of ['vTienda', 'vPedido', 'vListo']) $('#' + id).classList.toggle('oculto', id !== v);
  scrollTo(0, 0);
}

document.addEventListener('click', (e) => {
  const mas = e.target.closest('[data-mas]'), menos = e.target.closest('[data-menos]');
  if (mas || menos) {
    const id = Number((mas || menos).dataset.mas || (mas || menos).dataset.menos);
    const p = productos.find((x) => x.id === id);
    const n = Math.max(0, Math.round(((carrito[id] || 0) + (mas ? paso(p) : -paso(p))) * 10) / 10);
    if (n) carrito[id] = n; else delete carrito[id];
    guardar(KEY, carrito); pintarTienda();
    if (navigator.vibrate) navigator.vibrate(10);
    return;
  }
  const m = e.target.closest('[data-modo]'); if (m) { modo = m.dataset.modo; pintarPedido(); return; }
  const g = e.target.closest('[data-pago]'); if (g) { pago = g.dataset.pago; pintarPedido(); }
});

$('#verPedido').addEventListener('click', () => { pintarPedido(); ver('vPedido'); });
$('#regresar').addEventListener('click', () => { pintarTienda(); ver('vTienda'); });

$('#ubicarme').addEventListener('click', () => {
  if (!navigator.geolocation) { $('#ubicTxt').textContent = 'Tu celular no permite compartir ubicación.'; return; }
  $('#ubicTxt').textContent = 'Buscando tu ubicación…';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      ubic = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      $('#ubicTxt').textContent = 'Listo: el repartidor verá tu ubicación en el mapa.';
      $('#ubicarme').innerHTML = `${ic('check', 20)}Ubicación guardada`;
      cotizarEnvio();
    },
    () => { $('#ubicTxt').textContent = 'No se pudo obtener tu ubicación. Escribe bien la referencia.'; },
    { enableHighAccuracy: true, timeout: 10000 });
});

// El envío depende de la distancia: se cotiza en el servidor (el mismo cálculo que se cobra)
async function cotizarEnvio() {
  if (!ubic) return;
  try {
    const c = await api(`/api/puestos/${encodeURIComponent(slug)}/envio?lat=${ubic.lat}&lng=${ubic.lng}`);
    envio = c.envio; envioKm = c.km;
    lejos = c.fuera ? { km: c.km, radio: c.radio } : null;
    if (lejos) { modo = 'recoger'; pintarPedido(); toast(`Estás fuera del área de entrega (${c.radio} km). Puedes pasar a recogerlo.`); return; }
    $('#ubicTxt').textContent = c.exacto
      ? `Listo. Envío ${dinero(c.envio)}.`
      : 'Listo: el repartidor verá tu ubicación en el mapa.';
    pintarPedido();
  } catch { /* se queda la tarifa fija */ }
}

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#err').textContent = '';
  const cliente = {
    nombre: $('#nombre').value.trim(),
    telefono: $('#telefono').value.trim(),
    direccion: $('#direccion').value.trim() || undefined,
    referencia: $('#referencia').value.trim() || undefined,
    ...(ubic || {}),
  };
  const m = puesto.lleva_domicilio ? modo : 'recoger';
  // Validación junto a cada campo; lleva al primero con error
  const errores = [
    [$('#direccion'), m === 'domicilio' && !cliente.direccion ? 'Escribe la calle y número para el repartidor' : ''],
    [$('#nombre'), cliente.nombre.length < 2 ? 'Escribe tu nombre' : ''],
    [$('#telefono'), cliente.telefono.replace(/\D/g, '').length !== 10 ? 'Tu WhatsApp debe tener 10 dígitos' : ''],
  ];
  errores.forEach(([el, msg]) => marcarCampo(el, msg));
  const primero = errores.find(([, msg]) => msg);
  if (primero) { primero[0].scrollIntoView({ behavior: 'smooth', block: 'center' }); primero[0].focus({ preventScroll: true }); return; }
  cliente.telefono = cliente.telefono.replace(/\D/g, '');
  const resumen = lineas();
  $('#enviar').disabled = true;
  $('#enviar').firstElementChild.textContent = 'Enviando pedido…';
  try {
    const r = await api('/api/pedidos', { method: 'POST', body: {
      puesto: slug, modo: m, metodo_pago: pago, notas: $('#notas').value.trim() || undefined,
      items: lineas().map((l) => ({ producto_id: l.p.id, cantidad: l.c })), cliente,
    } });
    guardar('cliente', { nombre: cliente.nombre, telefono: cliente.telefono, direccion: cliente.direccion, referencia: cliente.referencia });
    if (r.acceso) guardar('acceso', r.acceso);       // link personal: la próxima vez entra sin escribir sus datos
    const mios = leer('misPedidos', []).filter((x) => x.token !== r.token).slice(0, 19);
    guardar('misPedidos', [{ id: r.id, token: r.token, puesto: puesto.nombre, color: puesto.color, total: r.total, fecha: Date.now() }, ...mios]);
    carrito = {}; guardar(KEY, carrito);
    $('#folio').textContent = r.id;
    $('#paso3t').textContent = m === 'domicilio' ? 'Recíbelo en tu puerta' : 'Pasa a recogerlo';
    $('#paso3m').textContent = m === 'domicilio' ? 'Verás al repartidor en el mapa.' : `Te avisamos cuando ${puesto.nombre} lo tenga listo.`;
    $('#resumenListo').innerHTML = `<h2 style="margin-bottom:8px">${esc(puesto.nombre)}</h2>${resumen.map((l) => `<div class="linea"><span>${esc(fmtCant(l.c, l.p.unidad))}${l.p.unidad === 'pieza' ? ' ×' : ''} ${esc(l.p.nombre)}</span><span>${dinero(l.imp)}</span></div>`).join('')}
      ${r.envio ? `<div class="linea m"><span>Envío</span><span>${dinero(r.envio)}</span></div>` : ''}
      <div class="linea total"><span>Total</span><span>${dinero(r.total)}</span></div><p class="m">${m === 'domicilio' ? 'A domicilio' : 'Recoges en el puesto'} · ${pago === 'transferencia' ? 'transferencia' : 'efectivo'}</p>
      ${r.codigo ? cajaCodigo(r.codigo) : ''}`;
    $('#pagoListo').innerHTML = r.transferencia ? cajaTransferencia(r) : '';
    $('#pagoListo').classList.toggle('oculto', !r.transferencia);
    invitarInstalar($('#instalar'));
    $('#wa').href = r.whatsapp;
    $('#seg').href = `/p/${r.token}`;
    ver('vListo');
  } catch (err) {
    $('#err').textContent = err.message;
    if (err.status === 409) { await cargar(); }
  } finally {
    $('#enviar').disabled = false;
    $('#enviar').firstElementChild.textContent = 'Hacer pedido';
  }
});

/** Datos para transferir al puesto, con botón para copiar la cuenta. */
function cajaTransferencia(r) {
  const t = r.transferencia;
  return `<h2>Transfiere ${dinero(r.subtotal)} al puesto</h2>
    <div class="linea"><span>Titular</span><b>${esc(t.titular)}</b></div>
    ${t.banco ? `<div class="linea"><span>Banco</span><b>${esc(t.banco)}</b></div>` : ''}
    <div class="linea"><span>Cuenta</span><b>${esc(t.cuenta)}</b></div>
    <button type="button" class="out blk" data-copiar="${esc(t.cuenta.replace(/\s/g, ''))}" style="margin-top:10px">${ic('copy', 18)}Copiar cuenta</button>
    <p class="m" style="margin-top:10px">${r.envio ? `El envío (${dinero(r.envio)}) lo pagas en efectivo al repartidor. ` : ''}El puesto prepara tu pedido en cuanto confirme tu pago.</p>`;
}
/** Código que el cliente le dice al repartidor al recibir. Sin él no se puede marcar entregado. */
function cajaCodigo(codigo) {
  return `<div class="codigo-entrega"><span>Tu código de entrega</span><b>${esc(codigo)}</b>
    <small>Dáselo al repartidor solo cuando tengas tu pedido en la mano.</small></div>`;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copiar]'); if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.copiar); toast('Cuenta copiada'); } catch { toast(b.dataset.copiar); }
});

async function cargar() {
  try {
    const d = await api(`/api/puestos/${encodeURIComponent(slug)}`);
    puesto = d.puesto; productos = d.productos; envio = d.envio;
    if (!puesto.lleva_domicilio) modo = 'recoger';
    for (const id of Object.keys(carrito)) if (!productos.some((p) => p.id === Number(id) && p.disponible)) delete carrito[id];
    pintarTienda();
  } catch (e) {
    $('#info').innerHTML = `<h1>No encontramos este puesto</h1><p class="m" style="margin-top:6px">Puede que el link haya cambiado.</p><a class="btn pri blk" href="/" style="margin-top:14px">Ver lo que hay hoy</a>`;
    $('#productos').classList.add('oculto');
    if (e.status !== 404) toast(e.message);
  }
}

const c = leer('cliente', null);
if (c) { $('#nombre').value = c.nombre || ''; $('#telefono').value = formatoTelefono(c.telefono || ''); $('#direccion').value = c.direccion || ''; $('#referencia').value = c.referencia || ''; }
cargar();
