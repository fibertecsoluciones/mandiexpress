import { $, esc, api, dinero, cant, toast, conectar, requiereRol, salir, beep, ESTADOS } from './comun.js';

let puesto, productos = [], pedidos = [], editando = null, domicilio = true;

const usuario = await requiereRol('vendedor');
$('#salir').addEventListener('click', salir);

/* ---------- pestañas ---------- */
document.querySelector('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (!b) return;
  for (const t of document.querySelectorAll('[data-tab]')) t.setAttribute('aria-selected', t === b);
  $('#tPedidos').classList.toggle('oculto', b.dataset.tab !== 'pedidos');
  $('#tProductos').classList.toggle('oculto', b.dataset.tab !== 'productos');
  $('#tAjustes').classList.toggle('oculto', b.dataset.tab !== 'ajustes');
});

/* ---------- puesto ---------- */
function pintarPuesto() {
  $('#nombre').textContent = puesto.nombre;
  $('#link').textContent = `${location.host}/${puesto.slug}`;
  $('#abierto').className = `tg ${puesto.abierto_hoy ? 'on' : 'off'}`;
  $('#abierto').textContent = puesto.abierto_hoy ? 'Abierto' : 'Cerrado';
  $('#horario').value = puesto.horario || '';
  domicilio = puesto.lleva_domicilio;
  pintarDomicilio();
}
function pintarDomicilio() {
  $('#domicilio').className = `tg ${domicilio ? 'on' : 'off'}`;
  $('#domicilio').textContent = domicilio ? 'Sí' : 'No';
}

$('#abierto').addEventListener('click', async () => {
  try {
    ({ puesto } = await api('/api/mi-puesto', { method: 'PATCH', body: { abierto_hoy: !puesto.abierto_hoy } }));
    pintarPuesto();
    toast(puesto.abierto_hoy ? 'Ya apareces como abierto' : 'Ya no recibes pedidos hoy');
  } catch (e) { toast(e.message); }
});
$('#domicilio').addEventListener('click', () => { domicilio = !domicilio; pintarDomicilio(); });
$('#ajustes').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    ({ puesto } = await api('/api/mi-puesto', { method: 'PATCH', body: { horario: $('#horario').value.trim(), lleva_domicilio: domicilio } }));
    pintarPuesto(); toast('Guardado');
  } catch (err) { toast(err.message); }
});

