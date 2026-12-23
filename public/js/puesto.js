import { $, esc, api, dinero, toast, ic, iniciales, esqueleto, formatoTelefono, marcarCampo, hoja, estrellas, textoOpciones, cantTxt, pedirPermisoAvisos } from './comun.js';
import { elegirUbicacion } from './mapa.js';

const slug = decodeURIComponent(location.pathname.slice(1));
const KEY = `carrito:${slug}`;
let puesto, productos = [], envio = 45, envioKm = null;
let carrito = leer(KEY, {});              // { productoId: cantidad } (productos sin opciones)
let combos = leer(KEY + ':op', []);       // [{ id, c, sel: [{ grupo, opcion }], nota }] (productos con opciones)
let notasP = leer(KEY + ':nota', {});     // { productoId: 'sin piel' } (indicación del cliente por producto)
let modo = 'domicilio', pago = 'efectivo', ubic = null;
let lejos = null;
let verPagos = false;   // la transferencia se muestra solo si la pide   // { km, radio } si el cliente está fuera del área de entrega

function leer(k, def) { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } }
function guardar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } }

const PASO = { kg: 0.25, litro: 0.5 };
const paso = (p) => PASO[p.unidad] || 1;
const fmtCant = (c, u) => cantTxt(c, u);
/** Botones de cantidad para lo que se vende por peso o volumen */
const MEDIDAS = { kg: [0.25, 0.5, 1, 2], litro: [0.5, 1, 2] };

$('#icAtras').innerHTML = ic('back');
$('#regresar').innerHTML = ic('back');
$('#productos').innerHTML = esqueleto(4, 'producto');
// Teléfono con formato mientras se escribe, y los errores se quitan al corregir
$('#telefono').addEventListener('input', (e) => { e.target.value = formatoTelefono(e.target.value); marcarCampo(e.target, ''); });
for (const id of ['nombre', 'referencia']) $('#' + id).addEventListener('input', (e) => marcarCampo(e.target, ''));

const tieneOp = (p) => Array.isArray(p.opciones) && p.opciones.length > 0;
// Rescate de cierre: precio especial por un rato. Porciones: cuántas quedan (null = sin límite)
const enOferta = (p) => p.oferta_precio != null && p.oferta_hasta && new Date(p.oferta_hasta) > new Date();
const enPromo = (p) => p.promo_precio != null && new Date(p.promo_desde) <= new Date() && new Date(p.promo_hasta) > new Date();
const precioDe = (p) => Math.min(Number(p.precio), enOferta(p) ? Number(p.oferta_precio) : Infinity, enPromo(p) ? Number(p.promo_precio) : Infinity);
/** "Solo hoy" · "Hasta el 24 dic" */
const promoTxt = (p) => { const fin = new Date(new Date(p.promo_hasta) - 1);
  return fin.toDateString() === new Date().toDateString() ? 'Solo hoy' : `Hasta el ${fin.getDate()} ${['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][fin.getMonth()]}`; };
const quedan = (p) => (p.existencias != null ? Number(p.existencias) : Infinity);
/** Precio de las opciones elegidas (con los precios de hoy del puesto). */
function extraDe(p, sel) {
  return sel.reduce((s, x) => s + Number(p.opciones.find((g) => g.nombre === x.grupo)?.opciones.find((o) => o.nombre === x.opcion)?.precio || 0), 0);
}
const elegidasTxt = (p, sel) => textoOpciones(sel.map((x) => ({ grupo: x.grupo, nombre: x.opcion })));
function lineasCon(prods, cart, cmb, notas = {}) {
  const simples = prods.filter((p) => !tieneOp(p) && cart[p.id] > 0 && p.disponible).map((p) => ({ p, c: cart[p.id], imp: precioDe(p) * cart[p.id], sel: [], nota: notas[p.id] || '' }));
  const conOp = cmb.map((k, i) => {
    const p = prods.find((x) => x.id === k.id && x.disponible);
    return p ? { p, c: k.c, sel: k.sel, i, nota: k.nota || '', imp: (precioDe(p) + extraDe(p, k.sel)) * k.c } : null;
  }).filter(Boolean);
  return [...simples, ...conOp];
}
const lineas = () => lineasCon(productos, carrito, combos, notasP);

/* ---------- Varios puestos en un solo envío ---------- */
// grupo = { slugs: [principal, ...] } en este celular. Cada puesto guarda su propio carrito.
let grupo = leer('grupo', null), otros = {}, envioGrupo = null, cercanos = [], reglasG = { extra: 5, max: 3 };
const enGrupo = () => !!grupo && grupo.slugs.includes(slug) && grupo.slugs.length > 1;
const lineasDe = (sl) => (sl === slug ? lineas() : otros[sl] ? lineasCon(otros[sl].productos, leer(`carrito:${sl}`, {}), leer(`carrito:${sl}:op`, []), leer(`carrito:${sl}:nota`, {})) : []);
const partesConAlgo = () => (enGrupo() ? grupo.slugs.filter((sl) => lineasDe(sl).length) : [slug]);
const subtotalTodo = () => (enGrupo() ? grupo.slugs.reduce((s, sl) => s + lineasDe(sl).reduce((t, l) => t + l.imp, 0), 0) : subtotal());
async function cargarOtros() {
  if (!enGrupo()) return;
  await Promise.all(grupo.slugs.filter((sl) => sl !== slug && !otros[sl]).map(async (sl) => {
    try { otros[sl] = await api(`/api/puestos/${encodeURIComponent(sl)}`); } catch { grupo.slugs = grupo.slugs.filter((x) => x !== sl); guardar('grupo', grupo); }
  }));
}
async function cotizarGrupo() {
  if (!enGrupo()) { envioGrupo = null; return; }
  const ps = partesConAlgo();
  if (ps.length < 2) { envioGrupo = null; return; }
  try {
    const c = await api('/api/grupo/cotizar', { method: 'POST', body: { puestos: ps, ...(ubic || {}) } });
    envioGrupo = c.envio; lejos = c.fuera ? { km: c.km, radio: c.radio } : null;
  } catch { /* se queda el estimado */ }
}
function quitarDelGrupo(sl) {
  grupo.slugs = grupo.slugs.filter((x) => x !== sl);
  if (grupo.slugs.length < 2) grupo = null;
  guardar('grupo', grupo);
}
const enCarrito = (p) => (tieneOp(p) ? combos.filter((k) => k.id === p.id).reduce((s, k) => s + k.c, 0) : carrito[p.id] || 0);
const subtotal = () => lineas().reduce((s, l) => s + l.imp, 0);
const aDomicilio = () => modo === 'domicilio' && puesto.lleva_domicilio;
const grupoActivo = () => enGrupo() && partesConAlgo().length > 1;
const envioActual = () => (grupoActivo() ? (envioGrupo ?? envio + reglasG.extra * (partesConAlgo().length - 1)) : aDomicilio() ? envio : 0);
const totalActual = () => subtotalTodo() + envioActual();
// El envío depende de dónde está el cliente: hasta que marca su ubicación no se inventa un precio
const envioConocido = () => !aDomicilio() && !grupoActivo() ? true : !!ubic || (!!puesto.envio_fijo && !grupoActivo());
const totalTxt = () => (envioConocido() ? dinero(totalActual()) : `${dinero(subtotalTodo())} + envío`);
const piezasDe = (ls) => ls.reduce((s, l) => s + (l.p.unidad === 'pieza' ? l.c : 1), 0);
const piezas = () => (enGrupo() ? grupo.slugs.reduce((s, sl) => s + piezasDe(lineasDe(sl)), 0) : piezasDe(lineas()));

