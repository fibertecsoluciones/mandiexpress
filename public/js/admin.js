import { elegirUbicacion } from './mapa.js';
import { $, esc, api, dinero, toast, requiereRol, salir, ESTADOS, ic, iniciales, confirmar, estrellas, opcionesCategoria, CATEGORIAS, reducirFoto } from './comun.js';
import { iniciarNumeros, cargarNumeros } from './admin-numeros.js';
import './admin-avisos.js';
if (document.querySelector('#puCat')) document.querySelector('#puCat').innerHTML = opcionesCategoria('comida');

await requiereRol('admin');
$('#salir').innerHTML = ic('logout', 20);
$('#salir').addEventListener('click', salir);
$('#icHoy').innerHTML = ic('receipt', 24);
$('#icPu').innerHTML = ic('store', 24);
$('#icUs').innerHTML = ic('users', 24);
$('#icNu').innerHTML = ic('bell', 24);
$('#icSa').innerHTML = ic('money', 24);
$('#icSt').innerHTML = '<svg class="ic" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 20V11M10 20V5M16 20v-6M21 20H3"/></svg>';

let usuarios = [], puestos = [], dom = true;

document.querySelector('.nav').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  for (const t of document.querySelectorAll('[data-tab]')) t.setAttribute('aria-selected', t === b);
  for (const k of ['hoy', 'nuevos', 'stats', 'puestos', 'saldos', 'usuarios']) $('#t' + k[0].toUpperCase() + k.slice(1)).classList.toggle('oculto', b.dataset.tab !== k);
  $('#tituloSec').textContent = b.querySelector('span:nth-child(2)').textContent;
  if (b.dataset.tab === 'stats') cargarNumeros();
  if (b.dataset.tab === 'nuevos') cargarNuevos();
  try { localStorage.setItem('admTab', b.dataset.tab); } catch { /* */ }
  scrollTo(0, 0);
});
$('#puDom').addEventListener('click', () => { dom = !dom; $('#puDom').setAttribute('aria-pressed', dom); });

/* ---------- hoy ---------- */
/** Calificaciones de 3 estrellas o menos: para hablar con el puesto o el repartidor a tiempo. */
async function cargarCalifBajas() {
  const { calificaciones } = await api('/api/admin/calificaciones/bajas');
  const st = (n) => (n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '—');
  $('#califBajas').innerHTML = calificaciones.length ? `<div class="panel"><h2>Calificaciones bajas</h2>
    <p class="m" style="margin-bottom:8px">3 estrellas o menos. Habla con el puesto o el repartidor antes de que se vayan los clientes.</p>
    <div class="lista-card">${calificaciones.map((k) => `<div class="item" style="display:block">
      <b>#${k.pedido_id} · ${esc(k.cliente)}</b> <span class="m">${new Date(k.creado).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}</span><br>
      ${k.puesto ? `<span class="m">${esc(k.puesto)}: <span class="estrella-txt">${st(k.estrellas_puesto)}</span></span><br>` : ''}
      ${k.repartidor ? `<span class="m">${esc(k.repartidor)}: <span class="estrella-txt">${st(k.estrellas_repartidor)}</span></span><br>` : ''}
      ${k.comentario ? `<p style="margin-top:4px">“${esc(k.comentario)}”</p>` : ''}
      <a class="btn out sm" style="margin-top:6px;display:inline-flex" href="https://wa.me/52${esc(k.cliente_tel)}" target="_blank" rel="noopener">${ic('chat', 16)}Escribirle al cliente</a></div>`).join('')}</div></div>` : '';
}

async function cargarResumen() {
  const { texto } = await api('/api/admin/resumen');
  $('#resumen').textContent = texto;
}
// Cerrar un mandadito sin código: dos toques (el primero pide confirmar), sin ventanas del navegador
$('#pedidos').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-cerrar]'); if (!b) return;
  if (!b.dataset.seguro) { b.dataset.seguro = '1'; b.textContent = '¿Seguro? Toca otra vez'; return; }
  b.disabled = true;
  try { await api(`/api/admin/pedidos/${b.dataset.cerrar}/entregar`, { method: 'POST' }); toast('Pedido cerrado como entregado'); await cargarResumen(); }
  catch (err) { toast(err.message); b.disabled = false; }
});
// Cancelar un pedido atorado: dos toques, igual que "Cerrar sin código"
document.addEventListener('click', async (e) => {   // en "Pedidos de hoy", en Seguimiento y en las alertas
  const b = e.target.closest('[data-cancelar]'); if (!b) return;
  if (!b.dataset.seguro) { b.dataset.seguro = '1'; b.textContent = '¿Cancelarlo? Toca otra vez'; return; }
  b.disabled = true;
  try { await api(`/api/admin/pedidos/${b.dataset.cancelar}/cancelar`, { method: 'POST' }); toast('Pedido cancelado'); await Promise.allSettled([cargarResumen(), cargarSeguimiento()]); }
  catch (err) { toast(err.message); b.disabled = false; }
});
$('#recargarResumen').addEventListener('click', () => cargarResumen().catch((e) => toast(e.message)));
$('#copiar').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#resumen').textContent); toast('Mensaje copiado'); }
  catch { toast('No se pudo copiar: selecciónalo y cópialo a mano'); }
});

/* ---------- Seguimiento en vivo ---------- */
let rango = 'hoy';
const COL = { enviado: ['Nuevo', '#b42318'], aceptado: ['Preparando', '#8a5a00'], listo: ['Listo', '#8a5a00'], en_camino: ['En camino', '#1d4ed8'], entregado: ['Entregado', '#0e7a3a'] };
const hace = (m) => (m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.floor(m / 60)} h` : `hace ${Math.floor(m / 1440)} d`);
async function cargarSeguimiento() {
  const d = await api(`/api/admin/seguimiento?rango=${rango}`);
  const c = d.cuenta;
  $('#segCuenta').innerHTML = [['Nuevos', c.nuevos, 'n'], ['Preparando', c.preparando, 'p'], ['En camino', c.camino, 'c'], ['Entregados', c.entregados, 'e']]
    .map(([t, n, k]) => `<div class="seg-c ${k}"><b>${n}</b><span>${t}</span></div>`).join('');
  $('#segAlertas').innerHTML = d.alertas.map((a) => `<div class="seg-alerta"><span aria-hidden="true">⚠️</span><span><b>${esc(a.texto)}</b><br>${esc(a.sub)}</span>
    <button type="button" class="out sm" data-cancelar="${a.id}">Cancelar</button>
    ${a.tel ? `<a class="btn sm" href="https://wa.me/52${esc(a.tel)}?text=${encodeURIComponent(`Hola, el pedido #${a.id} de Mandi está esperando. ¿Lo puedes revisar? 🙏`)}" target="_blank" rel="noopener">Avisar</a>` : ''}</div>`).join('');
  $('#nAlertasNav').innerHTML = d.alertas.length ? `<span class="punto-nuevo">${d.alertas.length}</span>` : '';
  $('#segLista').innerHTML = d.pedidos.map((p) => {
    const [et, col] = COL[p.estado] || [p.estado, '#6b6476'];
    const quien = p.modo !== 'domicilio' ? 'pasa a recoger' : p.entrega_puesto ? 'lo entrega el puesto' : p.repartidor ? esc(p.repartidor) : 'sin repartidor';
    return `<div class="seg-ped-w"><a class="seg-ped" style="border-left-color:${col}" href="/p/${encodeURIComponent(p.token)}" target="_blank" rel="noopener">
      <span class="fila1"><b>#${p.id} · ${p.tipo === 'libre' ? 'Mandadito' : esc(p.puesto)}</b><span class="est" style="color:${col};background:${col}1a">${et}</span></span>
      <span class="m">→ ${esc(p.cliente)} · ${quien}</span>
      <span class="fila1"><b>${dinero(p.total)}</b><span class="m">${hace(p.minutos)}</span></span></a>
      ${['enviado', 'aceptado', 'listo'].includes(p.estado) ? `<button type="button" class="out sm" data-cancelar="${p.id}">Cancelar pedido #${p.id}</button>` : ''}</div>`;
  }).join('') || '<div class="vacio"><p>No hay pedidos en estas fechas.</p></div>';
}
$('#segRangos').addEventListener('click', (e) => {
  const b = e.target.closest('[data-rango]'); if (!b) return;
  rango = b.dataset.rango;
  document.querySelectorAll('[data-rango]').forEach((x) => x.setAttribute('aria-pressed', x === b));
  cargarSeguimiento().catch((err) => toast(err.message));
});
setInterval(() => { if (!document.hidden) cargarSeguimiento().catch(() => {}); }, 60000);   // las alertas cuentan minutos

