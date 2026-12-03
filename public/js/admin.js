import { $, esc, api, dinero, toast, requiereRol, salir, ESTADOS, ic, iniciales } from './comun.js';

await requiereRol('admin');
$('#salir').innerHTML = ic('logout', 20);
$('#salir').addEventListener('click', salir);
$('#icHoy').innerHTML = ic('receipt', 24);
$('#icPu').innerHTML = ic('store', 24);
$('#icUs').innerHTML = ic('users', 24);

let usuarios = [], puestos = [], dom = true;

document.querySelector('.nav').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  for (const t of document.querySelectorAll('[data-tab]')) t.setAttribute('aria-selected', t === b);
  for (const k of ['hoy', 'puestos', 'usuarios']) $('#t' + k[0].toUpperCase() + k.slice(1)).classList.toggle('oculto', b.dataset.tab !== k);
  scrollTo(0, 0);
});
$('#puDom').addEventListener('click', () => { dom = !dom; $('#puDom').setAttribute('aria-pressed', dom); });

/* ---------- hoy ---------- */
async function cargarResumen() {
  const { texto } = await api('/api/admin/resumen');
  $('#resumen').textContent = texto;
}
$('#recargarResumen').addEventListener('click', () => cargarResumen().catch((e) => toast(e.message)));
$('#copiar').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#resumen').textContent); toast('Mensaje copiado'); }
  catch { toast('No se pudo copiar: selecciónalo y cópialo a mano'); }
});

async function cargarPedidos() {
  const { pedidos } = await api('/api/admin/pedidos');
  $('#kPedidos').textContent = pedidos.length;
  $('#kVentas').textContent = dinero(pedidos.filter((p) => p.estado === 'entregado').reduce((s, p) => s + p.subtotal, 0));
  // "Ver" abre la misma pantalla de seguimiento que ve el cliente (mapa, moto en vivo y ruta)
  const enCurso = (p) => ['aceptado', 'listo', 'en_camino'].includes(p.estado);
  $('#pedidos').innerHTML = `<thead><tr><th>#</th><th>Puesto</th><th>Cliente</th><th>Total</th><th>Entrega</th><th>Estado</th><th>Seguimiento</th></tr></thead><tbody>${
    pedidos.map((p) => `<tr><td>${p.id}</td><td>${esc(p.puesto_nombre)}</td><td>${esc(p.cliente_nombre)}<br><span class="m">${esc(p.cliente_tel)}</span></td>
      <td>${dinero(p.total)}</td><td>${p.modo === 'domicilio' ? 'Domicilio' + (p.repartidor_nombre ? ' · ' + esc(p.repartidor_nombre) : '') : 'Recoge'}</td><td>${ESTADOS[p.estado]}</td>
      <td><a class="chip ${enCurso(p) ? 'brand' : 'dark'}" href="/p/${encodeURIComponent(p.token)}" target="_blank" rel="noopener">${enCurso(p) && p.modo === 'domicilio' ? 'Ver en vivo' : 'Ver'}</a></td></tr>`).join('')
    || '<tr><td colspan="7" class="vacio">Aún no hay pedidos hoy</td></tr>'}</tbody>`;
}

/* ---------- usuarios ---------- */
const ROL = { admin: 'Admin', vendedor: 'Vendedor', repartidor: 'Repartidor' };
async function cargarUsuarios() {
  ({ usuarios } = await api('/api/admin/usuarios'));
  $('#usuarios').innerHTML = usuarios.map((u) => `<div class="item">
    <span class="avatar" style="background:${u.rol === 'vendedor' ? 'var(--brand)' : u.rol === 'repartidor' ? '#1f6f8a' : 'var(--ink)'};width:42px;height:42px">${esc((u.nombre.trim()[0] || '?').toUpperCase())}</span>
    <span class="txt"><b>${esc(u.nombre)}</b><br><span class="m">${ROL[u.rol]} · ${esc(u.telefono)}</span></span>
    <button class="toggle-hay ${u.activo ? 'on' : 'off'}" data-u="${u.id}">${u.activo ? 'Activo' : 'Bloqueado'}</button></div>`).join('');
  $('#puVendedor').innerHTML = usuarios.filter((u) => u.rol === 'vendedor' && u.activo)
    .map((u) => `<option value="${u.id}">${esc(u.nombre)} · ${esc(u.telefono)}</option>`).join('') || '<option value="">Primero crea un vendedor</option>';
}
$('#usuarios').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-u]'); if (!b) return;
  const u = usuarios.find((x) => x.id === Number(b.dataset.u));
  try { await api(`/api/admin/usuarios/${u.id}`, { method: 'PATCH', body: { activo: !u.activo } }); await cargarUsuarios(); }
  catch (err) { toast(err.message); }
});
$('#fUsuario').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#uErr').textContent = '';
  try {
    await api('/api/admin/usuarios', { method: 'POST', body: { rol: $('#uRol').value, nombre: $('#uNombre').value.trim(), telefono: $('#uTel').value, pin: $('#uPin').value } });
    e.target.reset(); toast('Usuario creado'); await cargarUsuarios();
  } catch (err) { $('#uErr').textContent = err.message; }
});