/* Ícono de la sección según su nombre (si no lo reconoce, va sin ícono). */
const ICONOS_SEC = [[/paleta/, '🍭'], [/niev|helad/, '🍨'], [/agua|jugo|licuad|smooth/, '🥤'], [/bebid|refresc|soda/, '🥤'], [/postre|pastel|dulce|gelatin|flan|reposter/, '🍰'],
  [/cafe/, '☕'], [/prepar|botan|sabrit|snack|frit/, '🍿'], [/taco/, '🌮'], [/torta|hambur|burger|hot ?dog|sandwich/, '🍔'], [/pizza/, '🍕'], [/pollo|aliñ|alin/, '🍗'],
  [/marisc|pescad|camar|coctel/, '🦐'], [/carne|res\b|cerdo|chicharr|carnita/, '🥩'], [/pan\b|panes|panad|bolillo|concha/, '🥐'], [/sushi|japon|ramen|oriental/, '🍣'],
  [/combo|paquet|promo/, '🎁'], [/antoj|garnach|empanad|gordit|tamal|quesad|sope|tostad|enchilad/, '🫓'], [/desayun|huevo/, '🍳'], [/sopa|caldo|comida corrida|guisad/, '🍲'],
  [/chile|especi|semilla|condiment/, '🌶️'], [/fruta/, '🍎'], [/verdura|legumbre/, '🥬'], [/abarrot|despensa|tienda/, '🛒'], [/flor|ramo|arreglo/, '💐'],
  [/globo|fiesta|pinat/, '🪅'], [/regal|novedad|detalle|peluch/, '🎁'], [/taza|termo|vaso/, '☕'], [/playera|ropa|camisa|sublim|estampad|textil/, '👕'],
  [/gorra|accesori|bisuter|joya/, '💍'], [/papeler|escolar|cuaderno|impres/, '✏️'], [/belleza|cosmet|maquill|unas|cabello/, '💄'], [/limpieza|jabon|detergent/, '🧼'],
  [/mascota|perro|gato/, '🐾'], [/juguet/, '🧸'], [/celular|electron|cable|cargador/, '📱'], [/farmac|medic/, '💊']];
const iconoSec = (x) => (ICONOS_SEC.find(([r]) => r.test(x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase())) || [])[1] || '';
const pl1 = (w) => (/s$/i.test(w) ? w : /[aeiouáéó]$/i.test(w) ? w + 's' : /z$/i.test(w) ? w.slice(0, -1) + 'ces' : w + 'es');
/** "Sabor" → "sabores", "Talla" → "tallas", "Tipo de chile" → "tipos de chile". */
const plural = (w) => { const [p, ...r] = w.trim().toLowerCase().split(' '); return [pl1(p), ...r].join(' '); };
/** "Elige entre 8 sabores" · "Elige hasta 2 sabores" (en vez de "con opciones"). */
function textoOp(p) {
  const g = p.opciones.find((x) => x.obligatorio) || p.opciones[0];
  const n = g.opciones.filter((o) => !o.agotado).length;
  return g.max ? `Elige hasta ${g.max} ${plural(g.nombre)}` : `${n} ${plural(g.nombre)} para elegir`;
}