/* ---------- Nuevos registros: bienvenida + cartel ---------- */
const BASE = location.origin;
const msjBienvenida = (u) => u.rol === 'vendedor'
  ? `¡Hola! 👋 Muchas gracias por elegir *Mandi Express* 💖 Nos da mucho gusto tenerte con nosotros.\n\n📲 Te mando tu cartel con el código de tu negocio. Súbelo a tu Facebook, tus estados de WhatsApp y tus grupos, para que tus clientes te pidan a domicilio:\n${BASE}/${u.slug || ''}\n\n📋 Para empezar a vender:\n1️⃣ Sube tus productos con precio y foto 📸\n2️⃣ Pon tu logo y tu portada\n3️⃣ Marca tu local en el mapa\n4️⃣ Ten Mandi abierta mientras tu negocio esté abierto 🔔\n\n🎁 Por la prueba piloto te regalamos saldo: $50 al aprobarte y $100 más al completar tus primeros 10 pedidos.\n\nCualquier duda aquí estoy 🙌`
  : `¡Hola ${u.nombre.split(' ')[0]}! 👋 Bienvenido a *Mandi Express* 🛵💖\n\n📲 Para que te lleguen mandados:\n✅ Abre Mandi cuando estés disponible y déjala abierta\n🔊 Sube el volumen para escuchar los pedidos\n💵 Lleva efectivo: en pedidos en efectivo tú le pagas al negocio y el cliente te paga todo a ti\n🗺️ Cuando lleves un pedido, no bloquees el celular\n\n🎁 Por la prueba piloto te regalamos saldo: $50 al aprobarte y $100 más al completar tus primeros 10 mandados.\n\nCualquier duda aquí estoy 🙌`;