/* ---------- productos ---------- */
function pintarProductos() {
  $('#productos').innerHTML = productos.map((p) => editando === p.id
    ? `<div class="sw"><div style="flex:1"><b>${esc(p.nombre)}</b>
         <div class="fila" style="margin-top:6px"><input type="number" inputmode="decimal" min="0" step="0.5" value="${p.precio}" id="precio-${p.id}" aria-label="Precio de ${esc(p.nombre)}">
         <button class="pri" data-guardar="${p.id}">Guardar</button></div>
         <div class="fila" style="margin-top:6px"><button class="peligro" data-quitar="${p.id}">Quitar producto</button><button data-cancelar>Cancelar</button></div></div></div>`
    : `<div class="sw"><button class="peligro" style="border:0;padding:0;text-align:left;flex:1;justify-content:flex-start" data-editar="${p.id}"><span><b>${esc(p.nombre)}</b><br><span class="m">${dinero(p.precio)}${p.unidad !== 'pieza' ? ' / ' + esc(p.unidad) : ''} · toca para editar</span></span></button>
       <button class="tg ${p.disponible ? 'on' : 'off'}" data-hay="${p.id}">${p.disponible ? 'Hay' : 'Se acabó'}</button></div>`).join('')
    || '<p class="vacio">Aún no tienes productos. Agrega el primero abajo.</p>';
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
const ACCIONES = {
  enviado: (p) => `<div class="fila"><button class="ok" data-acc="aceptar" data-id="${p.id}">Aceptar</button><button class="peligro" data-acc="cancelar" data-id="${p.id}">Rechazar</button></div>`,
  aceptado: (p) => `<button class="pri blk" data-acc="listo" data-id="${p.id}">Marcar listo</button>`,
  listo: (p) => (p.modo === 'recoger'
    ? `<button class="ok blk" data-acc="entregado" data-id="${p.id}">Ya lo recogió</button>`
    : `<p class="m">${p.repartidor_nombre ? esc(p.repartidor_nombre) + ' viene por él' : 'Esperando repartidor…'}</p>`),
  en_camino: (p) => `<p class="m">En camino con ${esc(p.repartidor_nombre || 'el repartidor')}</p>`,
};

function pintarPedidos() {
  const activos = pedidos.filter((p) => !['entregado', 'cancelado'].includes(p.estado));
  const hechos = pedidos.filter((p) => ['entregado', 'cancelado'].includes(p.estado));
  const nuevos = pedidos.filter((p) => p.estado === 'enviado').length;
  $('#nNuevos').innerHTML = nuevos ? `<span class="pill y">${nuevos}</span>` : '';
  $('#kActivos').textContent = activos.length;
  $('#kVendido').textContent = dinero(hechos.filter((p) => p.estado === 'entregado').reduce((s, p) => s + p.subtotal, 0));
  const tarjeta = (p) => `<article class="card ped ${p.estado === 'enviado' ? 'nuevo' : ''}">
    <div class="tot"><b>#${p.id} · ${esc(p.cliente_nombre)}</b><span class="pill ${p.estado === 'enviado' ? 'y' : p.estado === 'cancelado' ? 'r' : 'g'}">${ESTADOS[p.estado]}</span></div>
    <div class="m">${p.modo === 'domicilio' ? 'Mandadito · ' + esc(p.direccion_entrega || '') : 'Pasa a recoger'} · <a href="https://wa.me/52${esc(p.cliente_tel)}" target="_blank" rel="noopener">WhatsApp ${esc(p.cliente_tel)}</a></div>
    <ul>${p.items.map((i) => `<li><span>${cant(i.cantidad, i.unidad)} ${esc(i.nombre)}</span><span>${dinero(i.importe)}</span></li>`).join('')}</ul>
    ${p.notas ? `<p class="m">Nota: ${esc(p.notas)}</p>` : ''}
    <div class="tot"><span>Total ${dinero(p.subtotal)} · ${esc(p.metodo_pago)}</span><span class="m">${new Date(p.creado).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })}</span></div>
    ${(ACCIONES[p.estado] || (() => ''))(p)}</article>`;
  $('#pedidos').innerHTML = (activos.map(tarjeta).join('') || '<p class="vacio">Sin pedidos activos. Comparte tu link en los grupos.</p>')
    + (hechos.length ? `<h3 style="margin-top:20px">Terminados hoy</h3>${hechos.map(tarjeta).join('')}` : '');
}

$('#pedidos').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-acc]'); if (!b) return;
  b.disabled = true;
  try { await api(`/api/mi-puesto/pedidos/${b.dataset.id}/${b.dataset.acc}`, { method: 'POST' }); await cargarPedidos(); }
  catch (err) { toast(err.message); b.disabled = false; }
});

async function cargarPedidos() {
  const antes = new Set(pedidos.map((p) => p.id));
  ({ pedidos } = await api('/api/mi-puesto/pedidos'));
  const llegaron = pedidos.filter((p) => p.estado === 'enviado' && !antes.has(p.id));
  if (antes.size && llegaron.length) { beep(); if (navigator.vibrate) navigator.vibrate([200, 100, 200]); toast(`Pedido nuevo #${llegaron[0].id}`); }
  pintarPedidos();
}

try {
  ({ puesto, productos } = await api('/api/mi-puesto'));
  pintarPuesto(); pintarProductos();
  await cargarPedidos();
  conectar({ tipo: 'puesto' }, { 'pedido:nuevo': cargarPedidos, 'pedido:estado': cargarPedidos });
  setInterval(cargarPedidos, 60000);
} catch (e) {
  $('main').innerHTML = `<p class="err">${esc(e.message)}</p><p class="m">Sesión de ${esc(usuario.nombre)}.</p>`;
}