function pintarTienda() {
  document.title = `${puesto.nombre} · Mandi Express`;
  $('#portada').style.backgroundColor = puesto.color;
  if (puesto.portada_id) Object.assign($('#portada').style, { backgroundImage: `url(/img/p/${puesto.portada_id})`, backgroundSize: 'cover', backgroundPosition: 'center' });
  const envioTxt = !puesto.lleva_domicilio ? ['Recoger', 'en el puesto'] : puesto.gratis_km ? [puesto.envio_cerca ? dinero(puesto.envio_cerca) : 'Gratis', `envío hasta ${puesto.gratis_km} km`]
    : puesto.envio_fijo ? [dinero(envio), 'envío'] : [dinero(envio), 'envío desde'];
  $('#info').innerHTML = `
    ${puesto.logo_id ? `<span class="logo-tienda" style="background-image:url(/img/p/${puesto.logo_id})" aria-hidden="true"></span>`
      : `<span class="logo-tienda" style="color:${esc(puesto.color)}" aria-hidden="true">${esc(iniciales(puesto.nombre))}</span>`}
    <h1>${esc(puesto.nombre)}</h1>
    <div class="chips-tienda">
      <span class="chip ${pausado() ? 'warn' : puesto.abierto_hoy ? 'ok' : 'no'}">${puesto.sin_saldo && puesto.abierto_hoy ? 'No disponible por ahora' : pausado() ? `En pausa · vuelve a las ${horaCorta(puesto.pausado_hasta)}` : puesto.abierto_hoy ? 'Abierto' : 'Cerrado hoy'}</span>
      ${estrellas(puesto.calif) ? `<span class="chip estrella">${estrellas(puesto.calif)}</span>` : ''}
      ${puesto.horario ? `<span class="chip">${ic('clock', 14)}${esc(puesto.horario)}</span>` : ''}
    </div>
    <div class="datos-tienda">
      <div><b>${esc(puesto.eta || '25–35 min').replace(' min', '')}</b><span>minutos</span></div>
      <div><b>${envioTxt[0]}</b><span>${envioTxt[1]}</span></div>
      <div><b>Efectivo</b><span>${puesto.acepta_transferencia ? 'o transferencia' : 'al recibir'}</span></div>
    </div>
    ${puesto.entrega_propia && !puesto.gratis_km ? '<span class="chip propia" style="margin-top:10px">🛵 Este puesto tiene su propio mandadito</span>' : ''}`;
  // Secciones del menú (en el orden en que aparecen)
  const secs = [...new Set(productos.map((p) => p.seccion || 'Menú'))];
  $('#secciones').innerHTML = secs.length > 1 ? secs.map((x, i) => `<a href="#sec-${i}" class="${i ? '' : 'activa'}">${esc(x)}</a>`).join('') : '';
  $('#secciones').classList.toggle('oculto', secs.length < 2);
  const fila = (p) => {
    const c = enCarrito(p), puede = p.disponible && puesto.abierto_hoy && !pausado(), tope = c >= quedan(p);
    const ctrl = !puede ? `<span class="chip no">${p.disponible ? 'No disponible' : 'Agotado'}</span>`
      // Con opciones: el "+" abre la hoja para elegir salsa, extras…
      : tieneOp(p) ? `<span style="display:flex;align-items:center;gap:6px">${c ? `<span class="chip brand">${c}</span>` : ''}<button type="button" class="mas" data-elegir="${p.id}" aria-label="Agregar ${esc(p.nombre)}">${ic('plus', 22)}</button></span>`
      : c ? `<div class="stepper"><button type="button" data-menos="${p.id}" aria-label="Quitar uno de ${esc(p.nombre)}">${ic('minus', 18)}</button><output>${esc(fmtCant(c, p.unidad))}</output><button type="button" data-mas="${p.id}" aria-label="Agregar ${esc(p.nombre)}" ${tope ? 'disabled' : ''}>${ic('plus', 18)}</button></div>`
        : `<button type="button" class="mas" data-mas="${p.id}" aria-label="Agregar ${esc(p.nombre)}">${ic('plus', 22)}</button>`;
    return `<div class="prod ${puede ? '' : 'agotado'} ${p.foto_id ? 'con-foto' : ''}"><div class="txt"><b>${esc(p.nombre)}</b>
      ${p.descripcion ? `<span class="desc-prod">${esc(p.descripcion)}</span>` : ''}
      <span class="m">${[p.unidad !== 'pieza' ? 'Por ' + esc(cantTxt(1, p.unidad).replace(/^1 /, '')) : '', tieneOp(p) ? esc(textoOp(p)) : ''].filter(Boolean).join(' · ')}${p.existencias != null && p.disponible ? ` · <b class="quedan">Quedan ${esc(fmtCant(Number(p.existencias), p.unidad))}</b>` : ''}</span>
      ${enOferta(p) ? `<span class="precio"><s class="m">${dinero(p.precio)}</s> ${dinero(p.oferta_precio)} <span class="chip rescate">🌙 Rescate hasta ${horaCorta(p.oferta_hasta)}</span></span>`
        : enPromo(p) ? `<span class="precio"><s class="m">${dinero(p.precio)}</s> <span class="precio-promo">${dinero(p.promo_precio)}</span> <span class="chip promo">🔥 ${promoTxt(p)}</span></span>`
        : `<span class="precio">${dinero(p.precio)}</span>`}</div><div class="lado">${p.foto_id ? `<img class="prod-foto" src="/img/p/${p.foto_id}" alt="" loading="lazy">` : ''}${ctrl}</div></div>`;
  };
  // "Lo más pedido": los 4 que más se han pedido (con al menos 2 pedidos), solo si el menú es grande
  const top = productos.length >= 6 ? productos.filter((p) => p.pedidos >= 2 && p.disponible).sort((a, b) => b.pedidos - a.pedidos).slice(0, 4) : [];
  const tarjeta = (p, i) => {
    const puede = puesto.abierto_hoy && !pausado(), c = enCarrito(p);
    return `<div class="top-card"><div class="top-foto" ${p.foto_id ? `style="background-image:url(/img/p/${p.foto_id})"` : ''}>${p.foto_id ? '' : `<span>${iconoSec(p.seccion || p.nombre) || '🛍️'}</span>`}
      ${i ? '' : '<span class="top-tag">#1 más pedido</span>'}${c ? `<span class="chip brand top-c">${esc(fmtCant(c, p.unidad))}</span>` : ''}
      ${puede ? `<button type="button" class="mas" ${tieneOp(p) ? `data-elegir="${p.id}"` : `data-mas="${p.id}"`} aria-label="Agregar ${esc(p.nombre)}">${ic('plus', 20)}</button>` : ''}</div>
      <b>${esc(p.nombre)}</b><span class="m">${dinero(enOferta(p) ? p.oferta_precio : p.precio)}</span></div>`;
  };
  const promos = productos.filter((p) => enPromo(p) && p.disponible);
  const tarjetaPromo = (p) => {
    const puede = puesto.abierto_hoy && !pausado(), c = enCarrito(p);
    return `<div class="top-card"><div class="top-foto" ${p.foto_id ? `style="background-image:url(/img/p/${p.foto_id})"` : ''}>${p.foto_id ? '' : `<span>${iconoSec(p.seccion || p.nombre) || '🔥'}</span>`}
      <span class="top-tag promo">${promoTxt(p)}</span>${c ? `<span class="chip brand top-c">${esc(fmtCant(c, p.unidad))}</span>` : ''}
      ${puede ? `<button type="button" class="mas" ${tieneOp(p) ? `data-elegir="${p.id}"` : `data-mas="${p.id}"`} aria-label="Agregar ${esc(p.nombre)}">${ic('plus', 20)}</button>` : ''}</div>
      <b>${esc(p.nombre)}</b><span class="m"><s>${dinero(p.precio)}</s> <b class="precio-promo">${dinero(p.promo_precio)}${p.unidad === 'kg' ? ' /kg' : ''}</b></span></div>`;
  };
  $('#productos').innerHTML = (promos.length ? `<section class="sec-promos" aria-label="Promociones"><h2>🔥 Promociones</h2><span class="sub">Solo por tiempo limitado</span>
      <div class="top-fila">${promos.map(tarjetaPromo).join('')}</div></section>` : '')
    + (top.length >= 2 ? `<section class="sec-top" aria-label="Lo más pedido"><h2>⭐ Lo más pedido</h2><div class="top-fila">${top.map(tarjeta).join('')}</div></section>` : '')
    + secs.map((x, i) => {
    const ps = productos.filter((p) => (p.seccion || 'Menú') === x), ico = iconoSec(x);
    return `<section class="sec-menu" id="sec-${i}" aria-label="${esc(x)}">${secs.length > 1 ? `<div class="sec-titulo">${ico ? `<span class="sec-ico" aria-hidden="true">${ico}</span>` : ''}<div><h2>${esc(x)}</h2><span class="m">${ps.length} producto${ps.length > 1 ? 's' : ''}</span></div></div>` : ''}${ps.map(fila).join('')}</section>`;
  }).join('') || `<div class="vacio">${ic('bag', 40)}<p>Este puesto aún no tiene productos.</p></div>`;
  const n = piezas();
  $('#barra').classList.toggle('oculto', !n);
  $('#verPedido').innerHTML = `<span style="display:flex;align-items:center;gap:10px"><span class="cuenta">${n}</span>Ver pedido</span><span class="total">${dinero(subtotalTodo())}</span>`;
  // Si este puesto es parte de un pedido junto con otro, se avisa arriba del menú
  $('#grupoAviso')?.remove();
  if (enGrupo()) {
    const ot = grupo.slugs.filter((sl) => sl !== slug).map((sl) => otros[sl]?.puesto.nombre).filter(Boolean);
    $('#productos').insertAdjacentHTML('beforebegin', `<div class="grupo-aviso" id="grupoAviso">🛵 <span><b>Mismo envío</b> con ${esc(ot.join(' y '))}. Agrega lo que quieras de aquí (+${dinero(reglasG.extra)}).</span></div>`);
  }
}