let nuevos = [];
async function cargarNuevos() {
  ({ usuarios: nuevos } = await api('/api/admin/nuevos'));
  const pend = nuevos.filter((u) => !u.bienvenida_at).length;
  $('#nNuevosNav').innerHTML = pend ? `<span class="punto-nuevo">${pend}</span>` : '';
  const chip = (t, ok) => `<span class="chip ${ok ? 'ok' : ''}">${ok ? '✓ ' : ''}${t}</span>`;
  $('#nuevos').innerHTML = nuevos.map((u) => {
    const v = u.rol === 'vendedor';
    const pasos = v ? chip('Productos', u.productos > 0) + chip('Fotos', u.fotos > 0) + chip('Mapa', u.mapa) + chip('Logo', !!u.logo_id)
      : chip('Localidad', !!u.localidad) + chip('INE', !!u.verificado_at);
    return `<div class="seg-nuevo ${u.bienvenida_at ? 'hecho' : ''}">
      <span class="fila1"><b>${esc(v && u.puesto ? u.puesto : u.nombre)}</b><span class="m">${fFecha(u.creado)}</span></span>
      <span class="rol ${v ? 'v' : 'r'}">${v ? 'Negocio' : 'Repartidor'}${v && u.puesto ? ` · ${esc(u.nombre)}` : ''}</span>
      <span class="pasos">${pasos}</span>
      <span class="fila-btn">
        <a class="btn sm ok" href="https://wa.me/52${esc(u.telefono)}?text=${encodeURIComponent(msjBienvenida(u))}" target="_blank" rel="noopener" data-bienv="${u.id}">Mandar bienvenida</a>
        ${v && u.slug ? `<button type="button" class="out sm" data-cartel="${u.id}">Descargar cartel</button>` : ''}
        <button type="button" class="ghost sm" data-marcar="${u.id}">${u.bienvenida_at ? '↺ Desmarcar' : '✓ Ya se la mandé'}</button>
      </span></div>`;
  }).join('') || '<div class="vacio"><p>Aún no hay registros.</p></div>';
}
$('#nuevos').addEventListener('click', async (e) => {
  const m = e.target.closest('[data-marcar]'), bv = e.target.closest('[data-bienv]'), ct = e.target.closest('[data-cartel]');
  const id = Number((m || bv || ct)?.dataset.marcar || (m || bv || ct)?.dataset.bienv || (m || bv || ct)?.dataset.cartel);
  if (!id) return;
  const u = nuevos.find((x) => x.id === id);
  if (ct) { cartel(u); return; }
  if (bv && u.bienvenida_at) return;   // ya estaba marcado: solo abre WhatsApp
  try { await api(`/api/admin/usuarios/${id}/bienvenida`, { method: 'POST' }); setTimeout(() => cargarNuevos().catch(() => {}), bv ? 800 : 0); } catch (err) { toast(err.message); }
});
/** Cartel "¡Pídeme a domicilio!" con el QR del puesto, dibujado aquí mismo y descargado como imagen. */
function cartel(u) {
  const url = `${BASE}/${u.slug}`, W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), F = 'Inter, system-ui, sans-serif';
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#e4126b'; g.fillRect(0, 0, W, 300);
  g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = `900 92px ${F}`; g.fillText('¡Pídeme a domicilio!', W / 2, 150);
  g.font = `600 40px ${F}`; g.fillStyle = '#ffd6e6'; g.fillText('desde tu celular, con Mandi Express', W / 2, 225);
  // nombre (en 1 o 2 renglones)
  g.fillStyle = '#14111a'; g.font = `900 78px ${F}`;
  const pal = u.puesto.split(' '), lin = [''];
  for (const w of pal) { const t = (lin[lin.length - 1] + ' ' + w).trim(); if (g.measureText(t).width > W - 120 && lin[lin.length - 1]) lin.push(w); else lin[lin.length - 1] = t; }
  lin.slice(0, 2).forEach((l, i) => g.fillText(l, W / 2, 400 + i * 88));
  // QR
  const q = qrcode(0, 'M'); q.addData(url); q.make();
  const n = q.getModuleCount(), lado = 560, cel = Math.floor(lado / (n + 8)), tq = cel * (n + 8), x0 = (W - tq) / 2, y0 = 400 + Math.min(lin.length, 2) * 88 - 20;
  g.fillStyle = '#fff'; g.fillRect(x0, y0, tq, tq); g.fillStyle = '#14111a';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(x0 + (c + 4) * cel, y0 + (r + 4) * cel, cel, cel);
  g.font = `800 44px ${F}`; g.fillStyle = '#14111a'; g.fillText('Escanea y ve mi menú', W / 2, y0 + tq + 50);
  g.fillStyle = '#14111a'; g.fillRect(0, H - 170, W, 170);
  g.fillStyle = '#fff'; g.font = `900 52px ${F}`; g.fillText('Mandi Express', W / 2, H - 95);
  g.fillStyle = '#c9c3d0'; g.font = `500 28px ${F}`; g.fillText(url.replace(/^https?:\/\//, ''), W / 2, H - 45);
  cv.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `pideme-${u.slug}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, 'image/png');
}

async function cargarPedidos() {
  cargarSeguimiento().catch(() => {});
  const { pedidos } = await api('/api/admin/pedidos');
  $('#kPedidos').textContent = pedidos.length;
  $('#kVentas').textContent = dinero(pedidos.filter((p) => p.estado === 'entregado').reduce((s, p) => s + p.subtotal, 0));
  // "Ver" abre la misma pantalla de seguimiento que ve el cliente (mapa, moto en vivo y ruta)
  const enCurso = (p) => ['aceptado', 'listo', 'en_camino'].includes(p.estado);
  $('#pedidos').innerHTML = `<thead><tr><th>#</th><th>Puesto</th><th>Cliente</th><th>Total</th><th>Entrega</th><th>Estado</th><th>Seguimiento</th></tr></thead><tbody>${
    pedidos.map((p) => `<tr><td>${p.id}</td><td>${p.tipo === 'libre' ? '<span class="chip brand">Mandadito</span>' : esc(p.puesto_nombre)}</td><td>${esc(p.cliente_nombre)}<br><span class="m">${esc(p.cliente_tel)}</span></td>
      <td>${dinero(p.total)}</td><td>${p.modo === 'domicilio' ? 'Domicilio' + (p.repartidor_nombre ? ' · ' + esc(p.repartidor_nombre) : '') : 'Recoge'}</td><td>${ESTADOS[p.estado]}</td>
      <td><a class="chip ${enCurso(p) ? 'brand' : 'dark'}" href="/p/${encodeURIComponent(p.token)}" target="_blank" rel="noopener">${enCurso(p) && p.modo === 'domicilio' ? 'Ver en vivo' : 'Ver'}</a>
        ${p.estado === 'en_camino' && p.modo === 'domicilio' ? `<button type="button" class="out sm" data-cerrar="${p.id}" style="margin-top:6px" title="Cuando el cliente no tiene su código a la mano">Cerrar sin código</button>` : ''}
        ${['enviado', 'aceptado', 'listo'].includes(p.estado) ? `<button type="button" class="out sm" data-cancelar="${p.id}" style="margin-top:6px" title="Pedido atorado: nadie lo tomó o el negocio no contestó">Cancelar pedido</button>` : ''}</td></tr>`).join('')
    || '<tr><td colspan="7" class="vacio">Aún no hay pedidos hoy</td></tr>'}</tbody>`;
  filtrarPedidos();
}

const filtrarPedidos = () => {
  const q = $('#buscaPedidos').value.trim().toLowerCase();
  for (const tr of document.querySelectorAll('#pedidos tbody tr')) tr.hidden = !!q && !tr.textContent.toLowerCase().includes(q);
};
$('#buscaPedidos').addEventListener('input', filtrarPedidos);

/* ---------- ficha completa ---------- */
const MOV = { bono: 'Bono de bienvenida', meta: 'Bono por meta', cuota: 'Cuota por pedido', recarga: 'Recarga', ajuste: 'Ajuste', transferencia: 'Transferencia' };
const fFecha = (d) => (d ? new Date(d).toLocaleString('es-MX', { day: 'numeric', month: 'short', year: '2-digit', hour: 'numeric', minute: '2-digit' }) : '—');
export async function abrirFicha(id) {
  $('#fichaCuerpo').innerHTML = '<p class="m">Cargando…</p>'; $('#ficha').showModal();
  let f; try { f = await api(`/api/admin/usuarios/${id}/ficha`); } catch (e) { $('#fichaCuerpo').innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  const u = f.usuario, p = f.puesto, r = f.resumen, c = f.calificacion, esP = u.rol === 'vendedor';
  $('#fichaTit').textContent = esP && p ? p.nombre : u.nombre;
  const dato = (t, v) => (v ? `<div><span>${t}</span>${v}</div>` : '');
  $('#fichaCuerpo').innerHTML = `
    <div class="panel"><div class="ficha-top">${u.foto_id ? `<a href="/img/r/${u.foto_id}" target="_blank" rel="noopener" class="cara" style="background-image:url(/img/r/${u.foto_id})" aria-label="Ver foto"></a>` : ''}
      <div><b style="font-size:1.15rem">${esc(u.nombre)}</b><br><span class="m">${esP ? 'Puesto' : 'Repartidor'} · ${u.activo ? 'activo' : 'bloqueado'} · ${esc(u.estado)}</span><br>
      <a class="btn out sm" style="margin-top:6px;display:inline-flex" href="https://wa.me/52${esc(u.telefono)}" target="_blank" rel="noopener">${ic('chat', 16)} WhatsApp</a></div></div>
      <div class="ficha-datos" style="margin-top:14px">
        ${dato('Teléfono', esc(u.telefono))}${dato('Se registró', fFecha(u.registrado))}
        ${dato('Verificado', u.verificado_at ? `Sí, ${u.verificado_como === 'persona' ? 'en persona' : 'con INE'} · ${fFecha(u.verificado_at)}` : (u.ine_enviada ? 'INE por revisar' : 'No, sin INE'))}
        ${esP ? '' : dato('Vehículo', esc(VEH[u.vehiculo] || '—')) + dato('Localidad', esc(u.localidad || 'sin localidad'))}
        ${p ? dato('Categoría', esc(CAT[p.categoria] || p.categoria)) + dato('Dirección', esc(p.direccion || '')) + dato('Horario', esc(p.horario || '')) + dato('Entrega', p.entrega_propia ? `Él entrega (cerca ${Number(p.envio_propio) ? dinero(p.envio_propio) : 'gratis'})` : 'Repartidores de Mandi')
          + dato('Logo y portada', `<span style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">${p.logo_id ? `<img src="/img/p/${p.logo_id}" alt="Logo" style="width:40px;height:40px;border-radius:10px;object-fit:cover">` : ''}<button type="button" class="out sm" data-subir-img="logo" data-puesto="${p.id}" data-uid="${u.id}">Subir logo</button><button type="button" class="out sm" data-subir-img="portada" data-puesto="${p.id}" data-uid="${u.id}">Subir portada</button></span>`)
          + dato('Link', `<a href="/${esc(p.slug)}" target="_blank" rel="noopener">/${esc(p.slug)}</a>`) + dato('Mapa', `<span style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:4px">${p.lat != null ? `<a href="https://www.google.com/maps?q=${p.lat},${p.lng}" target="_blank" rel="noopener">Ver ubicación</a>` : '<b style="color:#b42318">Sin ubicación</b>'}<button type="button" class="out sm" data-ubicar="${p.id}" data-lat="${p.lat ?? ''}" data-lng="${p.lng ?? ''}" data-uid="${u.id}">Ubicar en el mapa</button></span><div id="ubicarCaja"></div>`) : ''}
      </div></div>
    <div class="kpis">
      <div class="kpi"><span>Pedidos</span><b>${r.pedidos}</b><small>${r.entregados} entregados · ${r.cancelados} cancelados</small></div>
      <div class="kpi"><span>${esP ? 'Vendido' : 'Ganó'}</span><b>${dinero(r.monto)}</b><small>en pedidos entregados</small></div>
      <div class="kpi"><span>Calificación</span><b>${c.promedio ? '★ ' + c.promedio : '—'}</b><small>${c.total} calificaciones</small></div>
      <div class="kpi"><span>Saldo</span><b>${f.saldo ? dinero(f.saldo.saldo) : '—'}</b><small>${f.saldo?.pendiente ? dinero(f.saldo.pendiente) + ' por confirmar' : 'sin recargas pendientes'}</small></div>
      <div class="kpi"><span>Actividad</span><b style="font-size:1rem">${r.ultimo ? fFecha(r.ultimo) : 'Sin pedidos'}</b><small>${r.primero ? 'primer pedido ' + fFecha(r.primero) : ''}</small></div>
    </div>
    <div class="panel tabla-panel"><div class="tabla-cab"><h2>Últimos pedidos</h2></div><div class="tabla"><table><thead><tr><th>#</th><th>Fecha</th><th>Cliente</th><th>${esP ? 'Repartidor' : 'Puesto'}</th><th>Estado</th><th class="n">Total</th></tr></thead><tbody>
      ${f.pedidos.map((x) => `<tr><td>${x.id}</td><td>${fFecha(x.creado)}</td><td>${esc(x.cliente || '—')}</td><td>${esc((esP ? x.repartidor : x.puesto) || '—')}</td><td>${esc(ESTADOS[x.estado] || x.estado)}</td><td class="n">${dinero(x.total)}</td></tr>`).join('') || '<tr><td colspan="6" class="vacio">Sin pedidos</td></tr>'}
    </tbody></table></div></div>
    <div class="panel tabla-panel"><div class="tabla-cab"><h2>Movimientos de saldo</h2></div><div class="tabla"><table><thead><tr><th>Fecha</th><th>Concepto</th><th>Estado</th><th class="n">Monto</th></tr></thead><tbody>
      ${f.movimientos.map((m) => `<tr><td>${fFecha(m.creado)}</td><td>${esc(MOV[m.tipo] || m.tipo)}${m.pedido_id ? ` · #${m.pedido_id}` : ''}${m.nota ? ` · <span class="m">${esc(m.nota)}</span>` : ''}</td><td>${esc(m.estado)}</td><td class="n">${dinero(m.monto)}</td></tr>`).join('') || '<tr><td colspan="4" class="vacio">Sin movimientos</td></tr>'}
    </tbody></table></div></div>
    ${c.comentarios.length ? `<div class="panel"><h2>Comentarios de clientes</h2>${c.comentarios.map((k) => `<div class="prop"><span>${esc(k.comentario)}</span><b>★ ${k.estrellas ?? '—'}</b></div>`).join('')}</div>` : ''}`;
}
$('#fichaCerrar').addEventListener('click', () => $('#ficha').close());
let ubicador = null;
$('#fichaCuerpo').addEventListener('click', async (e) => {
  const u = e.target.closest('[data-ubicar]');
  if (u) {
    const caja = $('#ubicarCaja');
    caja.innerHTML = '<div id="ubicarMapa" style="margin-top:10px"></div><button type="button" class="pri blk" id="ubicarGuardar" style="margin-top:8px">Guardar ubicación</button><p class="err" id="ubicarErr"></p>';
    ubicador = await elegirUbicacion($('#ubicarMapa'), { inicial: u.dataset.lat ? { lat: Number(u.dataset.lat), lng: Number(u.dataset.lng) } : null, texto: 'Mueve el mapa hasta que el pin quede sobre el local.', gpsTexto: '📍 Estoy en el local' });
    $('#ubicarGuardar').addEventListener('click', async () => {
      if (!ubicador?.movido()) { $('#ubicarErr').textContent = 'Mueve el mapa hasta el local'; return; }
      const c = ubicador.valor();
      try {
        await api(`/api/admin/puestos/${u.dataset.ubicar}/ubicacion`, { method: 'PUT', body: { lat: Number(c.lat.toFixed(6)), lng: Number(c.lng.toFixed(6)) } });
        toast('Ubicación guardada'); abrirFicha(u.dataset.uid);
      } catch (err) { $('#ubicarErr').textContent = err.message; }
    });
    return;
  }
  const b = e.target.closest('[data-subir-img]'); if (!b) return;
  const inp = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
  inp.addEventListener('change', async () => {
    const f = inp.files?.[0]; if (!f) return;
    try {
      const blob = await (await fetch(await reducirFoto(f, b.dataset.subirImg === 'logo' ? 500 : 1400))).blob();
      const r = await fetch(`/api/admin/puestos/${b.dataset.puesto}/imagen/${b.dataset.subirImg}`, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo subir');
      toast(b.dataset.subirImg === 'logo' ? 'Logo subido' : 'Portada subida'); abrirFicha(b.dataset.uid);
    } catch (err) { toast(err.message); }
  });
  inp.click();
});
$('#ficha').addEventListener('click', (e) => { if (e.target === $('#ficha')) $('#ficha').close(); });
document.addEventListener('click', (e) => { const b = e.target.closest('[data-ficha]'); if (b) { e.preventDefault(); abrirFicha(b.dataset.ficha); } });

/* ---------- visor de fotos: INE, selfie y foto de perfil juntas; comprobantes en grande ---------- */
document.querySelector('.app').addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="/img/a/"],a[href^="/img/r/"]'); if (!a) return;
  e.preventDefault();
  const caja = a.closest('.orden') || a.parentElement;
  const fotos = [...caja.querySelectorAll('a[href^="/img/a/"],a[href^="/img/r/"]')];
  const nombre = (lbl) => (lbl || '').replace(/^Ver /, '').replace(/ de .*$/, '');
  $('#visorTit').textContent = caja.querySelector('.top b')?.textContent || 'Foto';
  $('#visorFotos').innerHTML = fotos.map((f) => `<figure><img src="${esc(f.getAttribute('href'))}" alt="${esc(f.getAttribute('aria-label') || 'Foto')}"><figcaption>${esc(f.querySelector('span')?.textContent || (f.getAttribute('href').startsWith('/img/r/') ? 'Foto de perfil' : nombre(f.getAttribute('aria-label'))))}</figcaption></figure>`).join('');
  $('#visor').showModal();
});
$('#visorCerrar').addEventListener('click', () => $('#visor').close());
$('#visor').addEventListener('click', (e) => { if (e.target === $('#visor')) $('#visor').close(); });

/* ---------- usuarios ---------- */
const ROL = { admin: 'Admin', vendedor: 'Vendedor', repartidor: 'Repartidor' };
const opcionesPuesto = (sel) => `<option value="">Repartidor de Mandi (para todos)</option>`
  + puestos.map((p) => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>Mandadito de ${esc(p.nombre)}</option>`).join('');
const pintarSelPuesto = () => {
  $('#uPuesto').innerHTML = opcionesPuesto(null);
  $('#uPuestoCaja').classList.toggle('oculto', $('#uRol').value !== 'repartidor');
};
$('#uRol').addEventListener('change', pintarSelPuesto);
$('#usuarios').addEventListener('change', async (e) => {
  const s = e.target.closest('[data-liga]'); if (!s) return;
  try {
    await api(`/api/admin/usuarios/${s.dataset.liga}`, { method: 'PATCH', body: { puesto_id: s.value ? Number(s.value) : null } });
    toast(s.value ? 'Ahora es mandadito de ese puesto' : 'Ahora es repartidor de Mandi'); await cargarUsuarios();
  } catch (err) { toast(err.message); }
});

const VEH = { moto: 'Moto', bici: 'Bici', auto: 'Auto', pie: 'A pie' };
const CAT = Object.fromEntries(CATEGORIAS.filter((c) => c[0]).map((c) => [c[0], c[1]]));
const docFotos = (u) => `<div class="doc-fotos">${u.ine_foto_id ? `<a href="/img/a/${u.ine_foto_id}" target="_blank" rel="noopener" style="background-image:url(/img/a/${u.ine_foto_id})" aria-label="Ver INE de ${esc(u.nombre)}"><span>INE</span></a>` : ''}${u.selfie_ine_id ? `<a href="/img/a/${u.selfie_ine_id}" target="_blank" rel="noopener" style="background-image:url(/img/a/${u.selfie_ine_id})" aria-label="Ver selfie con INE de ${esc(u.nombre)}"><span>Selfie con INE</span></a>` : ''}</div>`;
const sinVerificar = (u) => u.estado === 'aprobado' && !u.verificado_at && ['vendedor', 'repartidor'].includes(u.rol);
const solHtml = { pend: '', ine: '' };
function pintarSolicitudes() {
  const pend = usuarios.filter((u) => u.estado === 'pendiente');
  const verif = usuarios.filter((u) => sinVerificar(u) && u.ine_foto_id && u.selfie_ine_id);
  const n = pend.length + verif.length;
  $('#nSolNav').innerHTML = n ? `<span class="num">${n}</span>` : '';
  solHtml.pend = pend.length ? `<div class="sec"><h2>Registros por validar</h2><span class="m">${pend.length}</span></div>`
    + pend.map((u) => `<article class="orden">
      <div class="top"><span style="display:flex;gap:10px;align-items:center">${u.foto_id ? `<a href="/img/r/${u.foto_id}" target="_blank" rel="noopener" class="cara sm" style="background-image:url(/img/r/${u.foto_id})" aria-label="Ver foto de ${esc(u.nombre)}"></a>` : ''}<b>${esc(u.rol === 'vendedor' ? (u.mi_puesto || u.nombre) : u.nombre)}</b></span><span class="chip warn">${u.rol === 'vendedor' ? 'Puesto nuevo' : 'Repartidor nuevo'}</span></div>
      <div class="cuerpo"><p class="m">
        ${u.rol === 'vendedor'
          ? `Dueño: <b>${esc(u.nombre)}</b> · ${esc(u.telefono)}<br>${esc(CAT[u.mi_puesto_categoria] || '')} · ${esc(u.mi_puesto_direccion || '')}${u.mi_puesto_horario ? ' · ' + esc(u.mi_puesto_horario) : ''}<br>Link: /${esc(u.mi_puesto_slug || '')} · ${u.mi_puesto_lat != null ? `<a href="https://www.google.com/maps?q=${u.mi_puesto_lat},${u.mi_puesto_lng}" target="_blank" rel="noopener">Ver en el mapa</a>` : '<b style="color:#b54708">sin ubicación en el mapa</b>'}`
          : `${esc(u.telefono)} · ${esc(VEH[u.vehiculo] || '')}${u.localidad ? ` · ${esc(u.localidad)}` : ''}<br>${u.puesto_solicitado_nombre ? `Mandadito de <b>${esc(u.puesto_solicitado_nombre)}</b>` : 'Repartidor de Mandi (para todos)'}`}
        <br>Se registró ${new Date(u.registrado || u.creado).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p>
        ${u.ine_foto_id && u.selfie_ine_id ? `${docFotos(u)}<p class="m" style="margin-top:8px">Mandó su INE: revisa que coincida con la selfie${u.rol === 'repartidor' ? ' y con su foto de perfil' : ''}. Al aprobar queda verificado y las fotos se borran.</p>`
          : `<p class="m" style="margin-top:8px">🪪 La INE se la pedimos en su panel al llegar a 8 entregas.${u.rol === 'repartidor' ? ' Para su viaje 10 (el del bono) ya tiene que estar verificado.' : ''}</p>`}</div>
      <div class="acciones"><a class="btn out redondo" style="flex:none" href="https://wa.me/52${esc(u.telefono)}" target="_blank" rel="noopener" aria-label="WhatsApp">${ic('chat', 20)}</a>
        <button class="out" data-sol="${u.id}" data-acc="rechazar">Rechazar</button><button class="ok" data-sol="${u.id}" data-acc="aprobar">Aprobar</button></div>
    </article>`).join('') : '';
  solHtml.ine = verif.length ? `<div class="sec"><h2>INE por revisar</h2><span class="m">${verif.length}</span></div>`
    + verif.map((u) => `<article class="orden">
      <div class="top"><span style="display:flex;gap:10px;align-items:center">${u.foto_id ? `<a href="/img/r/${u.foto_id}" target="_blank" rel="noopener" class="cara sm" style="background-image:url(/img/r/${u.foto_id})" aria-label="Ver foto de ${esc(u.nombre)}"></a>` : ''}<b>${esc(u.rol === 'vendedor' ? (u.mi_puesto || u.nombre) : u.nombre)}</b></span><span class="chip warn">${u.rol === 'vendedor' ? 'Puesto' : 'Repartidor'}</span></div>
      <div class="cuerpo"><p class="m">${esc(u.nombre)} · ${esc(u.telefono)}</p>${docFotos(u)}
        <p class="m" style="margin-top:8px">Revisa que el nombre y la cara coincidan${u.rol === 'repartidor' ? ' con la selfie y con su foto de perfil' : ' con la selfie'}. Las fotos se borran al decidir.</p></div>
      <div class="acciones"><a class="btn out redondo" style="flex:none" href="https://wa.me/52${esc(u.telefono)}" target="_blank" rel="noopener" aria-label="WhatsApp">${ic('chat', 20)}</a>
        <button class="out" data-ver="${u.id}" data-acc="repetir">No se ven bien</button><button class="ok" data-ver="${u.id}" data-acc="verificar">Verificar</button></div>
    </article>`).join('') : '';
}
const verificar = async (b) => {
  if (b.dataset.acc === 'persona' && !(await confirmar({ titulo: '¿Lo viste en persona?', texto: 'Confirma que revisaste su INE de frente. Su cuenta queda verificada.', si: 'Sí, lo verifiqué' }))) return;
  b.disabled = true;
  try {
    await api(`/api/admin/usuarios/${b.dataset.ver}/verificacion/${b.dataset.acc}`, { method: 'POST', body: {} });
    toast(b.dataset.acc === 'repetir' ? 'Le pedimos que tome las fotos otra vez' : 'Cuenta verificada');
    await cargarUsuarios();
  } catch (err) { toast(err.message); b.disabled = false; }
};
$('#solicitudesCaja').addEventListener('click', async (e) => {
  const v = e.target.closest('[data-ver]'); if (v) { verificar(v); return; }
  const b = e.target.closest('[data-sol]'); if (!b) return;
  if (b.dataset.acc === 'rechazar' && !(await confirmar({ titulo: '¿Rechazar este registro?', texto: 'No podrá entrar a Mandi con ese teléfono.', si: 'Sí, rechazar', peligro: true }))) return;
  b.disabled = true;
  try {
    await api(`/api/admin/usuarios/${b.dataset.sol}/${b.dataset.acc}`, { method: 'POST' });
    toast(b.dataset.acc === 'aprobar' ? 'Aprobado. Avísale por WhatsApp que ya puede entrar.' : 'Registro rechazado');
    await Promise.all([cargarUsuarios(), cargarPuestos(), cargarSaldos()]);
  } catch (err) { toast(err.message); b.disabled = false; }
});

/** Clientes pausados por no recibir un pedido (puesto: "No vino"; repartidor: "No encuentro al cliente"). */
async function cargarBloqueados() {
  const { clientes } = await api('/api/admin/clientes/bloqueados');
  $('#bloqueadosCaja').innerHTML = clientes.length ? `<div class="sec"><h2>Clientes pausados</h2><span class="chip warn">${clientes.length}</span></div>
    <div class="lista-card">${clientes.map((c) => `<div class="item">
      <span class="txt"><b>${esc(c.nombre)}</b> · <span class="m">${esc(c.telefono)}</span><br><span class="m">${esc(c.bloqueo_motivo || '')}</span></span>
      <a class="btn out sm" href="https://wa.me/52${esc(c.telefono)}" target="_blank" rel="noopener" aria-label="WhatsApp de ${esc(c.nombre)}">${ic('chat', 16)}</a>
      <button class="out sm" type="button" data-desbloquear="${c.id}">Desbloquear</button></div>`).join('')}</div>` : '';
}
$('#bloqueadosCaja').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-desbloquear]'); if (!b) return;
  b.disabled = true;
  try { await api(`/api/admin/clientes/${b.dataset.desbloquear}/desbloquear`, { method: 'POST' }); toast('Cliente desbloqueado'); await cargarBloqueados(); }
  catch (err) { toast(err.message); b.disabled = false; }
});