/* ---------- puestos ---------- */
async function cargarPuestos() {
  ({ puestos } = await api('/api/admin/puestos'));
  $('#puestos').innerHTML = puestos.map((p) => `<article class="orden">
    <div class="top"><span style="display:flex;gap:10px;align-items:center"><span class="avatar" style="background:${esc(p.color)};border-radius:12px;width:40px;height:40px;font-size:.9rem">${esc(iniciales(p.nombre))}</span><b>${esc(p.nombre)}</b></span>
      <a class="chip dark" href="/${esc(p.slug)}" target="_blank" rel="noopener">/${esc(p.slug)}</a></div>
    <div class="cuerpo"><p class="m">${esc(p.vendedor_nombre)} · ${esc(p.categoria)} · ${esc(p.horario || 'sin horario')}${p.lat == null ? ' · sin coordenadas' : ''}</p>
      <details><summary>Productos (${p.productos.length})</summary>
        ${p.productos.map((x) => `<div class="linea"><span>${esc(x.nombre)}${x.disponible ? '' : ' <span class="chip no">se acabó</span>'}</span><span>${dinero(x.precio)}${x.unidad !== 'pieza' ? ' / ' + esc(x.unidad) : ''}</span></div>`).join('')}
        <form data-prod="${p.id}" style="display:grid;grid-template-columns:2fr 1fr;gap:8px;margin:10px 0 4px" novalidate>
          <input name="nombre" placeholder="Producto" maxlength="80" aria-label="Nombre del producto" style="grid-column:1/-1">
          <input name="precio" type="number" inputmode="decimal" min="0" step="0.5" placeholder="Precio" aria-label="Precio">
          <select name="unidad" aria-label="Unidad"><option>pieza</option><option>kg</option><option>litro</option><option>orden</option><option>paquete</option></select>
          <button class="pri" style="grid-column:1/-1">Agregar producto</button>
        </form></details></div>
    <div class="acciones">
      <button class="toggle-hay ${p.abierto_hoy ? 'on' : 'off'}" data-abierto="${p.id}">${p.abierto_hoy ? 'Abierto hoy' : 'Cerrado hoy'}</button>
      <button class="toggle-hay ${p.activo ? 'on' : 'off'}" data-activo="${p.id}">${p.activo ? 'Visible' : 'Oculto'}</button></div>
  </article>`).join('') || `<div class="vacio">${ic('store', 44)}<p>Aún no hay puestos. Crea el primero abajo.</p></div>`;
}
$('#puestos').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-abierto],[data-activo]'); if (!b) return;
  const id = Number(b.dataset.abierto || b.dataset.activo), p = puestos.find((x) => x.id === id);
  const body = b.dataset.abierto ? { abierto_hoy: !p.abierto_hoy } : { activo: !p.activo };
  try { await api(`/api/admin/puestos/${id}`, { method: 'PATCH', body }); await cargarPuestos(); cargarResumen(); }
  catch (err) { toast(err.message); }
});
$('#puestos').addEventListener('submit', async (e) => {
  const f = e.target.closest('[data-prod]'); if (!f) return;
  e.preventDefault();
  try {
    await api(`/api/admin/puestos/${f.dataset.prod}/productos`, { method: 'POST', body: {
      nombre: f.nombre.value.trim(), precio: Number(f.precio.value), unidad: f.unidad.value } });
    toast('Producto agregado'); await cargarPuestos();
    const abierto = document.querySelector(`[data-prod="${f.dataset.prod}"]`)?.closest('details'); if (abierto) abierto.open = true;
  } catch (err) { toast(err.message); }
});
$('#fPuesto').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#puErr').textContent = '';
  const num = (v) => (v.trim() === '' ? undefined : Number(v));
  try {
    await api('/api/admin/puestos', { method: 'POST', body: {
      usuario_id: Number($('#puVendedor').value), nombre: $('#puNombre').value.trim(), slug: $('#puSlug').value.trim() || undefined,
      categoria: $('#puCat').value, color: $('#puColor').value, horario: $('#puHorario').value.trim() || undefined,
      direccion: $('#puDir').value.trim() || undefined, lat: num($('#puLat').value), lng: num($('#puLng').value), lleva_domicilio: dom,
    } });
    e.target.reset(); dom = true; $('#puDom').setAttribute('aria-pressed', true); toast('Puesto creado'); await cargarPuestos();
  } catch (err) { $('#puErr').textContent = err.message; }
});

try {
  await Promise.all([cargarResumen(), cargarPedidos(), cargarUsuarios(), cargarPuestos()]);
} catch (e) { toast(e.message); }
if (window.io) {
  const s = window.io();
  s.on('connect', () => s.emit('unirse', { tipo: 'hoy' }));
  s.on('puesto:cambio', () => { cargarPuestos().catch(() => {}); cargarResumen().catch(() => {}); });
}
setInterval(() => cargarPedidos().catch(() => {}), 30000);