/** Los otros puestos del mismo envío (solo lectura; se editan en su página). */
function pintarOtros() {
  const caja = $('#otrosPuestos'); if (!caja) return;
  const sls = enGrupo() ? grupo.slugs.filter((sl) => sl !== slug) : [];
  caja.innerHTML = sls.map((sl) => {
    const ls = lineasDe(sl), nom = otros[sl]?.puesto.nombre || sl;
    return `<div class="panel"><h2>${esc(nom)}</h2>${ls.map((l) => `<div class="linea"><span>${esc(fmtCant(l.c, l.p.unidad))}${l.p.unidad === 'pieza' ? ' ×' : ''} ${esc(l.p.nombre)}${l.sel.length ? `<span class="opc-linea">${esc(elegidasTxt(l.p, l.sel))}</span>` : ''}</span><b>${dinero(l.imp)}</b></div>`).join('') || '<p class="m">Aún no agregas nada de aquí.</p>'}
      <div class="fila" style="margin-top:10px"><a class="btn out sm" href="/${encodeURIComponent(sl)}">Agregar o cambiar</a><button type="button" class="ghost sm" data-quitar-puesto="${esc(sl)}">Quitar este puesto</button></div></div>`;
  }).join('');
  // Ofrecer puestos cercanos para el mismo envío
  const libres = cercanos.filter((c) => !(grupo?.slugs || []).includes(c.slug));
  const cabe = (grupo?.slugs.length || 1) < reglasG.max && puesto.lleva_domicilio && !puesto.entrega_propia && lineas().length;
  $('#cercaCaja').innerHTML = cabe && libres.length ? `<div class="panel"><h2>¿Algo de otro puesto aquí cerca?</h2>
    <p class="m" style="margin-bottom:8px">Va en el mismo envío: solo +${dinero(reglasG.extra)} por puesto.</p>
    <div class="chat-rapidos">${libres.map((c) => `<button type="button" class="out" data-juntar="${esc(c.slug)}">${esc(c.nombre)} <span class="m">· ${c.metros} m</span></button>`).join('')}</div></div>` : '';
}

function pintarPedido() {
  $('#nomTienda').textContent = puesto.nombre;
  pintarOtros();
  $('#lineas').innerHTML = lineas().map((l) => `<div class="linea"><span>${esc(fmtCant(l.c, l.p.unidad))}${l.p.unidad === 'pieza' ? ' ×' : ''} ${esc(l.p.nombre)}${l.sel.length ? `<span class="opc-linea">${esc(elegidasTxt(l.p, l.sel))}</span>` : ''}${l.nota ? `<span class="nota-item">📝 ${esc(l.nota)}</span>` : ''}<button type="button" class="ghost sm nota-btn" data-nota-linea="${l.i != null ? 'c' + l.i : 'p' + l.p.id}">📝 ${l.nota ? 'Cambiar indicación' : 'Agregar indicación'}</button>${l.i != null ? `<button type="button" class="ghost sm" data-quitar-combo="${l.i}" style="min-height:30px;padding:0 8px;margin-top:2px">Quitar</button>` : ''}</span><b>${dinero(l.imp)}</b></div>`).join('')
    + `<div class="linea m"><span>Subtotal${grupoActivo() ? ` (${partesConAlgo().length} puestos)` : ''}</span><span>${dinero(subtotalTodo())}</span></div>`
    + (!envioConocido() ? `<div class="linea m"><span>Envío</span><span>Marca tu ubicación</span></div>`
      : envioActual() ? `<div class="linea m"><span>Envío${grupoActivo() ? ' (un solo viaje)' : ''}</span><span>${dinero(envioActual())}</span></div>`
      : aDomicilio() ? `<div class="linea m"><span>Envío</span><span style="color:var(--ok);font-weight:700">Gratis</span></div>` : '')
    + `<div class="linea total"><span>Total</span><span>${totalTxt()}</span></div>`
    + (pago === 'transferencia' ? `<p class="m" style="margin-top:6px">Transfieres ${dinero(subtotal())} al puesto${aDomicilio() ? ` y pagas ${dinero(envioActual())} de envío en efectivo al recibir` : ''}.</p>` : '');
  const opt = (grupo, k, l, sub, sel) => `<button type="button" data-${grupo}="${k}" aria-pressed="${sel}">${l}<small>${sub}</small></button>`;
  if (grupoActivo()) { modo = 'domicilio'; pago = 'efectivo'; }
  $('#modos').innerHTML = grupoActivo() ? opt('modo', 'domicilio', 'A domicilio', 'Un solo envío', true) : puesto.lleva_domicilio
    ? opt('modo', 'domicilio', puesto.entrega_propia ? 'Entrega del puesto' : 'A domicilio',
        lejos ? `Solo hasta ${lejos.radio} km` : ubic || puesto.envio_fijo ? (Number(envio) ? '+' + dinero(envio) : 'Envío gratis') : puesto.gratis_km ? (puesto.envio_cerca ? `${dinero(puesto.envio_cerca)} cerca` : 'Gratis cerca') : 'Según tu ubicación', modo === 'domicilio')
      + opt('modo', 'recoger', 'Paso a recoger', 'Gratis', modo === 'recoger')
    : opt('modo', 'recoger', 'Paso a recoger', 'Este puesto no lleva', true);
  $('#modos').style.gridTemplateColumns = puesto.lleva_domicilio ? '' : '1fr';
  if (!puesto.acepta_transferencia) pago = 'efectivo';
  $('#modos').style.gridTemplateColumns = grupoActivo() || !puesto.lleva_domicilio ? '1fr' : '';
  // Casi todos pagan en efectivo: la transferencia queda a un toque, sin estorbar
  const efectivoTxt = `<p class="pago-linea">💵 <b>Pagas en efectivo</b> ${grupoActivo() ? 'al recibir todo junto' : modo === 'domicilio' ? 'al recibir' : 'al recoger'}</p>`;
  $('#pagos').innerHTML = grupoActivo() || !puesto.acepta_transferencia ? efectivoTxt
    : !verPagos && pago === 'efectivo' ? `${efectivoTxt}<button type="button" class="ghost sm" data-ver-pagos>¿Prefieres pagar por transferencia?</button>`
      : `<div class="seg">${opt('pago', 'efectivo', 'Efectivo', 'Al recibir', pago === 'efectivo')}${opt('pago', 'transferencia', 'Transferencia', 'Al puesto', pago === 'transferencia')}</div>`;
  $('#dirBox').classList.toggle('oculto', modo !== 'domicilio');
  $('#lejosTxt')?.remove();
  if (lejos && modo === 'domicilio') $('#mapaEntrega').insertAdjacentHTML('afterend', `<p class="m" id="lejosTxt" style="margin-top:8px;background:var(--warn-soft);padding:8px 10px;border-radius:10px">Ese punto está a unos ${lejos.km.toLocaleString('es-MX')} km y este puesto entrega hasta ${lejos.radio} km. Mueve el pin o elige "Paso a recoger".</p>`);
  $('#total').textContent = totalTxt();
  // Arriba, siempre a la vista: cuántos productos y cuánto va
  const n = piezas();
  $('#resumenArriba').textContent = `${n} producto${n === 1 ? '' : 's'} · ${totalTxt()}`;
  if (modo === 'domicilio' && !$('#vPedido').classList.contains('oculto')) abrirMapa();
}

