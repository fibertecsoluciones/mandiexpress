// Pestaña "Números" del panel de administración: en vivo, números del periodo, gráficas y tablas.
import { $, esc, api, dinero, toast, CATEGORIAS } from './comun.js';

const TZ = 'America/Mexico_City';
const hoyISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const mas = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fCorta = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fLarga = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const num = (n) => Number(n || 0).toLocaleString('es-MX');
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const CAT = { ...Object.fromEntries(CATEGORIAS.filter((c) => c[0]).map((c) => [c[0], c[1]])), mandadito: 'Mandaditos' };
const MOTIVO = { rechazado: 'El puesto lo rechazó', cliente: 'El cliente lo canceló', no_se_presento: 'El cliente no estaba o no fue', otro: 'Otro motivo' };
const PAGINA = { puesto: 'Páginas de los puestos', inicio: 'Página de inicio', seguimiento: 'Seguimiento de pedido', registro: 'Registro', mis_pedidos: 'Mis pedidos' };

let rango = { desde: mas(hoyISO(), -6), hasta: hoyISO() }, datos = null, cargando = false, vivoTimer = null;

/* ---------- en vivo ---------- */
async function cargarVivo() {
  try {
    const v = await api('/api/admin/en-vivo');
    const p = v.pedidos;
    $('#vivo').innerHTML = [
      [v.puestos.abiertos, 'Puestos abiertos', `de ${v.puestos.total}${v.puestos.pausados ? ` · ${v.puestos.pausados} en pausa` : ''}`],
      [v.repartidores_app, 'Repartidores con la app abierta', `${v.repartidores_ubicacion} mandaron ubicación (10 min)`],
      [v.en_curso, 'Pedidos en curso', [p.enviado && `${p.enviado} sin aceptar`, p.aceptado && `${p.aceptado} preparando`, p.listo && `${p.listo} listos`, p.en_camino && `${p.en_camino} en camino`].filter(Boolean).join(' · ') || 'ninguno'],
      [p.enviado || 0, 'Esperando al puesto', 'pedidos que aún no aceptan'],
      [v.visitantes_30min, 'Visitantes', 'en los últimos 30 minutos'],
    ].map(([n, t, s]) => `<div><b>${num(n)}</b><span>${t}</span><small>${esc(s)}</small></div>`).join('');
    const L = v.en_linea || [];
    $('#vivoLista').innerHTML = L.length ? '<span class="m" style="align-self:center">En la app ahora:</span>' + L.map((u) => `<button type="button" class="chip btn-ficha" data-ficha="${u.id}"><span class="dot-vivo"></span>${esc(u.rol === 'vendedor' ? (u.puesto || u.nombre) : u.nombre)} · ${u.rol === 'vendedor' ? 'puesto' : 'repartidor'}</button>`).join('')
      : '<span class="m">Nadie de los puestos o repartidores tiene la app abierta ahorita.</span>';
    $('#vivoHora').textContent = 'Actualizado ' + new Date().toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
  } catch { /* se reintenta en 30 s */ }
}

/* ---------- números del periodo ---------- */
function delta(a, b, dinero_ = false) {
  if (!b && !a) return '';
  if (!b) return '<span class="delta">nuevo</span> vs. periodo anterior';
  const d = Math.round(((a - b) / b) * 100);
  return `<span class="delta">${d > 0 ? '▲ +' : d < 0 ? '▼ ' : ''}${d}%</span> vs. antes (${dinero_ ? dinero(b) : num(b)})`;
}
function pintarKpis() {
  const a = datos.ahora, b = datos.antes;
  const conv = pct(a.pedidos, a.visitantes), convAntes = pct(b.pedidos, b.visitantes);
  const tarjetas = [
    ['Pedidos', num(a.pedidos), `${num(a.entregados)} entregados · ${num(a.cancelados)} cancelados<br>${delta(a.pedidos, b.pedidos)}`],
    ['Vendido por los puestos', dinero(a.ventas), `entregado, sin envío<br>${delta(a.ventas, b.ventas, true)}`],
    ['Ticket promedio', dinero(Math.round(a.ticket)), `con envío · envíos ${dinero(a.envios)}<br>${delta(Math.round(a.ticket), Math.round(b.ticket), true)}`],
    ['Visitantes', num(a.visitantes), `${num(a.vistas)} páginas vistas<br>${delta(a.visitantes, b.visitantes)}`],
    ['Visitantes que piden', a.visitantes ? conv + '%' : '—', `pedidos por cada 100 visitantes<br>${a.visitantes && b.visitantes ? `antes ${convAntes}%` : ''}`],
    ['Clientes', num(a.clientes), `${num(a.clientes_nuevos)} nuevos · ${num(a.clientes_volvieron)} volvieron a pedir<br>${delta(a.clientes, b.clientes)}`],
    ['Cuotas cobradas', dinero(a.cuotas), `tu ingreso por servicio<br>${delta(a.cuotas, b.cuotas, true)}`],
    ['Recargas recibidas', dinero(a.recargas), 'confirmadas en el periodo'],
    ['Bonos regalados', dinero(a.bonos), 'bienvenida y meta de 10'],
    ['Registros nuevos', num(a.registros_puestos + a.registros_repartidores), `${num(a.registros_puestos)} puestos · ${num(a.registros_repartidores)} repartidores`],
  ];
  $('#kpis').innerHTML = tarjetas.map(([t, v, s]) => `<div class="kpi"><span>${t}</span><b>${v}</b><small>${s}</small></div>`).join('');
  const n = datos.dias;
  $('#periodoTxt').textContent = datos.desde === datos.hasta ? `${fLarga(datos.desde)} · comparado con el día anterior`
    : `Del ${fCorta(datos.desde)} al ${fCorta(datos.hasta)} (${n} días) · comparado con los ${n} días anteriores`;
}

