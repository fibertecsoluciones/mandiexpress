import { $, esc, api, dinero, cant, toast, conectar, requiereRol, salir, beep, ESTADOS, ic, confirmar, haceCuanto } from './comun.js';
import { elegirUbicacion } from './mapa.js';

let puesto, productos = [], pedidos = [], propios = [], editando = null, domicilio = true;

const usuario = await requiereRol('vendedor');
$('#salir').innerHTML = ic('logout', 20);
$('#salir').addEventListener('click', async () => {
  const activos = pedidos.filter((p) => ['enviado', 'aceptado', 'listo'].includes(p.estado)).length;
  if (activos && !(await confirmar({ titulo: '¿Salir de tu puesto?', texto: `Tienes ${activos} pedido${activos > 1 ? 's' : ''} sin terminar. Si sales, no te van a sonar los pedidos nuevos.`, si: 'Salir de todos modos' }))) return;
  salir();
});
$('#icPed').innerHTML = ic('receipt', 24);
$('#icMenu').innerHTML = ic('menu', 24);
$('#icAj').innerHTML = ic('store', 24);

/* ---------- pestañas (barra inferior) ---------- */
document.querySelector('.nav').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  for (const t of document.querySelectorAll('[data-tab]')) t.setAttribute('aria-selected', t === b);
  $('#tPedidos').classList.toggle('oculto', b.dataset.tab !== 'pedidos');
  $('#tProductos').classList.toggle('oculto', b.dataset.tab !== 'productos');
  $('#tAjustes').classList.toggle('oculto', b.dataset.tab !== 'ajustes');
  scrollTo(0, 0);
});

/* ---------- puesto ---------- */
const miLink = () => `${location.origin}/${puesto.slug}`;
function pintarPuesto() {
  $('#nombre').textContent = puesto.nombre;
  $('#link').textContent = `${location.host}/${puesto.slug}`;
  $('#abierto').setAttribute('aria-pressed', puesto.abierto_hoy);
  $('#estadoTxt').textContent = puesto.abierto_hoy ? 'Recibiendo pedidos' : 'Cerrado por hoy';
  $('#horario').value = puesto.horario || '';
  domicilio = puesto.lleva_domicilio;
  $('#domicilio').setAttribute('aria-pressed', domicilio);
  $('#copiarLink').innerHTML = `${ic('copy', 20)}${esc(location.host)}/${esc(puesto.slug)}`;
  pintarPropio();
  pintarUbicacion();
  $('#pBanco').value = puesto.pago_banco || '';
  $('#pCuenta').value = puesto.pago_cuenta || '';
  $('#pTitular').value = puesto.pago_titular || '';
  $('#transTxt').textContent = puesto.pago_cuenta && puesto.pago_titular
    ? 'Tus clientes ya pueden pagarte por transferencia.'
    : 'Llena estos datos para que tus clientes puedan pagarte por transferencia.';
}