const pausado = () => !!puesto.sin_saldo || !!(puesto.pausado_hasta && new Date(puesto.pausado_hasta) > new Date());
const horaCorta = (t) => new Date(t).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });

/** Indicación para un producto ya agregado ("sin piel", "naturales"): p123 = producto simple, c2 = combo #2 */
function pedirIndicacion(clave) {
  const esCombo = clave[0] === 'c', idx = Number(clave.slice(1));
  const actual = esCombo ? combos[idx]?.nota || '' : notasP[idx] || '';
  const p = productos.find((x) => x.id === (esCombo ? combos[idx]?.id : idx)); if (!p) return;
  const h = hoja(`<h2>${esc(p.nombre)}</h2><label for="inNota" style="margin-top:10px">¿Alguna indicación?</label>
    <input id="inNota" maxlength="120" placeholder="Ej. sin piel, naturales, sin cebolla…" value="${esc(actual)}">
    <button type="button" class="pri blk" id="inGuardar" style="margin-top:14px">Guardar</button>`);
  setTimeout(() => $('#inNota').focus(), 250);
  h.el.querySelector('#inGuardar').addEventListener('click', () => {
    const v = $('#inNota').value.trim();
    if (esCombo) { if (v) combos[idx].nota = v; else delete combos[idx].nota; guardar(KEY + ':op', combos); }
    else { if (v) notasP[idx] = v; else delete notasP[idx]; guardar(KEY + ':nota', notasP); }
    h.cerrar(); pintarPedido();
  });
}

/** Hoja para elegir cuánto de algo que se vende por kilo o litro: ¼ kilo, ½ kilo, 1 kilo… con su precio a la vista. */
function elegirMedida(p) {
  const ops = MEDIDAS[p.unidad].filter((x) => x <= quedan(p));
  let n = ops.includes(1) ? 1 : ops[0] || paso(p);
  const h = hoja(`${p.foto_id ? `<img class="hoja-foto" src="/img/p/${p.foto_id}" alt="">` : ''}<h2>${esc(p.nombre)}</h2>
    <p class="m" style="margin-top:4px">${dinero(precioDe(p))} el ${esc(cantTxt(1, p.unidad).replace(/^1 /, ""))}</p>
    <h3 style="margin-top:16px">¿Cuánto quieres?</h3>
    <div class="medidas" role="radiogroup" aria-label="Cantidad">${ops.map((x) => `<button type="button" role="radio" data-medida="${x}"><b>${esc(cantTxt(x, p.unidad))}</b><span>${dinero(Math.round(precioDe(p) * x * 100) / 100)}</span></button>`).join('')}</div>
    <div class="fila" style="margin-top:14px;align-items:center;justify-content:center;gap:10px"><span class="m">Otra cantidad:</span>
      <div class="stepper"><button type="button" data-mn="-1" aria-label="Menos">${ic('minus', 18)}</button><output id="mdN"></output><button type="button" data-mn="1" aria-label="Más">${ic('plus', 18)}</button></div></div>
    ${p.unidad === 'kg' ? '<p class="m" style="text-align:center;margin-top:8px">El peso puede variar un poco.</p>' : ''}
    <label for="mdNota" style="margin-top:14px">¿Alguna indicación? <span class="m">(opcional)</span></label>
    <input id="mdNota" maxlength="120" placeholder="Ej. sin piel, sin cebolla, bien cocido…" value="${esc(notasP[p.id] || '')}">
    <button type="button" class="pri blk" id="mdAgregar" style="margin-top:14px"></button>`);
  const pintar = () => {
    $('#mdN').textContent = cantTxt(n, p.unidad);
    h.el.querySelectorAll('[data-medida]').forEach((b) => b.setAttribute('aria-checked', Number(b.dataset.medida) === n));
    $('#mdAgregar').textContent = `Agregar ${cantTxt(n, p.unidad)} · ${dinero(Math.round(precioDe(p) * n * 100) / 100)}`;
  };
  pintar();
  h.el.addEventListener('click', (e) => {
    const md = e.target.closest('[data-medida]'), mn = e.target.closest('[data-mn]');
    if (md) { n = Number(md.dataset.medida); pintar(); return; }
    if (mn) { n = Math.max(paso(p), Math.min(quedan(p), Math.round((n + Number(mn.dataset.mn) * paso(p)) * 100) / 100)); pintar(); return; }
    if (!e.target.closest('#mdAgregar')) return;
    carrito[p.id] = n; guardar(KEY, carrito);
    const nt = $('#mdNota').value.trim(); if (nt) notasP[p.id] = nt; else delete notasP[p.id]; guardar(KEY + ':nota', notasP);
    pintarTienda(); h.cerrar();
    if (navigator.vibrate) navigator.vibrate(10);
    toast(`${cantTxt(n, p.unidad)} de ${p.nombre} agregado`);
  });
}