/* ---------- Usuarios: filtros + filas limpias ---------- */
let filtroU = null, enLineaIds = new Set();
async function cargarEnLinea() { try { enLineaIds = new Set(((await api('/api/admin/en-vivo')).en_linea || []).map((u) => u.id)); } catch { /* */ } if (!$('#tUsuarios').classList.contains('oculto')) pintarU(); }
setInterval(() => { if (!$('#tUsuarios').classList.contains('oculto')) cargarEnLinea(); }, 30000);
const FILTROS = [
  ['pend', 'Por aprobar', (u) => u.estado === 'pendiente'],
  ['ine', 'INE por revisar', (u) => sinVerificar(u) && u.ine_foto_id && u.selfie_ine_id],
  ['rep', 'Repartidores', (u) => u.rol === 'repartidor' && u.estado === 'aprobado' && u.activo],
  ['pue', 'Puestos', (u) => u.rol === 'vendedor' && u.estado === 'aprobado' && u.activo],
  ['lin', 'En línea', (u) => enLineaIds.has(u.id)],
  ['blo', 'Bloqueados', (u) => !u.activo || u.estado === 'rechazado'],
  ['adm', 'Admin', (u) => u.rol === 'admin'],
];
function filaUsuario(u) {
  const estado = !u.activo ? '<span class="chip no">bloqueado</span>' : u.estado === 'rechazado' ? '<span class="chip no">rechazado</span>'
    : sinVerificar(u) ? `<span class="chip warn">${u.ine_foto_id ? 'INE por revisar' : 'sin INE'}</span>` : (u.rol === 'admin' ? '' : '<span class="chip ok">verificado</span>');
  const sub = [u.rol === 'vendedor' ? (u.mi_puesto ? esc(u.mi_puesto) : 'Puesto') : ROL[u.rol] + (u.puesto_nombre ? ` de ${esc(u.puesto_nombre)}` : ''),
    esc(u.telefono), u.localidad ? esc(u.localidad) : (u.rol === 'repartidor' ? '<b style="color:#b54708">sin localidad</b>' : ''),
    u.rol === 'repartidor' && !u.foto_id ? '<b style="color:#b54708">sin foto</b>' : ''].filter(Boolean).join(' · ');
  const menu = [
    `<button type="button" class="ghost sm" data-ficha="${u.id}">Ver ficha</button>`,
    sinVerificar(u) ? `<button type="button" class="ghost sm" data-ver="${u.id}" data-acc="persona">Lo vi en persona</button>` : '',
    u.rol === 'repartidor' && u.foto_id ? `<button type="button" class="ghost sm" data-quitar-foto="${u.id}">Quitar foto</button>` : '',
    u.rol === 'repartidor' ? `<select class="sm" data-liga="${u.id}" aria-label="Puesto de ${esc(u.nombre)}">${opcionesPuesto(u.puesto_id)}</select>` : '',
    `<button type="button" class="ghost sm" data-pin="${u.id}">Cambiar PIN</button>`,
    u.rol !== 'admin' ? `<button type="button" class="ghost sm" data-u="${u.id}">${u.activo ? 'Bloquear' : 'Desbloquear'}</button>` : '',
    u.rol !== 'admin' ? `<button type="button" class="ghost sm" data-borrar="${u.id}" style="color:#b42318">Eliminar</button>` : '',
  ].join('');
  return `<div class="item" data-busca="${esc((u.nombre + ' ' + u.telefono + ' ' + (u.mi_puesto || '') + ' ' + (u.localidad || '')).toLowerCase())}">
    ${u.foto_id ? `<a href="/img/r/${u.foto_id}" target="_blank" rel="noopener" class="cara sm" style="background-image:url(/img/r/${u.foto_id})" aria-label="Ver foto de ${esc(u.nombre)}"></a>`
      : `<span class="avatar" style="background:${u.rol === 'vendedor' ? 'var(--brand)' : u.rol === 'repartidor' ? '#1f6f8a' : 'var(--ink)'};width:42px;height:42px">${esc((u.nombre.trim()[0] || '?').toUpperCase())}</span>`}
    <span class="txt">${enLineaIds.has(u.id) ? '<span class="dot-vivo" title="En la app ahora"></span> ' : ''}<button type="button" class="btn-ficha" data-ficha="${u.id}">${esc(u.nombre)}</button> ${estado}
      ${u.rol === 'repartidor' && estrellas(u.calif) ? ` <span class="estrella-txt">${estrellas(u.calif)}</span>` : ''}<br><span class="m">${sub}</span></span>
    <details class="menu-u"><summary aria-label="Más opciones de ${esc(u.nombre)}">⋯</summary><div>${menu}</div></details></div>`;
}
function pintarU() {
  const cuenta = Object.fromEntries(FILTROS.map(([k, , f]) => [k, usuarios.filter(f).length]));
  if (!filtroU) filtroU = cuenta.pend ? 'pend' : cuenta.ine ? 'ine' : 'rep';
  $('#filtrosU').innerHTML = FILTROS.filter(([k]) => k !== 'adm' || cuenta.adm > 1).map(([k, t]) => `<button type="button" class="sm" data-fu="${k}" aria-pressed="${k === filtroU}">${t}${cuenta[k] ? `<span class="cnt">${cuenta[k]}</span>` : ''}</button>`).join('');
  const q = $('#buscaU').value.trim().toLowerCase();
  const enSol = filtroU === 'pend' || filtroU === 'ine';
  $('#solicitudesCaja').innerHTML = q ? '' : (filtroU === 'pend' ? solHtml.pend || '<div class="vacio"><p>No hay registros por aprobar 👍</p></div>' : filtroU === 'ine' ? solHtml.ine || '<div class="vacio"><p>No hay INE por revisar 👍</p></div>' : '');
  $('#bloqueadosCaja').classList.toggle('oculto', filtroU !== 'blo' || !!q);
  const f = FILTROS.find(([k]) => k === filtroU)[2];
  const lista = q ? usuarios.filter((u) => (u.nombre + ' ' + u.telefono + ' ' + (u.mi_puesto || '') + ' ' + (u.localidad || '')).toLowerCase().includes(q))
    : (enSol ? [] : usuarios.filter(f));
  $('#usuarios').innerHTML = lista.map(filaUsuario).join('') || (enSol && !q ? '' : '<div class="vacio"><p>Nadie aquí</p></div>');
  $('#usuarios').classList.toggle('oculto', !lista.length && enSol && !q);
}
$('#filtrosU').addEventListener('click', (e) => { const b = e.target.closest('[data-fu]'); if (!b) return; filtroU = b.dataset.fu; $('#buscaU').value = ''; pintarU(); });
$('#buscaU').addEventListener('input', () => pintarU());
document.addEventListener('click', (e) => { document.querySelectorAll('.menu-u[open]').forEach((m) => { if (!m.contains(e.target)) m.open = false; }); });