$('#abierto').addEventListener('click', async () => {
  try {
    ({ puesto } = await api('/api/mi-puesto', { method: 'PATCH', body: { abierto_hoy: !puesto.abierto_hoy } }));
    pintarPuesto();
    toast(puesto.abierto_hoy ? 'Ya apareces como abierto' : 'Ya no recibes pedidos hoy');
  } catch (e) { toast(e.message); }
});
$('#domicilio').addEventListener('click', () => { domicilio = !domicilio; $('#domicilio').setAttribute('aria-pressed', domicilio); });
$('#ajustes').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    ({ puesto } = await api('/api/mi-puesto', { method: 'PATCH', body: { horario: $('#horario').value.trim(), lleva_domicilio: domicilio } }));
    pintarPuesto(); toast('Cambios guardados');
  } catch (err) { toast(err.message); }
});
/* ---------- ubicación del puesto: dirección escrita + pin en el mapa ---------- */
let selectorUbic = null;
function pintarUbicacion() {
  const tiene = puesto.lat != null && puesto.lng != null;
  $('#ubicacion').innerHTML = `<h2>Ubicación de tu puesto</h2>
    <p class="m">${tiene ? '✅ Tu puesto está marcado en el mapa. Así el repartidor llega directo y el envío se calcula por distancia.'
      : '⚠️ Aún no marcas tu puesto en el mapa. Sin ubicación, el repartidor no ve la ruta y el envío se cobra con tarifa fija.'}</p>
    <label for="uDir">Dirección</label><input id="uDir" maxlength="160" value="${esc(puesto.direccion || '')}" placeholder="Calle, número y colonia">
    <div id="uMapa"></div>
    <p class="err" id="uErr"></p>
    <button class="${tiene ? 'out' : 'pri'} blk" type="button" id="uAbrir" style="margin-top:10px">${tiene ? 'Cambiar en el mapa' : 'Marcar en el mapa'}</button>
    <button class="pri blk oculto" type="button" id="uGuardar" style="margin-top:10px">Guardar ubicación</button>`;
  selectorUbic = null;
}
$('#ubicacion').addEventListener('click', async (e) => {
  if (e.target.closest('#uAbrir')) {
    e.target.closest('#uAbrir').classList.add('oculto');
    $('#uGuardar').classList.remove('oculto');
    selectorUbic = await elegirUbicacion($('#uMapa'), { inicial: puesto.lat != null ? { lat: puesto.lat, lng: puesto.lng } : null });
    return;
  }
  if (!e.target.closest('#uGuardar')) return;
  $('#uErr').textContent = '';
  const body = { direccion: $('#uDir').value.trim() };
  if (body.direccion.length < 5) { $('#uErr').textContent = 'Escribe la dirección de tu puesto'; return; }
  if (selectorUbic) {
    if (!selectorUbic.movido()) { $('#uErr').textContent = 'Mueve el mapa o usa tu ubicación para marcar tu puesto'; return; }
    Object.assign(body, selectorUbic.valor());
  }
  try {
    ({ puesto } = await api('/api/mi-puesto', { method: 'PATCH', body }));
    pintarUbicacion(); toast('Ubicación guardada');
  } catch (err) { $('#uErr').textContent = err.message; }
});

function pintarPropio() {
  const link = `${location.origin}/registro?codigo=${encodeURIComponent(puesto.codigo || '')}`;
  const invitar = `<div style="background:var(--bg);border-radius:12px;padding:12px;margin-top:10px">
      <span class="m">Código de tu puesto</span><b style="display:block;font-size:1.4rem;letter-spacing:.12em">${esc(puesto.codigo || '—')}</b>
      <p class="m" style="margin-top:4px">Tu mandadito se registra en Mandi con este código. Lo validamos y queda ligado a tu puesto.</p>
      <div class="fila" style="margin-top:8px"><button class="out sm" type="button" data-copiar-link="${esc(link)}">${ic('copy', 16)}Copiar link</button>
      <a class="btn out sm" href="https://wa.me/?text=${encodeURIComponent(`Regístrate como mandadito de ${puesto.nombre} en Mandi Express: ${link}`)}" target="_blank" rel="noopener">${ic('chat', 16)}Mandar por WhatsApp</a></div></div>`;
  if (!propios.length) {
    $('#propio').innerHTML = `<h2>Tu propio mandadito</h2><p class="m">¿Ya tienes quien te haga las entregas? Que se registre con tu código: tus pedidos le llegarán primero a él y tu cliente lo verá en el mapa.</p>${invitar}`;
    $('#saldoPuesto').classList.add('oculto');
    return;
  }
  const min = puesto.soltar_min;
  $('#propio').innerHTML = `<h2>Tu propio mandadito</h2>
    ${propios.map((r) => `<div class="item" style="padding:8px 0"><span class="txt"><b>${esc(r.nombre)}</b><br><span class="m">${esc(r.telefono)}${r.vehiculo ? ' · ' + esc(r.vehiculo) : ''}</span></span><button class="ghost sm" type="button" data-quitar-rep="${r.id}">Quitar</button></div>`).join('')}
    <p class="m" style="margin-top:6px">Recibe primero tus pedidos a domicilio. Tus clientes ven "Entrega propia del puesto".</p>
    <label for="eProp">Precio de tu envío</label>
    <input id="eProp" type="number" inputmode="decimal" min="0" step="1" placeholder="Vacío = el envío de Mandi según la distancia" value="${puesto.envio_propio ?? ''}">
    <label for="sMin">Si tu mandadito no lo toma…</label>
    <select id="sMin">
      <option value="" ${min == null ? 'selected' : ''}>Esperarlo; yo lo paso a Mandi</option>
      ${[3, 5, 10, 15].map((m) => `<option value="${m}" ${min === m ? 'selected' : ''}>Pasarlo a Mandi a los ${m} min</option>`).join('')}
    </select>
    <p class="err" id="pErr"></p>
    <button class="pri blk" id="guardarPropio" type="button" style="margin-top:12px">Guardar</button>
    <details style="margin-top:14px"><summary class="m" style="cursor:pointer">Agregar otro mandadito</summary>${invitar}</details>`;
  $('#saldoPuesto').classList.remove('oculto');
  cargarSaldoPuesto().catch(() => {});
}