/** Hoja para elegir opciones de un producto (salsa, extras…) y cuántos. */
function elegirOpciones(p) {
  let n = 1;
  const h = hoja(`${p.foto_id ? `<img class="hoja-foto" src="/img/p/${p.foto_id}" alt="">` : ''}<h2>${esc(p.nombre)}</h2>${p.descripcion ? `<p class="m" style="margin-top:4px">${esc(p.descripcion)}</p>` : ''}<p class="m">${dinero(precioDe(p))} ${p.unidad !== 'pieza' ? 'el ' + esc(cantTxt(1, p.unidad).replace(/^1 /, '')) : 'c/u'}${p.existencias != null ? ` · quedan ${Number(p.existencias)}` : ''}</p>
    ${p.opciones.map((g, gi) => `<fieldset class="grupo-op" style="border:0;padding:0;margin:16px 0 0"><legend><h3>${esc(g.nombre)}<small>${g.obligatorio ? 'Obligatorio' : 'Opcional'}${g.tipo === 'varias' ? (g.max ? ` · elige hasta ${g.max}` : ' · puedes elegir varias') : ' · elige una'}</small></h3></legend>
      ${g.opciones.map((o, oi) => `<label class="op-fila${o.agotado ? ' op-agotada' : ''}"><input type="${g.tipo === 'una' ? 'radio' : 'checkbox'}" name="g${gi}" value="${oi}"${o.agotado ? ' disabled data-agotado' : ''}><span>${esc(o.nombre)}${o.agotado ? ' <small>Se acabó</small>' : ''}</span>${Number(o.precio) ? `<b>+${dinero(o.precio)}</b>` : ''}</label>`).join('')}</fieldset>`).join('')}
    <label for="opNota" style="margin-top:14px">¿Alguna indicación? <span class="m">(opcional)</span></label>
    <input id="opNota" maxlength="120" placeholder="Ej. sin piel, sin cebolla, bien cocido…" value="${esc('')}">
    <p class="err" id="opErr" style="margin-top:10px"></p>
    <div class="fila" style="margin-top:14px;align-items:center">
      <div class="stepper"><button type="button" data-n="-1" aria-label="Uno menos">${ic('minus', 18)}</button><output id="opN">1</output><button type="button" data-n="1" aria-label="Uno más">${ic('plus', 18)}</button></div>
      <button type="button" class="pri" id="opAgregar" style="flex:1">Agregar</button>
    </div>`);
  const sel = () => p.opciones.flatMap((g, gi) => [...h.el.querySelectorAll(`[name="g${gi}"]:checked`)].map((i) => ({ grupo: g.nombre, opcion: g.opciones[Number(i.value)].nombre })));
  const total = () => { $('#opAgregar').textContent = `Agregar ${dinero((precioDe(p) + extraDe(p, sel())) * n)}`; };
  total();
  h.el.addEventListener('change', (e) => {
    $('#opErr').textContent = '';
    const gi = e.target.name?.slice(1), g = p.opciones[gi];
    if (g?.max && g.tipo === 'varias') {   // al llegar al máximo se bloquean las demás
      const cajas = [...h.el.querySelectorAll(`[name="g${gi}"]`)], n = cajas.filter((c) => c.checked).length;
      for (const c of cajas) c.disabled = c.hasAttribute('data-agotado') || (!c.checked && n >= g.max);
    }
    total();
  });
  h.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-n]');
    if (b) { n = Math.max(1, Math.min(50, quedan(p) - enCarrito(p), n + Number(b.dataset.n))); $('#opN').textContent = n; total(); return; }
    if (!e.target.closest('#opAgregar')) return;
    const s = sel();
    const falta = p.opciones.find((g) => g.obligatorio && !s.some((x) => x.grupo === g.nombre));
    if (falta) { $('#opErr').textContent = `Elige ${falta.nombre.toLowerCase()}`; return; }
    // Si ya hay uno igual, solo se suma la cantidad
    const nota = $('#opNota').value.trim();
    const igual = combos.find((k) => k.id === p.id && JSON.stringify(k.sel) === JSON.stringify(s) && (k.nota || '') === nota);
    if (igual) igual.c += n; else combos.push({ id: p.id, c: n, sel: s, ...(nota ? { nota } : {}) });
    guardar(KEY + ':op', combos); pintarTienda(); h.cerrar();
    if (navigator.vibrate) navigator.vibrate(10);
    toast(`${n} ${p.nombre} agregado${n > 1 ? 's' : ''}`);
  });
}

function ver(v) {
  for (const id of ['vTienda', 'vPedido']) $('#' + id).classList.toggle('oculto', id !== v);
  scrollTo(0, 0);
}

document.addEventListener('click', (e) => {
  const mas = e.target.closest('[data-mas]'), menos = e.target.closest('[data-menos]');
  if (mas || menos) {
    const id = Number((mas || menos).dataset.mas || (mas || menos).dataset.menos);
    const p = productos.find((x) => x.id === id);
    if (mas && !carrito[id] && MEDIDAS[p.unidad]) { elegirMedida(p); return; }   // por kilo: botones ¼, ½, 1, 2
    const n = Math.min(quedan(p), Math.max(0, Math.round(((carrito[id] || 0) + (mas ? paso(p) : -paso(p))) * 100) / 100));
    if (n) carrito[id] = n; else delete carrito[id];
    guardar(KEY, carrito); pintarTienda();
    if (navigator.vibrate) navigator.vibrate(10);
    return;
  }
  const el = e.target.closest('[data-elegir]'); if (el) { elegirOpciones(productos.find((x) => x.id === Number(el.dataset.elegir))); return; }
  const qc = e.target.closest('[data-quitar-combo]');
  if (qc) {
    combos.splice(Number(qc.dataset.quitarCombo), 1); guardar(KEY + ':op', combos);
    if (!lineas().length) { pintarTienda(); ver('vTienda'); } else { pintarTienda(); pintarPedido(); }
    return;
  }
  if (e.target.closest('[data-ver-pagos]')) { verPagos = true; pintarPedido(); return; }
  if (e.target.closest('#cambiarDatos')) { mostrarCamposDatos(); $('#nombre').focus(); return; }
  const nl = e.target.closest('[data-nota-linea]');
  if (nl) { pedirIndicacion(nl.dataset.notaLinea); return; }
  if (e.target.closest('#notaBtn')) { $('#notaBox').classList.remove('oculto'); $('#notaBtn').classList.add('oculto'); $('#notas').focus(); return; }
  const j = e.target.closest('[data-juntar]');
  if (j) {
    // Juntar otro puesto cercano al mismo envío: se va a su menú y el carrito de aquí se queda guardado
    grupo = { slugs: [...(enGrupo() ? grupo.slugs : [slug]), j.dataset.juntar] };
    guardar('grupo', grupo); location.href = `/${encodeURIComponent(j.dataset.juntar)}`; return;
  }
  const qp = e.target.closest('[data-quitar-puesto]');
  if (qp) {
    guardar(`carrito:${qp.dataset.quitarPuesto}`, {}); guardar(`carrito:${qp.dataset.quitarPuesto}:op`, []);
    quitarDelGrupo(qp.dataset.quitarPuesto); envioGrupo = null; cotizarGrupo().then(() => { pintarTienda(); pintarPedido(); }); return;
  }
  const m = e.target.closest('[data-modo]'); if (m) { modo = m.dataset.modo; pintarPedido(); return; }
  const g = e.target.closest('[data-pago]'); if (g) { pago = g.dataset.pago; pintarPedido(); }
});

