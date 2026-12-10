import { $, esc, api, dinero, cant, toast, conectar, requiereRol, salir, beep, ESTADOS, ic, confirmar, haceCuanto } from './comun.js';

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
function pintarPropio() {
  if (!propios.length) {
    $('#propio').innerHTML = `<h2>Tu propio mandadito</h2><p class="m">¿Ya tienes quien te haga las entregas? Pídele al administrador de Mandi que lo dé de alta como tu mandadito: tus pedidos le llegarán primero a él y tu cliente lo verá en el mapa.</p>`;
    return;
  }
  const min = puesto.soltar_min;
  $('#propio').innerHTML = `<h2>Tu propio mandadito</h2>
    <p class="m">${propios.map((r) => `<b>${esc(r.nombre)}</b>`).join(', ')} recibe primero tus pedidos a domicilio. Si no puede, se los pasas a los repartidores de Mandi.</p>
    <label for="eProp">Precio de tu envío</label>
    <input id="eProp" type="number" inputmode="decimal" min="0" step="1" placeholder="Vacío = el envío de Mandi según la distancia" value="${puesto.envio_propio ?? ''}">
    <label for="sMin">Si tu mandadito no lo toma…</label>
    <select id="sMin">
      <option value="" ${min == null ? 'selected' : ''}>Esperarlo; yo lo paso a Mandi</option>
      ${[3, 5, 10, 15].map((m) => `<option value="${m}" ${min === m ? 'selected' : ''}>Pasarlo a Mandi a los ${m} min</option>`).join('')}
    </select>
    <p class="err" id="pErr"></p>
    <button class="pri blk" id="guardarPropio" type="button" style="margin-top:12px">Guardar</button>`;
}
$('#propio').addEventListener('click', async (e) => {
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
         <div class="fila" style="margin-top:8px"><button class="ghost" data-quitar="${p.id}">Quitar del menú</button><button class="out" data-cancelar>Cancelar</button></div></div>`
    : `<div class="item"><button class="txt" style="background:none;min-height:0;padding:0;display:block;text-align:left" data-editar="${p.id}">
         <b>${esc(p.nombre)}</b><br><span class="m">${dinero(p.precio)}${p.unidad !== 'pieza' ? ' / ' + esc(p.unidad) : ''} · editar</span></button>
       <button class="toggle-hay ${p.disponible ? 'on' : 'off'}" data-hay="${p.id}">${p.disponible ? 'Hay' : 'Se acabó'}</button></div>`).join('')
    || `<div class="vacio">${ic('menu', 40)}<p>Aún no tienes productos. Agrega el primero abajo.</p></div>`;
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
const porPagar = (p) => p.metodo_pago === 'transferencia' && !p.pago_confirmado;
const botonPago = (p) => `<button class="ok" data-acc="pago" data-id="${p.id}">${ic('check', 18)}Ya me llegó el pago</button>`;
const ACCIONES = {
  enviado: (p) => `<button class="out" data-acc="cancelar" data-id="${p.id}">Rechazar</button><button class="ok" data-acc="aceptar" data-id="${p.id}">Aceptar</button>`,
  aceptado: (p) => (porPagar(p) ? botonPago(p) : `<button class="pri" data-acc="listo" data-id="${p.id}">Marcar listo</button>`),
  listo: (p) => (p.modo === 'recoger'
    ? (porPagar(p) ? botonPago(p) : `<button class="ok" data-acc="entregado" data-id="${p.id}">Ya lo recogió</button>`)
    : `<p class="m" style="display:flex;gap:8px;align-items:center">${ic('bike', 18)}${p.repartidor_nombre ? esc(p.repartidor_nombre) + ' viene por él' : 'Buscando repartidor…'}</p>`),
  en_camino: (p) => `<p class="m" style="display:flex;gap:8px;align-items:center">${ic('bike', 18)}En camino con ${esc(p.repartidor_nombre || 'el repartidor')}</p>`,
};

/** Quién lleva el pedido; si espera al mandadito del puesto, botón para soltarlo a Mandi. */
function repartoTxt(p) {
  if (p.modo !== 'domicilio' || !['aceptado', 'listo', 'en_camino'].includes(p.estado)) return '';
  if (p.repartidor_nombre) return `<p class="m">${ic('bike', 16)} Lo lleva <b>${esc(p.repartidor_nombre)}</b></p>`;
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
  return `<p class="m">${p.modo === 'domicilio' ? 'Efectivo: te paga el repartidor al recoger' : 'Efectivo: te paga al recoger'}</p>`;
}

/** Cuánto lleva el pedido sin aceptar: "Recién llegó" · "Esperando 3 min" (en rojo desde 5 min). */
function espera(fecha) {
  const min = Math.floor((Date.now() - new Date(fecha)) / 60000);
  return min < 1 ? 'Recién llegó' : `Esperando ${haceCuanto(fecha).replace('hace ', '')}`;
}

function tarjeta(p) {
  const hora = new Date(p.creado).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
  const acc = (ACCIONES[p.estado] || (() => ''))(p);
  return `<article class="orden ${p.estado === 'enviado' ? 'nueva' : ''}">
    <div class="top"><b>#${p.id} · ${esc(p.cliente_nombre)}</b><span class="chip ${CHIP[p.estado]}">${ESTADOS[p.estado]}</span></div>
    <div class="cuerpo">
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
  b.disabled = true;
  try {
    await api(`/api/mi-puesto/pedidos/${b.dataset.id}/${b.dataset.acc}`, { method: 'POST' });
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
  conectar({ tipo: 'puesto' }, { 'pedido:nuevo': cargarPedidos, 'pedido:estado': cargarPedidos });
  setInterval(cargarPedidos, 60000);
  setInterval(pintarPedidos, 30000);          // actualiza "Esperando X min"
} catch (e) {
  $('#tPedidos').innerHTML = `<div class="panel"><p class="err" style="margin:0">${esc(e.message)}</p><p class="m" style="margin-top:10px">Sesión de ${esc(usuario.nombre)}.</p></div>`;
}