async function cargarUsuarios() {
  ({ usuarios } = await api('/api/admin/usuarios'));
  cargarEnLinea();
  pintarSolicitudes();
  cargarBloqueados().catch(() => {});
  pintarU();
  $('#puVendedor').innerHTML = usuarios.filter((u) => u.rol === 'vendedor' && u.activo)
    .map((u) => `<option value="${u.id}">${esc(u.nombre)} · ${esc(u.telefono)}</option>`).join('') || '<option value="">Primero crea un vendedor</option>';
}
$('#usuarios').addEventListener('click', async (e) => {
  const v = e.target.closest('[data-ver]'); if (v) { verificar(v); return; }
  const del = e.target.closest('[data-borrar]');
  if (del) {
    const u = usuarios.find((x) => x.id === Number(del.dataset.borrar));
    if (!(await confirmar({ titulo: `¿Eliminar a ${u?.nombre || 'esta cuenta'}?`, texto: 'Se borra la cuenta, su puesto, su menú y sus fotos. No se puede deshacer. Solo funciona si nunca tuvo pedidos ni recargas.', si: 'Sí, eliminar' }))) return;
    del.disabled = true;
    try { await api(`/api/admin/usuarios/${del.dataset.borrar}`, { method: 'DELETE' }); toast('Cuenta eliminada'); await cargarUsuarios(); }
    catch (err) { toast(err.message); del.disabled = false; }
    return;
  }
  const pb = e.target.closest('[data-pin]');
  if (pb) {
    const u = usuarios.find((x) => x.id === Number(pb.dataset.pin));
    const pin = (prompt(`Nuevo PIN para ${u?.nombre || 'esta cuenta'} (4 a 6 números):`) || '').trim();
    if (!pin) return;
    if (!/^\d{4,6}$/.test(pin)) { toast('El PIN debe ser de 4 a 6 números'); return; }
    try { await api(`/api/admin/usuarios/${pb.dataset.pin}`, { method: 'PATCH', body: { pin } }); toast(`Listo. Pásale su nuevo PIN: ${pin}`); }
    catch (err) { toast(err.message); }
    return;
  }
  const q = e.target.closest('[data-quitar-foto]');
  if (q) {
    if (!(await confirmar({ titulo: '¿Quitar su foto?', texto: 'No podrá tomar mandaditos hasta que suba otra desde su app.', si: 'Sí, quitar', peligro: true }))) return;
    try { await api(`/api/admin/usuarios/${q.dataset.quitarFoto}/foto`, { method: 'DELETE' }); toast('Foto quitada'); await cargarUsuarios(); }
    catch (err) { toast(err.message); }
    return;
  }
  const b = e.target.closest('[data-u]'); if (!b) return;
  const u = usuarios.find((x) => x.id === Number(b.dataset.u));
  try { await api(`/api/admin/usuarios/${u.id}`, { method: 'PATCH', body: { activo: !u.activo } }); await cargarUsuarios(); }
  catch (err) { toast(err.message); }
});
$('#fUsuario').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#uErr').textContent = '';
  try {
    const rol = $('#uRol').value, liga = rol === 'repartidor' && $('#uPuesto').value ? Number($('#uPuesto').value) : null;
    await api('/api/admin/usuarios', { method: 'POST', body: { rol, nombre: $('#uNombre').value.trim(), telefono: $('#uTel').value, pin: $('#uPin').value, puesto_id: liga } });
    e.target.reset(); pintarSelPuesto(); toast('Usuario creado'); await cargarUsuarios(); cargarSaldos().catch(() => {});
  } catch (err) { $('#uErr').textContent = err.message; }
});