$('#verPedido').addEventListener('click', async () => {
  pintarPedido(); ver('vPedido');
  // Puestos cercanos para juntar en el mismo envío
  try { const d = await api(`/api/puestos/${encodeURIComponent(grupo?.slugs[0] || slug)}/cercanos`); cercanos = d.puestos; reglasG = d; } catch { cercanos = []; }
  await cotizarGrupo(); pintarPedido();
});
$('#regresar').addEventListener('click', () => { pintarTienda(); ver('vTienda'); });

/* ---------- ¿Dónde te lo llevamos? Mapa con pin al centro + "Usar mi ubicación actual" ---------- */
let selector = null, abriendo = null;
$('#ubicarme').innerHTML = `${ic('pin', 20)}Usar mi ubicación actual`;
function abrirMapa() {
  if (selector || abriendo) return abriendo;
  abriendo = elegirUbicacion($('#mapaEntrega'), {
    inicial: ubic, conGps: false,
    texto: ubic ? 'Si no es aquí, mueve el mapa hasta que el pin quede sobre tu casa.' : 'Elige tu pueblo y mueve el mapa hasta que el pin quede sobre tu casa.',
    alCambiar: (c) => { ubic = { lat: Number(c.lat.toFixed(6)), lng: Number(c.lng.toFixed(6)) }; marcarCampo($('#mapaEntrega'), ''); cotizarEnvio(); },
  }).then((s) => { selector = s; return s; });
  return abriendo;
}
$('#ubicarme').addEventListener('click', async () => {
  if (!navigator.geolocation) { $('#ubicTxt').textContent = 'Tu celular no permite compartir ubicación: mueve el mapa hasta tu casa.'; return; }
  const b = $('#ubicarme');
  b.disabled = true; b.innerHTML = 'Buscando tu ubicación…';
  const s = await abrirMapa();
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      s?.irA({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      b.disabled = false; b.innerHTML = `${ic('pin', 20)}Usar mi ubicación actual`;
    },
    () => {
      b.disabled = false; b.innerHTML = `${ic('pin', 20)}Usar mi ubicación actual`;
      $('#ubicTxt').textContent = 'No pudimos leer tu ubicación (revisa el permiso). Mueve el mapa hasta tu casa.';
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
});

// El envío depende de la distancia: se cotiza en el servidor (el mismo cálculo que se cobra)
async function cotizarEnvio() {
  if (!ubic) return;
  if (grupoActivo()) { await cotizarGrupo(); $('#ubicTxt').textContent = `Listo. Envío ${dinero(envioActual())} por todo.`; pintarPedido(); return; }
  try {
    const c = await api(`/api/puestos/${encodeURIComponent(slug)}/envio?lat=${ubic.lat}&lng=${ubic.lng}`);
    envio = c.envio; envioKm = c.km;
    lejos = c.fuera ? { km: c.km, radio: c.radio } : null;
    $('#ubicTxt').textContent = lejos ? '' : c.gratis ? '📍 ¡Estás cerca! Envío gratis: el puesto te lo lleva.'
      : c.cerca ? `📍 ¡Estás cerca! Envío del puesto: ${dinero(c.envio)}.`
      : c.gratis_km ? `📍 Listo: envío ${dinero(c.envio)} (estás a más de ${c.gratis_km} km del puesto).` : `📍 Listo: envío ${dinero(c.envio)}. El repartidor llega directo a este punto.`;
    pintarPedido();
  } catch { /* se queda la tarifa fija */ }
}

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#err').textContent = '';
  const cliente = {
    nombre: $('#nombre').value.trim(),
    telefono: $('#telefono').value.trim(),
    referencia: $('#referencia').value.trim() || undefined,
    ...(ubic || {}),
  };
  const m = puesto.lleva_domicilio ? modo : 'recoger';
  // Validación junto a cada campo; lleva al primero con error
  const errores = [
    [$('#mapaEntrega'), m === 'domicilio' && !ubic ? 'Marca en el mapa dónde te lo llevamos' : m === 'domicilio' && lejos ? `Ese punto está fuera del área (${lejos.radio} km)` : m === 'domicilio' && selector && !selector.enZona() ? 'Todavía no llegamos hasta ahí: mueve el pin a tu casa' : ''],
    [$('#referencia'), m === 'domicilio' && (cliente.referencia || '').length < 3 ? 'Dale una pista al repartidor: color de la casa, portón…' : ''],
    [$('#nombre'), cliente.nombre.length < 2 ? 'Escribe tu nombre' : ''],
    [$('#telefono'), cliente.telefono.replace(/\D/g, '').length !== 10 ? 'Tu WhatsApp debe tener 10 dígitos' : ''],
  ];
  if (errores.some(([el, msg]) => msg && (el.id === 'nombre' || el.id === 'telefono'))) mostrarCamposDatos();
  errores.forEach(([el, msg]) => marcarCampo(el, msg));
  const primero = errores.find(([, msg]) => msg);
  if (primero) { primero[0].scrollIntoView({ behavior: 'smooth', block: 'center' }); primero[0].focus({ preventScroll: true }); return; }
  cliente.telefono = cliente.telefono.replace(/\D/g, '');
  permisoAvisos = pedirPermisoAvisos();   // "¿Permitir notificaciones?" en el mismo toque: así le avisamos de su pedido
  if (grupoActivo()) { enviarGrupo(cliente); return; }
  const resumen = lineas();
  $('#enviar').disabled = true;
  $('#enviar').firstElementChild.textContent = 'Enviando pedido…';
  try {
    const r = await api('/api/pedidos', { method: 'POST', body: {
      puesto: slug, modo: m, metodo_pago: pago, notas: $('#notas').value.trim() || undefined,
      items: lineas().map((l) => ({ producto_id: l.p.id, cantidad: l.c, opciones: l.sel, nota: l.nota || undefined })), cliente,
    } });
    // Se guarda la ubicación para la próxima: así ya no tiene que marcarla otra vez
    guardar('cliente', { nombre: cliente.nombre, telefono: cliente.telefono, referencia: cliente.referencia,
      lat: m === 'domicilio' ? cliente.lat : leer('cliente', {}).lat, lng: m === 'domicilio' ? cliente.lng : leer('cliente', {}).lng });
    if (r.acceso) guardar('acceso', r.acceso);       // link personal: la próxima vez entra sin escribir sus datos
    const mios = leer('misPedidos', []).filter((x) => x.token !== r.token).slice(0, 19);
    guardar('misPedidos', [{ id: r.id, token: r.token, puesto: puesto.nombre, color: puesto.color, total: r.total, fecha: Date.now() }, ...mios]);
    carrito = {}; guardar(KEY, carrito); combos = []; guardar(KEY + ':op', combos); notasP = {}; guardar(KEY + ':nota', notasP);
    // Directo al seguimiento (ahí está el código, el pago y el mapa). El WhatsApp al puesto queda
    // como respaldo ahí mismo por si el puesto no contesta.
    try { sessionStorage.setItem(`wa:${r.token}`, r.whatsapp); sessionStorage.setItem('recienPedido', r.token); } catch { /* */ }
    await permisoAvisos;   // que no se cierre el "¿Permitir?" al cambiar de página; el seguimiento liga los avisos al pedido
    location.href = `/p/${encodeURIComponent(r.token)}`;
    return;
  } catch (err) {
    $('#err').textContent = err.message;
    if (err.status === 409) { await cargar(); }
  } finally {
    $('#enviar').disabled = false;
    $('#enviar').firstElementChild.textContent = 'Hacer pedido';
  }
});

