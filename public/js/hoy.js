import { $, esc, api, dinero, conectar, iniciales, ic, CATEGORIAS, navCliente, esqueleto, invitarInstalar, estrellas , funciones } from './comun.js';

let cat = '', puestos = [], q = '';
const filtros = new Set();
const FILTRO = { rapido: (p) => p.lleva_domicilio && parseInt(p.eta, 10) <= 25, abierto: (p) => p.abierto_hoy && !p.pausado_hasta && !p.sin_saldo, domicilio: (p) => p.lleva_domicilio, nuevo: (p) => p.nuevo, transferencia: (p) => p.transferencia };
const ENVIO_TXT = (p) => (p.lleva_domicilio ? 'Envío a domicilio' : 'Solo para recoger');

$('#nav').innerHTML = navCliente('inicio');
$('#icBuscar').innerHTML = ic('search');
$('#icBici').innerHTML = ic('bike', 30);
$('#loc').innerHTML = `${ic('pin', 22)}<span>Cuichapa y Tlacuilolapan</span>`;
$('#buscarForm').addEventListener('submit', (e) => { e.preventDefault(); $('#q').blur(); $('#tituloLista').scrollIntoView({ behavior: 'smooth' }); });
/* Carrito arriba a la derecha: lleva al puesto donde dejaste cosas */
(() => {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i), m = /^carrito:([^:]+)$/.exec(k || ''); if (!m) continue;
      const n = Object.values(JSON.parse(localStorage.getItem(k)) || {}).reduce((a, b) => a + Number(b || 0), 0)
        + (JSON.parse(localStorage.getItem(k + ':op')) || []).reduce((a, b) => a + Number(b.c || 0), 0);
      if (n > 0) { Object.assign($('#carritoTop'), { href: '/' + m[1], innerHTML: `${ic('bag', 26)}<span class="num">${n}</span>` }); $('#carritoTop').classList.remove('oculto'); break; }
    }
  } catch { /* sin almacenamiento */ }
})();

function pintarCats() {
  $('#cats').innerHTML = CATEGORIAS.map(([k, l, i]) => `<button class="cat" data-cat="${k}" aria-pressed="${cat === k}"><span class="bola">${ic(i, 26)}</span>${l}</button>`).join('');
}

function coincide(p) {
  if (!q) return true;
  const t = q.toLowerCase();
  return p.nombre.toLowerCase().includes(t) || p.productos.some((x) => x.nombre.toLowerCase().includes(t));
}

/* Carrusel "Nuevos en Mandi": productos con foto de los puestos abiertos (los nuevos primero) */
function pintarDestacados() {
  const prods = puestos.filter((p) => p.abierto_hoy && !p.sin_saldo && !p.pausado_hasta)
    .sort((a, b) => b.nuevo - a.nuevo)
    .flatMap((p) => p.productos.filter((x) => x.foto_id).slice(0, 3).map((x) => ({ ...x, p })))
    .slice(0, 12);
  $('#destacados').innerHTML = prods.length && !q ? `<div class="sec"><h2>Nuevos en Mandi</h2></div>
    <p class="m" style="padding:0 16px">Lo más rico de los negocios de tu colonia</p>
    <div class="carrusel">${prods.map((x) => `<a class="dest" href="/${esc(x.p.slug)}">
      <span class="foto" style="background-image:url(/img/p/${x.foto_id})">
        ${x.p.logo_id ? `<span class="logo" style="background-image:url(/img/p/${x.p.logo_id})"></span>` : ''}
        <span class="mas-d" aria-hidden="true">${ic('plus', 20)}</span></span>
      ${x.p.nuevo ? '<span class="chip-dest">Nuevo en Mandi</span>' : ''}
      <b>${esc(x.nombre)}</b><span class="m">${esc(x.p.nombre)}</span><span class="precio">${dinero(x.precio)}</span></a>`).join('')}</div>` : '';
}