/* ---------- saldo del puesto: paga la cuota Mandi de las entregas de su mandadito ---------- */
let saldoP = null, montoRecarga = 100;
const TIPO_MOV = { bono: 'Bono de bienvenida', recarga: 'Recarga', cuota: 'Cuota Mandi', ajuste: 'Ajuste' };
async function cargarSaldoPuesto() { saldoP = await api('/api/mi-puesto/saldo'); pintarSaldoPuesto(); }
function pintarSaldoPuesto() {
  const d = saldoP; if (!d) return;
  const bajo = d.saldo - d.cuota < d.minimo;
  $('#saldoPuesto').innerHTML = `<h2>Saldo Mandi del puesto</h2>
    <b style="display:block;font-size:1.6rem;color:${bajo ? '#b42318' : 'inherit'}">${dinero(d.saldo)}</b>
    <p class="m">${bajo ? 'Sin saldo, tus pedidos se van con los repartidores de Mandi. Recarga para que los lleve tu mandadito.'
      : `Cada entrega de tu mandadito descuenta ${dinero(d.cuota)} de cuota Mandi.`}${d.pendiente ? ` Recarga de ${dinero(d.pendiente)} por confirmar.` : ''}</p>
    <details style="margin-top:10px" ${bajo ? 'open' : ''}><summary style="cursor:pointer;font-weight:700">Recargar</summary>
      <p class="m" style="white-space:pre-line;margin-top:8px">${esc(d.datosRecarga || 'Pide los datos de la cuenta al administrador.')}</p>
      <p style="margin-top:6px">Concepto: <b>${esc(d.concepto)}</b></p>
      <div class="seg" style="margin-top:8px">${[100, 200, 300, 500].map((m) => `<button type="button" data-monto-p="${m}" aria-pressed="${m === montoRecarga}">${dinero(m)}</button>`).join('')}</div>
      <label for="rRefP">Folio o clave de rastreo (opcional)</label><input id="rRefP" maxlength="60">
      <p class="err" id="rErrP"></p>
      <button class="pri blk" type="button" id="recargarP" style="margin-top:10px">Ya transferí</button>
    </details>
    <details style="margin-top:10px"><summary style="cursor:pointer;font-weight:700">Movimientos</summary>
      ${d.movimientos.map((m) => `<div class="linea"><span>${TIPO_MOV[m.tipo] || m.tipo}${m.pedido_id ? ` #${m.pedido_id}` : ''}${m.estado !== 'aplicado' ? ` · ${m.estado === 'pendiente' ? 'por confirmar' : 'rechazada'}` : ''}</span><b>${m.monto > 0 ? '+' : ''}${dinero(m.monto)}</b></div>`).join('') || '<p class="m">Sin movimientos.</p>'}
    </details>`;
}
$('#saldoPuesto').addEventListener('click', async (e) => {
  const m = e.target.closest('[data-monto-p]');
  if (m) { montoRecarga = Number(m.dataset.montoP); for (const b of document.querySelectorAll('[data-monto-p]')) b.setAttribute('aria-pressed', b === m); return; }
  if (!e.target.closest('#recargarP')) return;
  try {
    await api('/api/mi-puesto/recargas', { method: 'POST', body: { monto: montoRecarga, referencia: $('#rRefP').value.trim() || undefined } });
    toast('Listo. Te avisamos cuando se confirme tu recarga'); await cargarSaldoPuesto();
  } catch (err) { $('#rErrP').textContent = err.message; }
});
$('#propio').addEventListener('click', async (e) => {
  const cl = e.target.closest('[data-copiar-link]');
  if (cl) { try { await navigator.clipboard.writeText(cl.dataset.copiarLink); toast('Link copiado'); } catch { toast(cl.dataset.copiarLink); } return; }
  const q = e.target.closest('[data-quitar-rep]');
  if (q) {
    const r = propios.find((x) => x.id === Number(q.dataset.quitarRep));
    if (!(await confirmar({ titulo: `¿Quitar a ${r.nombre}?`, texto: 'Ya no recibirá tus pedidos ni podrá entrar como tu mandadito.', si: 'Sí, quitar', peligro: true }))) return;
    try { await api(`/api/mi-puesto/mandaditos/${r.id}`, { method: 'DELETE' }); propios = propios.filter((x) => x.id !== r.id); pintarPropio(); toast('Mandadito quitado'); }
    catch (err) { toast(err.message); }
    return;
  }
  if (!e.target.closest('#guardarPropio')) return;
  const v = $('#eProp').value.trim();
  try {
    ({ puesto } = await api('/api/mi-puesto', { method: 'PATCH', body: { envio_propio: v === '' ? null : Number(v), soltar_min: $('#sMin').value ? Number($('#sMin').value) : null } }));
    pintarPropio(); toast('Guardado');
  } catch (err) { $('#pErr').textContent = err.message; }
});