let permisoAvisos = Promise.resolve();

/** Pedido de varios puestos con un solo envío: se manda junto y se va directo al seguimiento. */
async function enviarGrupo(cliente) {
  if (lejos) { $('#err').textContent = `Estás a unos ${lejos.km} km y estos puestos entregan hasta ${lejos.radio} km.`; return; }
  $('#enviar').disabled = true; $('#enviar').firstElementChild.textContent = 'Enviando pedido…';
  try {
    const sls = partesConAlgo();
    const r = await api('/api/pedidos/grupo', { method: 'POST', body: {
      partes: sls.map((sl) => ({ puesto: sl, notas: sl === slug ? $('#notas').value.trim() || undefined : undefined,
        items: lineasDe(sl).map((l) => ({ producto_id: l.p.id, cantidad: l.c, opciones: l.sel, nota: l.nota || undefined })) })),
      cliente,
    } });
    guardar('cliente', { nombre: cliente.nombre, telefono: cliente.telefono, referencia: cliente.referencia, lat: cliente.lat, lng: cliente.lng });
    if (r.acceso) guardar('acceso', r.acceso);
    const mios = leer('misPedidos', []).filter((x) => x.token !== r.token).slice(0, 19);
    guardar('misPedidos', [{ id: r.id, token: r.token, puesto: r.partes.map((x) => x.puesto).join(' + '), color: puesto.color, total: r.total, fecha: Date.now() }, ...mios]);
    for (const sl of grupo.slugs) { guardar(`carrito:${sl}`, {}); guardar(`carrito:${sl}:op`, []); guardar(`carrito:${sl}:nota`, {}); }
    grupo = null; guardar('grupo', null);
    location.href = `/p/${encodeURIComponent(r.token)}`;
  } catch (err) {
    $('#err').textContent = err.message;
    $('#enviar').disabled = false; $('#enviar').firstElementChild.textContent = 'Hacer pedido';
    if (err.status === 409) await cargar();
  }
}


async function cargar() {
  try {
    const d = await api(`/api/puestos/${encodeURIComponent(slug)}`);
    puesto = d.puesto; productos = d.productos; envio = d.envio;
    if (!puesto.lleva_domicilio) modo = 'recoger';
    await cargarOtros();
    if (ubic) cotizarEnvio();   // ubicación de la vez pasada: el envío ya sale calculado
    for (const id of Object.keys(carrito)) if (!productos.some((p) => p.id === Number(id) && p.disponible && !tieneOp(p))) delete carrito[id];
    // Si el puesto cambió las opciones, se quita lo que ya no existe
    combos = combos.filter((k) => {
      const p = productos.find((x) => x.id === k.id && x.disponible && tieneOp(x));
      return p && k.sel.every((x) => p.opciones.some((g) => g.nombre === x.grupo && g.opciones.some((o) => o.nombre === x.opcion)));
    });
    guardar(KEY + ':op', combos);
    pintarTienda();
  } catch (e) {
    $('#info').innerHTML = `<h1>No encontramos este puesto</h1><p class="m" style="margin-top:6px">Puede que el link haya cambiado.</p><a class="btn pri blk" href="/" style="margin-top:14px">Ver lo que hay hoy</a>`;
    $('#productos').classList.add('oculto');
    if (e.status !== 404) toast(e.message);
  }
}

const c = leer('cliente', null);
// Lo de la última vez (incluida la ubicación): el envío se calcula solo y el mapa abre en su casa
if (c) {
  $('#nombre').value = c.nombre || ''; $('#telefono').value = formatoTelefono(c.telefono || ''); $('#referencia').value = c.referencia || '';
  if (c.lat != null && c.lng != null) ubic = { lat: Number(c.lat), lng: Number(c.lng) };
  // Si ya pidió antes: sus datos en una sola línea, con "Cambiar"
  if (c.nombre && String(c.telefono || '').replace(/\D/g, '').length === 10) {
    $('#datosYa').innerHTML = `<div class="datos-ya"><span>A nombre de <b>${esc(c.nombre)}</b><br><span class="m">${esc(formatoTelefono(c.telefono))}</span></span>
      <button type="button" class="ghost sm" id="cambiarDatos">Cambiar</button></div>`;
    $('#datosYa').classList.remove('oculto'); $('#datosCampos').classList.add('oculto');
  }
}
function mostrarCamposDatos() { $('#datosYa').classList.add('oculto'); $('#datosCampos').classList.remove('oculto'); }
cargar();

/* La pestaña de la sección que estás viendo se marca sola */
addEventListener('scroll', () => {
  const tabs = [...document.querySelectorAll('#secciones a')]; if (!tabs.length) return;
  let act = 0;
  document.querySelectorAll('.sec-menu').forEach((el, i) => { if (el.getBoundingClientRect().top < 140) act = i; });
  tabs.forEach((t, i) => t.classList.toggle('activa', i === act));
  const nav = $('#secciones'); nav.scrollLeft = tabs[act].offsetLeft - 16;
}, { passive: true });