/* ---------- gráficas de barras (una sola serie, sin librerías) ---------- */
const tip = () => $('#tipGraf');
function barras(el, valores, { etiqueta, texto, cada }) {
  el._g = [valores, { etiqueta, texto, cada }];
  const W = Math.max(280, Math.round(el.clientWidth || 640)), H = W < 500 ? 200 : 230;
  cada = Math.max(cada, Math.ceil(valores.length / Math.floor((W - 52) / 46)));
  
  const L = 44, R = 8, T = 12, B = 26;
  const max = Math.max(...valores, 0);
  const tope = max <= 4 ? 4 : (() => { const p = 10 ** Math.floor(Math.log10(max)); const m = Math.ceil(max / p); return (m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; })();
  const n = valores.length, paso = (W - L - R) / n, ancho = Math.max(2, Math.min(34, n > 40 ? paso - 2 : paso * 0.7));
  const y = (v) => T + (H - T - B) * (1 - v / tope);
  const marcas = [0, tope / 2, tope];
  const fmt = (v) => (texto === 'dinero' ? (v >= 1000 ? '$' + (v / 1000).toLocaleString('es-MX', { maximumFractionDigits: 1 }) + 'k' : '$' + v) : num(v));
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(el.closest('.panel').querySelector('h2').textContent)}">`;
  svg += marcas.map((m) => `<line class="rejilla" x1="${L}" x2="${W - R}" y1="${y(m)}" y2="${y(m)}"/><text class="eje" x="${L - 8}" y="${y(m) + 4}" text-anchor="end">${fmt(m)}</text>`).join('');
  valores.forEach((v, i) => {
    const x = L + paso * i + (paso - ancho) / 2, h = Math.max(0, H - B - y(v));
    const r = Math.min(4, ancho / 2, h);
    // barra con las puntas de arriba redondeadas y la base recta, pegada al eje
    const d = h ? `M${x},${H - B}V${H - B - h + r}Q${x},${H - B - h} ${x + r},${H - B - h}H${x + ancho - r}Q${x + ancho},${H - B - h} ${x + ancho},${H - B - h + r}V${H - B}Z` : '';
    svg += `<g data-i="${i}"><rect class="hit" x="${L + paso * i}" y="${T}" width="${paso}" height="${H - T - B}"/>${h ? `<path class="barra" d="${d}"/>` : `<rect class="vacia" x="${x}" y="${H - B - 1}" width="${ancho}" height="1"/>`}</g>`;
    if (i % cada === 0) svg += `<text class="eje" x="${L + paso * i + paso / 2}" y="${H - 8}" text-anchor="middle">${esc(etiqueta(i, true))}</text>`;
  });
  el.innerHTML = svg + '</svg>';
  el.onmousemove = (e) => {
    const g = e.target.closest('g[data-i]');
    el.querySelectorAll('g.on').forEach((x) => x !== g && x.classList.remove('on'));
    if (!g) { tip().hidden = true; return; }
    g.classList.add('on');
    const i = Number(g.dataset.i), v = valores[i];
    tip().innerHTML = `${esc(etiqueta(i, false))}: <b>${texto === 'dinero' ? dinero(v) : num(v) + ' ' + texto}</b>`;
    const r = g.querySelector('.hit').getBoundingClientRect();
    tip().style.left = r.left + r.width / 2 + 'px';
    tip().style.top = Math.max(e.clientY, r.top + 20) + 'px';
    tip().hidden = false;
  };
  el.onmouseleave = () => { tip().hidden = true; el.querySelectorAll('g.on').forEach((x) => x.classList.remove('on')); };
}
function pintarGraficas() {
  const s = datos.serie, cada = Math.max(1, Math.ceil(s.length / 10));
  const porDia = (i, corto) => (corto ? fCorta(s[i].dia) : fLarga(s[i].dia));
  barras($('#gPedidos'), s.map((x) => x.pedidos), { etiqueta: porDia, texto: 'pedidos', cada });
  barras($('#gVentas'), s.map((x) => x.ventas), { etiqueta: porDia, texto: 'dinero', cada });
  barras($('#gVisitas'), s.map((x) => x.visitantes), { etiqueta: porDia, texto: 'visitantes', cada });
  const hora = (h) => (h === 0 ? '12am' : h < 12 ? h + 'am' : h === 12 ? '12pm' : h - 12 + 'pm');
  barras($('#gHoras'), datos.porHora, { etiqueta: (i, corto) => (corto ? hora(i) : `De ${hora(i)} a ${hora((i + 1) % 24)}`), texto: 'pedidos', cada: 3 });
}