$('#transferencia').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#tErr').textContent = '';
  const cuenta = $('#pCuenta').value.trim(), titular = $('#pTitular').value.trim();
  if ((cuenta || titular) && (!cuenta || !titular)) { $('#tErr').textContent = 'Escribe la cuenta y el nombre del titular'; return; }
  try {
    ({ puesto } = await api('/api/mi-puesto', { method: 'PATCH', body: { pago_banco: $('#pBanco').value.trim(), pago_cuenta: cuenta, pago_titular: titular } }));
    pintarPuesto(); toast(cuenta ? 'Datos para transferencia guardados' : 'Ya no recibes transferencias');
  } catch (err) { $('#tErr').textContent = err.message; }
});
$('#copiarLink').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(miLink()); toast('Link copiado'); } catch { toast(miLink()); }
});

/* ---------- productos ---------- */
function pintarProductos() {
  $('#productos').innerHTML = productos.map((p) => editando === p.id
    ? `<div class="item" style="display:block"><b>${esc(p.nombre)}</b>
         <div class="fila" style="margin-top:10px"><input type="number" inputmode="decimal" min="0" step="0.5" value="${p.precio}" id="precio-${p.id}" aria-label="Precio de ${esc(p.nombre)}">
         <button class="pri" data-guardar="${p.id}">Guardar</button></div>
         <div class="fila" style="margin-top:8px"><button class="ghost" data-quitar="${p.id}">Quitar del menú</button>${p.foto_id ? `<button class="ghost" data-sin-foto="${p.id}">Quitar foto</button>` : ''}<button class="out" data-cancelar>Cancelar</button></div></div>`
    : `<div class="item"><button class="foto-prod" data-foto="${p.id}" aria-label="${p.foto_id ? 'Cambiar' : 'Agregar'} foto de ${esc(p.nombre)}">${p.foto_id ? `<img src="/img/p/${p.foto_id}" alt="" loading="lazy">` : `${ic('camera', 22)}<span>Foto</span>`}</button>
       <button class="txt" style="background:none;min-height:0;padding:0;display:block;text-align:left" data-editar="${p.id}">
         <b>${esc(p.nombre)}</b><br><span class="m">${dinero(p.precio)}${p.unidad !== 'pieza' ? ' / ' + esc(p.unidad) : ''} · editar</span></button>
       <button class="toggle-hay ${p.disponible ? 'on' : 'off'}" data-hay="${p.id}">${p.disponible ? 'Hay' : 'Se acabó'}</button></div>`).join('')
    || `<div class="vacio">${ic('menu', 40)}<p>Aún no tienes productos. Agrega el primero abajo.</p></div>`;
}