function pintar() {
  pintarDestacados();
  const lista = puestos.filter((p) => coincide(p) && [...filtros].every((f) => FILTRO[f](p)));
  const abiertos = lista.filter((p) => p.abierto_hoy).length;
  $('#tituloLista').textContent = q ? 'Resultados' : 'Abiertos ahora';
  $('#conteo').textContent = `${abiertos} abierto${abiertos === 1 ? '' : 's'}`;
  $('#banner').classList.toggle('oculto', !!q);
  $('#tiendas').innerHTML = lista.map((p) => {
    const foto = p.portada_id || p.foto_id;
    const est = p.sin_saldo && p.abierto_hoy ? ['No disponible', 'warn'] : p.pausado_hasta && p.abierto_hoy ? ['En pausa', 'warn'] : p.abierto_hoy ? ['Abierto', 'ok'] : ['Cerrado hoy', 'no'];
    return `<a class="fila-tienda ${p.abierto_hoy ? '' : 'cerrada'}" href="/${esc(p.slug)}">
      <span class="foto" style="background-color:${esc(p.color)}${foto ? `;background-image:url(/img/p/${foto})` : ''}">${foto ? '' : `<b>${esc(iniciales(p.nombre))}</b>`}
        ${p.logo_id && foto ? `<span class="logo" style="background-image:url(/img/p/${p.logo_id})"></span>` : ''}</span>
      <span class="datos">
        <b class="nom">${esc(p.nombre)}</b>
        <span class="ln">${estrellas(p.calif) ? `<span class="estrella-txt">${estrellas(p.calif)}</span> · ` : ''}${esc(p.productos.slice(0, 2).map((x) => x.nombre).join(' · ') || 'Sin productos por ahora')}</span>
        <span class="ln">${p.lleva_domicilio ? `${esc(p.eta || '25–35 min')} · <b class="envio">Envío a domicilio</b>` : '<b class="envio">Pasa a recoger</b>'}</span>
        <span class="tags">${p.promos ? `<span class="chip promo">🔥 ${p.promos} promo${p.promos > 1 ? 's' : ''}</span>` : ''}${p.nuevo ? '<span class="chip brand">Nuevo</span>' : ''}<span class="chip ${est[1]}">${est[0]}</span>${p.transferencia ? '<span class="chip">Transferencia</span>' : ''}</span>
      </span></a>`;
  }).join('') || `<div class="vacio">${ic('search', 40)}<p>${q ? `No encontramos "${esc(q)}"` : 'Aún no hay puestos en esta categoría'}</p></div>`;
}

async function cargar() {
  try {
    ({ puestos } = await api('/api/hoy' + (cat ? `?categoria=${cat}` : '')));
    pintar();
  } catch (e) {
    $('#tiendas').innerHTML = `<p class="err">${esc(e.message)}</p>`;
  }
}

$('#cats').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cat]'); if (!b) return;
  cat = b.dataset.cat; pintarCats(); cargar();
});
$('#filtros').addEventListener('click', (e) => {
  const b = e.target.closest('[data-filtro]'); if (!b) return;
  const f = b.dataset.filtro;
  if (filtros.has(f)) filtros.delete(f); else filtros.add(f);
  b.setAttribute('aria-pressed', filtros.has(f));
  pintar();
});
$('#q').addEventListener('input', (e) => { q = e.target.value.trim(); pintar(); });

/* Tarjeta fija de "tu pedido en curso" (como DiDi / Mercado Libre) */
const EN_CURSO = { enviado: 'Esperando confirmación', aceptado: 'Lo están preparando', listo: 'Ya está listo', en_camino: 'Va en camino a tu casa' };
async function pedidoEnCurso() {
  let mios = [];
  try { mios = (JSON.parse(localStorage.getItem('misPedidos')) || []).filter((p) => Date.now() - p.fecha < 864e5).slice(0, 3); } catch { /* */ }
  for (const p of mios) {
    const d = await api(`/api/seguimiento/${encodeURIComponent(p.token)}`).catch(() => null);
    const e = d?.pedido?.estado;
    if (e && EN_CURSO[e]) {
      $('#enCurso').innerHTML = `<a class="en-curso" href="/p/${esc(p.token)}"><span class="vivo" aria-hidden="true"></span>
        <span class="txt"><b>Tu pedido de ${esc(p.puesto)}</b><span class="m">${EN_CURSO[e]}${e === 'listo' && d.pedido.modo === 'recoger' ? ': pasa por él' : ''}</span></span>
        <span class="chip brand">Ver</span></a>`;
      return;
    }
  }
  $('#enCurso').innerHTML = '';
}