/* ---------- puestos ---------- */
async function cargarPuestos() {
  ({ puestos } = await api('/api/admin/puestos'));
  if (usuarios.length) cargarUsuarios().then(pintarSelPuesto).catch(() => {});
  const FILTROS_P = { todos: () => true, propia: (p) => p.lleva_domicilio && p.entrega_propia, cerrados: (p) => !p.abierto_hoy, sinprod: (p) => !p.productos.length, sinmapa: (p) => p.lat == null && !p.ambulante };
  const n = (k) => puestos.filter(FILTROS_P[k]).length;
  $('#filtrosP').innerHTML = [['todos', 'Todos'], ['propia', '⚠️ Él entrega'], ['cerrados', 'Cerrados'], ['sinprod', 'Sin productos'], ['sinmapa', 'Sin mapa']]
    .map(([k, t]) => `<button type="button" data-filtro-p="${k}" aria-pressed="${filtroP === k}">${t} ${n(k)}</button>`).join('');
  const chipC = (t, tipo) => `<span class="chip ${tipo}">${t}</span>`;
  const config = (p) => {
    const fotos = p.productos.filter((x) => x.foto_id).length;
    return `<div class="config-p">${chipC(p.abierto_hoy ? 'Abierto' : 'Cerrado', p.abierto_hoy ? 'ok' : 'no')}
      ${chipC(!p.lleva_domicilio ? '🛍️ Solo recoger' : p.entrega_propia ? `⚠️ Él entrega · ${Number(p.envio_propio) ? dinero(p.envio_propio) : 'gratis'}` : '🛵 Mandi entrega', p.lleva_domicilio && p.entrega_propia ? 'warn' : '')}
      ${chipC(p.pago_cuenta ? 'Transferencia ✓' : 'Sin transferencia', '')}${chipC(`${p.productos.length} productos · ${fotos} fotos`, p.productos.length ? '' : 'no')}
      ${chipC(p.lat != null ? 'Mapa ✓' : 'Sin mapa', p.lat != null ? 'ok' : 'no')}</div>
      ${p.lleva_domicilio && p.entrega_propia ? `<button type="button" class="pri sm" data-pasar-mandi="${p.id}" style="margin-top:8px">Pasar a "Mandi entrega"</button>` : ''}
      <button type="button" class="out sm" data-entrar="${p.usuario_id}" data-nom="${esc(p.nombre)}" style="margin-top:8px">👁️ Entrar como este negocio</button>`;
  };
  $('#puestos').innerHTML = puestos.filter(FILTROS_P[filtroP]).map((p) => `<article class="orden ${p.lleva_domicilio && p.entrega_propia ? 'alerta-p' : ''}">
    <div class="top"><span style="display:flex;gap:10px;align-items:center"><span class="avatar" style="background:${esc(p.color)};border-radius:12px;width:40px;height:40px;font-size:.9rem">${esc(iniciales(p.nombre))}</span><b>${esc(p.nombre)}</b></span>
      <a class="chip dark" href="/${esc(p.slug)}" target="_blank" rel="noopener">/${esc(p.slug)}</a></div>
    <div class="cuerpo">${config(p)}<p class="m">${estrellas(p.calif) ? `<span class="estrella-txt">${estrellas(p.calif)}</span> · ` : ''}${esc(p.vendedor_nombre)} · ${esc(p.categoria)} · ${esc(p.horario || 'sin horario')}${p.lat == null ? ' · sin coordenadas' : ''}</p>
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
let filtroP = 'todos';
$('#filtrosP').addEventListener('click', (e) => {
  const b = e.target.closest('[data-filtro-p]'); if (!b) return;
  filtroP = b.dataset.filtroP; cargarPuestos().catch((err) => toast(err.message));
});
$('#puestos').addEventListener('click', async (e) => {
  const pm = e.target.closest('[data-pasar-mandi]');
  if (pm) {
    if (!(await confirmar({ titulo: '¿Que lo entreguen los repartidores de Mandi?', texto: 'El cliente pagará el envío y el negocio recibirá su dinero completo.', si: 'Sí, pasar a Mandi', no: 'Regresar' }))) return;
    try { await api(`/api/admin/puestos/${pm.dataset.pasarMandi}`, { method: 'PATCH', body: { entrega_propia: false } }); toast('Listo: ahora entrega Mandi'); await cargarPuestos(); } catch (err) { toast(err.message); }
    return;
  }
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

/* ---------- saldos de repartidores ---------- */
let saldos = { repartidores: [], pendientes: [] }, ajustando = null;
async function cargarSaldos() {
  saldos = await api('/api/admin/saldos');
  const n = saldos.pendientes.length;
  $('#nPend').textContent = n ? `${n}` : '';
  $('#nPendNav').innerHTML = n ? `<span class="num">${n}</span>` : '';
  $('#pendientes').innerHTML = saldos.pendientes.map((m) => `<article class="orden">
    <div class="top"><b>${esc(m.nombre)} · ${dinero(m.monto)}</b><span class="chip warn">Por confirmar</span></div>
    <div class="cuerpo" style="display:flex;gap:12px;align-items:flex-start">${m.comprobante_id ? `<a class="comprobante-min" href="/img/a/${m.comprobante_id}" target="_blank" rel="noopener" style="background-image:url(/img/a/${m.comprobante_id})" aria-label="Ver comprobante de ${esc(m.nombre)}"></a>` : ''}<div><p class="m">${m.puesto_id ? 'Puesto · ' : ''}Concepto MANDI-${m.puesto_id ? 'P' + m.puesto_id : m.repartidor_id} · ${esc(m.telefono)}${m.referencia ? ` · folio ${esc(m.referencia)}` : ''}<br>${new Date(m.creado).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p>
      <p class="m">${m.comprobante_id ? 'Toca el comprobante para verlo grande y revisa en tu banco que llegó.' : 'Revisa en tu banco que llegó antes de confirmar.'}</p></div></div>
    <div class="acciones"><button class="out" data-rec="${m.id}" data-acc="rechazar">No llegó</button><button class="ok" data-rec="${m.id}" data-acc="confirmar">Confirmar ${dinero(m.monto)}</button></div>
  </article>`).join('') || `<div class="vacio" style="padding:18px">${ic('check', 32)}<p class="m">No hay recargas pendientes</p></div>`;
  $('#saldos').innerHTML = `<div class="lista-card">${saldos.repartidores.map((r) => `<div class="item" style="flex-wrap:wrap">
    <span class="txt"><b>${esc(r.nombre)}</b>${r.activo ? '' : ' <span class="chip no">bloqueado</span>'}<br><span class="m">${esc(r.telefono)} · cuotas cobradas ${dinero(r.cuotas)}</span></span>
    <b style="color:${r.saldo < 0 ? '#b42318' : 'inherit'}">${dinero(r.saldo)}</b>
    <button class="out sm" data-ajustar="r${r.id}">Ajustar</button>
    <button class="out sm" data-entrar="${r.id}" data-nom="${esc(r.nombre)}">👁️ Entrar como</button>
    ${ajustando === 'r' + r.id ? `<form data-ajuste="repartidor/${r.id}" style="flex-basis:100%;display:grid;grid-template-columns:1fr 2fr;gap:8px;margin-top:10px" novalidate>
      <input name="monto" type="number" inputmode="decimal" step="1" placeholder="+50 o -20" aria-label="Monto">
      <input name="nota" maxlength="120" placeholder="Motivo (ej. devolución)" aria-label="Motivo">
      <button class="pri" style="grid-column:1/-1">Guardar ajuste</button></form>` : ''}
  </div>`).join('') || '<p class="m" style="padding:14px">Aún no hay repartidores.</p>'}</div>`;
  $('#saldosPuestos').innerHTML = `<div class="lista-card">${saldos.puestos.map((p) => `<div class="item" style="flex-wrap:wrap">
    <span class="txt"><b>${esc(p.nombre)}</b><br><span class="m">${p.mandaditos ? `${p.mandaditos} mandadito${p.mandaditos > 1 ? 's' : ''} propio${p.mandaditos > 1 ? 's' : ''}` : 'Sin mandadito propio'} · cuotas ${dinero(p.cuotas)}</span></span>
    <b style="color:${p.saldo < 0 ? '#b42318' : 'inherit'}">${dinero(p.saldo)}</b>
    <button class="out sm" data-ajustar="p${p.id}">Ajustar</button>
    ${ajustando === 'p' + p.id ? formAjuste(`puesto/${p.id}`) : ''}
  </div>`).join('') || '<p class="m" style="padding:14px">Aún no hay puestos.</p>'}</div>`;
}
const formAjuste = (ruta) => `<form data-ajuste="${ruta}" style="flex-basis:100%;display:grid;grid-template-columns:1fr 2fr;gap:8px;margin-top:10px" novalidate>
      <input name="monto" type="number" inputmode="decimal" step="1" placeholder="+50 o -20" aria-label="Monto">
      <input name="nota" maxlength="120" placeholder="Motivo (ej. devolución)" aria-label="Motivo">
      <button class="pri" style="grid-column:1/-1">Guardar ajuste</button></form>`;
$('#tSaldos').addEventListener('click', async (e) => {
  const a = e.target.closest('[data-ajustar]');
  if (a) { ajustando = ajustando === a.dataset.ajustar ? null : a.dataset.ajustar; return cargarSaldos(); }
  const b = e.target.closest('[data-rec]'); if (!b) return;
  b.disabled = true;
  try { await api(`/api/admin/recargas/${b.dataset.rec}/${b.dataset.acc}`, { method: 'POST' }); toast(b.dataset.acc === 'confirmar' ? 'Recarga confirmada' : 'Recarga rechazada'); }
  catch (err) { toast(err.message); }
  await cargarSaldos();
});
$('#tSaldos').addEventListener('submit', async (e) => {
  const f = e.target.closest('[data-ajuste]'); if (!f) return;
  e.preventDefault();
  try {
    await api(`/api/admin/saldos/${f.dataset.ajuste}/ajuste`, { method: 'POST', body: { monto: Number(f.monto.value), nota: f.nota.value.trim() } });
    ajustando = null; toast('Ajuste guardado'); await cargarSaldos();
  } catch (err) { toast(err.message); }
});

iniciarNumeros();
try {
  const t = localStorage.getItem('admTab');
  if (t && t !== 'hoy') document.querySelector(`.nav [data-tab="${t}"]`)?.click();
} catch { /* */ }
try {
  await Promise.all([cargarResumen(), cargarPedidos(), cargarPuestos(), cargarSaldos(), cargarCalifBajas(), cargarNuevos()]);
  await cargarUsuarios(); pintarSelPuesto();     // después de los puestos, para poder ligar repartidores
} catch (e) { toast(e.message); }
if (window.io) {
  const s = window.io();
  s.on('connect', () => { s.emit('unirse', { tipo: 'hoy' }); s.emit('unirse', { tipo: 'admin' }); });
  s.on('saldo:recarga', () => { toast('Nueva recarga por confirmar'); cargarSaldos().catch(() => {}); });
  s.on('calificacion:baja', () => { toast('Llegó una calificación baja'); cargarCalifBajas().catch(() => {}); });
  s.on('pedido:nuevo', () => { cargarPedidos().catch(() => {}); toast('🔔 Entró un pedido nuevo'); });
  s.on('pedido:estado', () => cargarSeguimiento().catch(() => {}));
  s.on('pedido:reporte', ({ id }) => { toast(`Un cliente dice que no le llegó el pedido #${id}. Revísalo con el puesto.`); cargarPedidos().catch(() => {}); });
  s.on('registro:nuevo', () => { toast('Nuevo registro por validar'); cargarUsuarios().catch(() => {}); });
  s.on('puesto:cambio', () => { cargarPuestos().catch(() => {}); cargarResumen().catch(() => {}); });
}
setInterval(() => cargarPedidos().catch(() => {}), 30000);

/* "Entrar como": ver su panel tal cual (soporte). Lo que se haga ahí es real. */
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-entrar]'); if (!b) return;
  if (!(await confirmar({ titulo: `¿Entrar como ${b.dataset.nom}?`, texto: 'Verás su panel tal cual. Lo que cambies ahí es real: sus clientes lo ven.', si: 'Entrar' }))) return;
  try { const { ir } = await api(`/api/admin/entrar-como/${b.dataset.entrar}`, { method: 'POST' }); location.href = ir; } catch (err) { toast(err.message); }
});