/* ---------- fotos: se reducen en el celular antes de subirlas (más rápido y sin gastar datos) ---------- */
let fotoPara = null;
async function reducirFoto(archivo, max = 900) {
  const img = await createImageBitmap(archivo).catch(() => null);
  if (!img) throw new Error('No se pudo leer la foto. Prueba con otra.');
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, mal) => c.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo preparar la foto'))), 'image/jpeg', 0.82));
}
$('#fotoInput').addEventListener('change', async (e) => {
  const archivo = e.target.files?.[0]; if (!archivo || !fotoPara) return;
  const id = fotoPara; fotoPara = null;
  const btn = document.querySelector(`[data-foto="${id}"]`); if (btn) btn.classList.add('subiendo');
  try {
    const blob = await reducirFoto(archivo);
    const r = await fetch(`/api/mi-puesto/productos/${id}/foto`, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'No se pudo subir la foto');
    productos = productos.map((p) => (p.id === id ? { ...p, foto_id: d.producto.foto_id } : p));
    pintarProductos(); toast('Foto lista');
  } catch (err) { toast(err.message); btn?.classList.remove('subiendo'); }
});
async function quitarFoto(id) {
  try {
    await api(`/api/mi-puesto/productos/${id}/foto`, { method: 'DELETE' });
    productos = productos.map((p) => (p.id === id ? { ...p, foto_id: null } : p));
    editando = null; pintarProductos(); toast('Foto quitada');
  } catch (err) { toast(err.message); }
}

async function cambiarProducto(id, body, msg) {
  try {
    const { producto } = await api(`/api/mi-puesto/productos/${id}`, { method: 'PATCH', body });
    productos = producto.activo ? productos.map((p) => (p.id === id ? producto : p)) : productos.filter((p) => p.id !== id);
    editando = null; pintarProductos(); if (msg) toast(msg);
  } catch (e) { toast(e.message); }
}

$('#productos').addEventListener('click', (e) => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.hay) { const p = productos.find((x) => x.id === Number(t.dataset.hay)); cambiarProducto(p.id, { disponible: !p.disponible }, p.disponible ? `${p.nombre}: se acabó` : `${p.nombre}: hay`); }
  else if (t.dataset.editar) { editando = Number(t.dataset.editar); pintarProductos(); }
  else if (t.dataset.guardar) { const id = Number(t.dataset.guardar); cambiarProducto(id, { precio: Number($(`#precio-${id}`).value) }, 'Precio actualizado'); }
  else if (t.dataset.quitar) { cambiarProducto(Number(t.dataset.quitar), { activo: false }, 'Producto quitado'); }
  else if (t.dataset.foto) { fotoPara = Number(t.dataset.foto); $('#fotoInput').value = ''; $('#fotoInput').click(); }
  else if (t.dataset.sinFoto) { quitarFoto(Number(t.dataset.sinFoto)); }
  else if ('cancelar' in t.dataset) { editando = null; pintarProductos(); }
});