/* ¿Dónde anda el elotero? Vendedores en ruta ahora mismo */
async function cargarAmbulantes() {
  if (!(await funciones).ambulantes) return;
  try {
    const { ambulantes } = await api('/api/ambulantes');
    $('#ambCaja').innerHTML = `<a class="amb-banner" href="/cerca">${ambulantes.length ? '<span class="vivo" aria-hidden="true"></span>' : '🗺️'}
      <span><b>¿Dónde anda el elotero?</b><span class="m" style="display:block">${ambulantes.length
        ? `${ambulantes.length} vendedor${ambulantes.length > 1 ? 'es' : ''} en ruta ahora: ${esc(ambulantes.slice(0, 3).map((a) => a.nombre).join(', '))}. Llámalos a tu calle.`
        : 'Mira en el mapa quién anda vendiendo cerca y llámalo a tu calle.'}</span></span></a>`;
  } catch { /* sin banner */ }
}
/* Promos de hoy: precio especial con fechas de todos los negocios */
const hastaTxt = (h) => { const fin = new Date(new Date(h) - 1);
  return fin.toDateString() === new Date().toDateString() ? 'Solo hoy' : `Hasta el ${fin.getDate()} ${['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][fin.getMonth()]}`; };
async function cargarPromos() {
  try {
    const { productos } = await api('/api/promos');
    $('#promosCaja').innerHTML = productos.length ? `<div class="sec"><h2>🔥 Promos de hoy</h2><span class="m">En los negocios de tu pueblo</span></div>
      <div class="rescate-lista">${productos.map((x) => `<a class="rescate-card promo-card" href="/${esc(x.slug)}">
        <div class="foto" style="${x.foto_id ? `background-image:url(/img/p/${x.foto_id})` : `background-color:${esc(x.color)}`}">${x.foto_id ? '' : '🔥'}<span class="tag-promo">${hastaTxt(x.promo_hasta)}</span></div>
        <div class="t"><span class="m">${esc(x.puesto)}</span><b>${esc(x.nombre)}</b>
        <s class="m">${dinero(x.precio)}</s> <b style="display:inline;color:var(--brand)">${dinero(x.promo_precio)}${x.unidad === 'kg' ? ' /kg' : ''}</b></div></a>`).join('')}</div>` : '';
  } catch { /* sin sección */ }
}
/* Rescate de cierre: lo que sobró hoy, más barato */
async function cargarRescate() {
  try {
    const { productos } = await api('/api/rescate');
    $('#rescateCaja').innerHTML = productos.length ? `<div class="sec"><h2>🌙 Rescate de cierre</h2><span class="m">Lo que sobró hoy, más barato</span></div>
      <div class="rescate-lista">${productos.map((x) => `<a class="rescate-card" href="/${esc(x.slug)}">
        <div class="foto" style="${x.foto_id ? `background-image:url(/img/p/${x.foto_id})` : `background-color:${esc(x.color)}`}">${x.foto_id ? '' : '🌙'}</div>
        <div class="t"><b>${esc(x.nombre)}</b><span class="m">${esc(x.puesto)}</span><br>
        <s class="m">${dinero(x.precio)}</s> <b style="display:inline;color:var(--brand)">${dinero(x.oferta_precio)}</b>
        ${x.existencias != null ? `<br><span class="m quedan">Quedan ${Number(x.existencias)}</span>` : ''}</div></a>`).join('')}</div>` : '';
  } catch { /* sin sección */ }
}

$('#tiendas').innerHTML = esqueleto(3, 'tienda');
cargarAmbulantes(); cargarPromos(); cargarRescate();
setInterval(() => { cargarAmbulantes(); cargarPromos(); cargarRescate(); }, 60000);
pintarCats();
cargar();
pedidoEnCurso();
setInterval(pedidoEnCurso, 30000);
let espera = null;
const pronto = (fn) => { clearTimeout(espera); espera = setTimeout(fn, 1500); };
conectar({ tipo: 'hoy' }, {
  'puesto:cambio': () => { cargar(); cargarRescate(); },
  'ambulante:fin': () => pronto(cargarAmbulantes),
});

// Quien ya pidió alguna vez ve la invitación a agregar Mandi a su pantalla de inicio
try { if ((JSON.parse(localStorage.getItem('misPedidos')) || []).length) setTimeout(() => invitarInstalar($('#instalar')), 1500); } catch { /* */ }