/* ---------- tablas que se ordenan y se filtran ---------- */
const tablas = {};
function tabla(id, columnas, filas, buscador) {
  const t = tablas[id] || (tablas[id] = { orden: columnas.findIndex((c) => c.inicial), dir: -1 });
  t.columnas = columnas; t.filas = filas;
  const pintar = () => {
    const q = ($(buscador).value || '').trim().toLowerCase();
    const c = columnas[t.orden];
    const vis = filas.filter((f) => !q || columnas.some((k) => String(k.v(f) ?? '').toLowerCase().includes(q)))
      .sort((a, b) => { const x = c.v(a), y = c.v(b); return (x == null) - (y == null) || (typeof x === 'number' ? (x - y) : String(x).localeCompare(String(y), 'es')) * t.dir; });
    $(id).innerHTML = `<thead><tr>${columnas.map((k, i) => `<th class="${k.n ? 'n' : ''}" aria-sort="${i === t.orden ? (t.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-col="${i}">${k.t}</button></th>`).join('')}</tr></thead>
      <tbody>${vis.map((f) => `<tr>${columnas.map((k) => `<td class="${k.n ? 'n' : ''}">${k.html ? k.html(f) : esc(k.v(f) ?? '—')}</td>`).join('')}</tr>`).join('')
      || `<tr><td colspan="${columnas.length}" class="vacio">${q ? 'Nada coincide con la búsqueda' : 'Sin datos en este periodo'}</td></tr>`}</tbody>`;
  };
  if (!t.listo) {
    t.listo = true;
    $(id).addEventListener('click', (e) => {
      const b = e.target.closest('[data-col]'); if (!b) return;
      const i = Number(b.dataset.col);
      t.dir = i === t.orden ? -t.dir : (t.columnas[i].n ? -1 : 1); t.orden = i; t.pintar();
    });
    $(buscador).addEventListener('input', () => t.pintar());
  }
  t.pintar = pintar; pintar();
}
const estr = (n) => (n == null ? null : n);
function pintarTablas() {
  tabla('#tPuestosSt', [
    { t: 'Puesto', v: (p) => p.nombre, html: (p) => `${p.usuario_id ? `<button type="button" class="btn-ficha" data-ficha="${p.usuario_id}">${esc(p.nombre)}</button>` : `<b>${esc(p.nombre)}</b>`}${p.activo ? '' : ' <span class="chip no">oculto</span>'}` },
    { t: 'Categoría', v: (p) => CAT[p.categoria] || p.categoria },
    { t: 'Visitas', n: 1, v: (p) => p.visitas, html: (p) => num(p.visitas) },
    { t: 'Pedidos', n: 1, v: (p) => p.pedidos, html: (p) => num(p.pedidos) },
    { t: 'Visitas que piden', n: 1, v: (p) => (p.visitas ? Math.round((p.pedidos / p.visitas) * 100) : null), html: (p) => (p.visitas ? pct(p.pedidos, p.visitas) + '%' : '—') },
    { t: 'Entregados', n: 1, v: (p) => p.entregados, html: (p) => num(p.entregados) },
    { t: 'Vendido', n: 1, v: (p) => p.ventas, html: (p) => dinero(p.ventas), inicial: 1 },
    { t: 'Calificación', n: 1, v: (p) => estr(p.calif), html: (p) => (p.calif ? `★ ${p.calif}` : '—') },
  ], datos.puestos, '#buscaPuestosSt');
  const visto = (r) => (r.visto ? new Date(r.visto).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
  tabla('#tRepSt', [
    { t: 'Repartidor', v: (r) => r.nombre, html: (r) => `<button type="button" class="btn-ficha" data-ficha="${r.id}">${esc(r.nombre)}</button>${r.de_puesto ? ' <span class="chip">de un puesto</span>' : ''}${r.activo ? '' : ' <span class="chip no">bloqueado</span>'}` },
    { t: 'Viajes', n: 1, v: (r) => r.viajes, html: (r) => num(r.viajes), inicial: 1 },
    { t: 'Ganó', n: 1, v: (r) => r.ganado, html: (r) => dinero(r.ganado) },
    { t: 'Calificación', n: 1, v: (r) => estr(r.calif), html: (r) => (r.calif ? `★ ${r.calif}` : '—') },
    { t: 'Última ubicación', n: 1, v: (r) => (r.visto ? Date.parse(r.visto) : null), html: visto },
  ], datos.repartidores, '#buscaRepSt');
}
function lista(el, filas, vacio) {
  const max = Math.max(...filas.map((f) => f.n), 1);
  el.innerHTML = filas.map((f) => `<div class="prop"><span>${esc(f.t)}</span><b>${f.txt}</b><i style="--w:${Math.max(2, (f.n / max) * 100)}%"></i></div>`).join('')
    || `<p class="m">${vacio}</p>`;
}
function pintarListas() {
  const tc = datos.cancelaciones.reduce((s, x) => s + x.n, 0);
  lista($('#lCancel'), datos.cancelaciones.map((c) => ({ t: MOTIVO[c.motivo] || c.motivo, n: c.n, txt: `${num(c.n)} · ${pct(c.n, tc)}%` })), 'Ningún pedido cancelado. 👏');
  lista($('#lCats'), datos.categorias.map((c) => ({ t: CAT[c.categoria] || c.categoria, n: c.ventas, txt: `${dinero(c.ventas)} · ${num(c.pedidos)} ped.` })), 'Aún no hay ventas entregadas.');
  lista($('#lPaginas'), datos.paginas.map((p) => ({ t: PAGINA[p.pagina] || p.pagina, n: p.visitantes, txt: `${num(p.visitantes)} personas` })), 'Aún no hay visitas registradas.');
}

/* ---------- CSV ---------- */
function csv(id, nombre) {
  const t = tablas[id]; if (!t) return;
  const celda = (x) => { const s = String(x ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const txt = [t.columnas.map((c) => c.t), ...t.filas.map((f) => t.columnas.map((c) => c.v(f)))].map((r) => r.map(celda).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + txt], { type: 'text/csv;charset=utf-8' }));
  a.download = `mandi-${nombre}-${datos.desde}_a_${datos.hasta}.csv`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------- carga y filtros ---------- */
export async function cargarNumeros() {
  cargarVivo();
  clearInterval(vivoTimer); vivoTimer = setInterval(() => { if (!$('#tStats').classList.contains('oculto')) cargarVivo(); }, 30000);
  if (cargando) return; cargando = true;
  $('#fDesde').value = rango.desde; $('#fHasta').value = rango.hasta; $('#fHasta').max = hoyISO();
  try {
    datos = await api(`/api/admin/stats?desde=${rango.desde}&hasta=${rango.hasta}`);
    pintarKpis(); pintarGraficas(); pintarTablas(); pintarListas();
  } catch (e) { toast(e.message); } finally { cargando = false; }
}
function elegir(r) {
  const h = hoyISO();
  if (r === 'hoy') rango = { desde: h, hasta: h };
  else if (r === 'mes') rango = { desde: h.slice(0, 8) + '01', hasta: h };
  else rango = { desde: mas(h, -(Number(r) - 1)), hasta: h };
  for (const b of document.querySelectorAll('#rangos [data-rango]')) b.setAttribute('aria-pressed', b.dataset.rango === r);
  cargarNumeros();
}
let rz;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => document.querySelectorAll('.graf').forEach((g) => g._g && barras(g, ...g._g)), 150); });
export function iniciarNumeros() {
  $('#rangos').addEventListener('click', (e) => { const b = e.target.closest('[data-rango]'); if (b) elegir(b.dataset.rango); });
  const porFechas = () => {
    const d = $('#fDesde').value, h = $('#fHasta').value;
    if (!d || !h) return;
    if (d > h) { toast('La fecha inicial va antes que la final'); return; }
    rango = { desde: d, hasta: h };
    for (const b of document.querySelectorAll('#rangos [data-rango]')) b.setAttribute('aria-pressed', 'false');
    cargarNumeros();
  };
  $('#fDesde').addEventListener('change', porFechas); $('#fHasta').addEventListener('change', porFechas);
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-csv]'); if (!b || !datos) return;
    csv(b.dataset.csv === 'puestos' ? '#tPuestosSt' : '#tRepSt', b.dataset.csv);
  });
}