$('#nuevo').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#pErr').textContent = '';
  try {
    const { producto } = await api('/api/mi-puesto/productos', { method: 'POST', body: {
      nombre: $('#pNombre').value.trim(), precio: Number($('#pPrecio').value), unidad: $('#pUnidad').value } });
    productos.push(producto); pintarProductos(); e.target.reset(); toast('Producto agregado');
  } catch (err) { $('#pErr').textContent = err.message; }
});

/* ---------- pedidos ---------- */
const CHIP = { enviado: 'warn', aceptado: 'info', listo: 'ok', en_camino: 'brand', entregado: 'ok', cancelado: 'no' };
// Efectivo con repartidor de Mandi: le cobra los productos al repartidor al entregárselos
const cobraAlRepartidor = (p) => p.metodo_pago === 'efectivo' && !p.repartidor_propio;
const porPagar = (p) => p.metodo_pago === 'transferencia' && !p.pago_confirmado;
const botonPago = (p) => `<button class="ok" data-acc="pago" data-id="${p.id}">${ic('check', 18)}Ya me llegó el pago</button>`;
const ACCIONES = {
  enviado: (p) => `<button class="out" data-acc="cancelar" data-id="${p.id}">Rechazar</button><button class="ok" data-acc="aceptar" data-id="${p.id}">Aceptar</button>`,
  aceptado: (p) => (porPagar(p) ? botonPago(p) : `<button class="pri" data-acc="listo" data-id="${p.id}">Marcar listo</button>`),
  listo: (p) => (p.modo === 'recoger'
    ? (porPagar(p) ? botonPago(p)
      : `<button class="out" data-acc="no_vino" data-id="${p.id}">No vino</button><button class="ok" data-acc="entregado" data-id="${p.id}">Ya lo recogió</button>`)
    : p.repartidor_nombre
      // El puesto entrega el pedido en la mano: si es efectivo, primero cobra los productos al repartidor
      ? `<button class="ok" data-acc="pagado" data-id="${p.id}">${ic('check', 18)}${cobraAlRepartidor(p) ? `${esc(p.repartidor_nombre)} me pagó ${dinero(p.subtotal)}` : `Ya se lo llevó ${esc(p.repartidor_nombre)}`}</button>`
      : `<p class="m" style="display:flex;gap:8px;align-items:center">${ic('bike', 18)}Buscando repartidor…</p>`),
  en_camino: (p) => `<p class="m" style="display:flex;gap:8px;align-items:center">${ic('bike', 18)}En camino con ${esc(p.repartidor_nombre || 'el repartidor')}</p>`,
};

/** Quién lleva el pedido; si espera al mandadito del puesto, botón para soltarlo a Mandi. */
function repartoTxt(p) {
  if (p.modo !== 'domicilio' || !['aceptado', 'listo', 'en_camino'].includes(p.estado)) return '';
  if (p.repartidor_nombre) {
    // Foto del repartidor: el pedido se entrega solo a esta persona
    const vehiculo = { moto: 'en moto', bici: 'en bici', auto: 'en auto', pie: 'a pie' }[p.repartidor_vehiculo] || '';
    return `<div class="quien-lleva">${p.repartidor_foto ? `<span class="cara" style="background-image:url(/img/r/${p.repartidor_foto})" role="img" aria-label="Foto de ${esc(p.repartidor_nombre)}"></span>` : `<span class="cara" style="display:grid;place-items:center">${ic('bike', 24)}</span>`}
      <span><b>${esc(p.repartidor_nombre)}</b> ${vehiculo}<br><span class="m">${p.estado === 'en_camino' ? 'Va en camino' : 'Entrégalo solo a esta persona'}</span></span></div>`;
  }
  if (p.exclusivo) {
    const hora = p.se_suelta ? new Date(p.se_suelta).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' }) : null;
    return `<div style="background:#eef6fb;border-radius:12px;padding:10px 12px;margin-top:4px">
      <b style="display:block">Esperando a tu mandadito</b>
      <span class="m">${hora ? `Se pasa solo a los repartidores de Mandi a las ${hora} si tu mandadito no lo toma.` : 'Solo tu mandadito lo puede tomar.'}</span>
      <button class="out sm blk" data-acc="soltar" data-id="${p.id}" style="margin-top:8px">Mandarlo con un repartidor de Mandi</button></div>`;
  }
  return `<p class="m">${ic('bike', 16)} Buscando repartidor de Mandi…</p>`;
}

/** Cómo le llega el dinero al puesto. */
function pagoTxt(p) {
  if (p.metodo_pago === 'transferencia') {
    return p.pago_confirmado
      ? `<p class="m" style="color:#08744a;font-weight:700">Transferencia recibida ✓</p>`
      : `<p class="m" style="background:var(--warn-soft);color:#7a3d00;padding:8px 10px;border-radius:10px">Te va a transferir ${dinero(p.subtotal)}. Revisa tu banco y confírmalo antes de entregarlo.</p>`;
  }
  if (p.modo === 'domicilio' && p.repartidor_propio) return `<p class="m">Efectivo: lo cobra tu mandadito</p>`;
  return `<p class="m">${p.modo === 'domicilio' ? `Efectivo: el repartidor te paga ${dinero(p.subtotal)} al recoger. No lo sueltes sin cobrar.` : 'Efectivo: te paga al recoger'}</p>`;
}

/** Cuánto lleva el pedido sin aceptar: "Recién llegó" · "Esperando 3 min" (en rojo desde 5 min). */
function espera(fecha) {
  const min = Math.floor((Date.now() - new Date(fecha)) / 60000);
  return min < 1 ? 'Recién llegó' : `Esperando ${haceCuanto(fecha).replace('hace ', '')}`;
}

const primerNombre = (n) => String(n || '').trim().split(/\s+/)[0].toUpperCase();
function tarjeta(p) {
  const hora = new Date(p.creado).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
  const acc = (ACCIONES[p.estado] || (() => ''))(p);
  return `<article class="orden ${p.estado === 'enviado' ? 'nueva' : ''}">
    <div class="top"><b>#${p.id} · ${esc(p.cliente_nombre)}</b><span class="chip ${CHIP[p.estado]}">${ESTADOS[p.estado]}</span></div>
    <div class="cuerpo">
      ${['aceptado', 'listo'].includes(p.estado) ? `<div class="etiqueta-bolsa">#${p.id} · ${esc(primerNombre(p.cliente_nombre))} <small>escríbelo en la bolsa</small></div>` : ''}
      <div class="datos">
        <span>${ic(p.modo === 'domicilio' ? 'bike' : 'store', 16)}${p.modo === 'domicilio' ? 'A domicilio · ' + esc(p.direccion_entrega || '') : 'Pasa a recoger'}</span>
        <span>${ic('clock', 16)}${hora}${p.estado === 'enviado' ? ` <span class="espera ${Date.now() - new Date(p.creado) > 5 * 60000 ? 'tarde' : ''}">${espera(p.creado)}</span>` : ''}</span>
      </div>
      <ul>${p.items.map((i) => `<li><span>${cant(i.cantidad, i.unidad)} ${esc(i.nombre)}</span><span>${dinero(i.importe)}</span></li>`).join('')}</ul>
      ${p.notas ? `<p class="m" style="background:var(--warn-soft);color:#7a3d00;padding:8px 10px;border-radius:10px">Nota: ${esc(p.notas)}</p>` : ''}
      <div class="linea total" style="font-size:1.05rem"><span>Total</span><span>${dinero(p.subtotal)}</span></div>
      ${pagoTxt(p)}
      ${repartoTxt(p)}
    </div>
    <div class="acciones">${acc}<a class="btn out redondo" style="flex:none" href="https://wa.me/52${esc(p.cliente_tel)}" target="_blank" rel="noopener" aria-label="WhatsApp del cliente">${ic('chat', 20)}</a></div>
  </article>`;
}

function pintarPedidos() {
  const activos = pedidos.filter((p) => !['entregado', 'cancelado'].includes(p.estado));
  const hechos = pedidos.filter((p) => ['entregado', 'cancelado'].includes(p.estado));
  const nuevos = pedidos.filter((p) => p.estado === 'enviado').length;
  $('#nNuevos').innerHTML = nuevos ? `<span class="num">${nuevos}</span>` : '';
  $('#kActivos').textContent = activos.length;
  $('#kVendido').textContent = dinero(hechos.filter((p) => p.estado === 'entregado').reduce((s, p) => s + p.subtotal, 0));
  $('#pedidos').innerHTML = (activos.map(tarjeta).join('')
    || `<div class="vacio">${ic('receipt', 44)}<p><b>Sin pedidos por ahora</b></p><p class="m" style="margin-top:4px">${puesto.abierto_hoy ? 'Comparte tu link en los grupos para recibir pedidos.' : 'Activa "Recibiendo pedidos" arriba.'}</p></div>`)
    + (hechos.length ? `<div class="sec"><h2>Terminados hoy</h2><span class="m">${hechos.length}</span></div>${hechos.map(tarjeta).join('')}` : '');
}

$('#pedidos').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-acc]'); if (!b) return;
  if (b.dataset.acc === 'cancelar' && !(await confirmar({
    titulo: `¿Rechazar el pedido #${b.dataset.id}?`, texto: 'El cliente verá que su pedido fue cancelado. Esto no se puede deshacer.', si: 'Sí, rechazar', no: 'No, regresar', peligro: true,
  }))) return;
  if (b.dataset.acc === 'no_vino' && !(await confirmar({
    titulo: `¿No pasó por el pedido #${b.dataset.id}?`, texto: 'Se cancela y ese cliente ya no podrá pedir hasta que Mandi lo revise.', si: 'Sí, no vino', no: 'Regresar', peligro: true,
  }))) return;
  b.disabled = true;
  try {
    await api(`/api/mi-puesto/pedidos/${b.dataset.id}/${b.dataset.acc}`, { method: 'POST' });
    if (b.dataset.acc === 'pagado') toast('Listo, ya va en camino');
    if (b.dataset.acc === 'soltar') toast('Listo, ya lo ven los repartidores de Mandi');
    await cargarPedidos();
  }
  catch (err) { toast(err.message); b.disabled = false; }
});

async function cargarPedidos() {
  const antes = new Set(pedidos.map((p) => p.id));
  ({ pedidos } = await api('/api/mi-puesto/pedidos'));
  const llegaron = pedidos.filter((p) => p.estado === 'enviado' && !antes.has(p.id));
  if (antes.size && llegaron.length) { beep(); if (navigator.vibrate) navigator.vibrate([200, 100, 200]); toast(`¡Pedido nuevo #${llegaron[0].id}!`); }
  pintarPedidos();
}

try {
  ({ puesto, productos, propios = [] } = await api('/api/mi-puesto'));
  pintarPuesto(); pintarProductos();
  await cargarPedidos();
  conectar({ tipo: 'puesto' }, {
    'pedido:nuevo': cargarPedidos, 'pedido:estado': cargarPedidos,
    'saldo:cambio': (x) => { if (x?.estado === 'aplicado') toast('¡Tu recarga ya está en tu saldo!'); if (propios.length) cargarSaldoPuesto().catch(() => {}); },
  });
  setInterval(cargarPedidos, 60000);
  setInterval(pintarPedidos, 30000);          // actualiza "Esperando X min"
} catch (e) {
  $('#tPedidos').innerHTML = `<div class="panel"><p class="err" style="margin:0">${esc(e.message)}</p><p class="m" style="margin-top:10px">Sesión de ${esc(usuario.nombre)}.</p></div>`;
}
