import { $, esc, api, dinero, conectar, iniciales, ic, CATEGORIAS, navCliente, esqueleto, invitarInstalar } from './comun.js';

let cat = '', puestos = [], q = '';
const ENVIO_TXT = (p) => (p.lleva_domicilio ? 'Envío a domicilio' : 'Solo para recoger');

$('#nav').innerHTML = navCliente('inicio');
$('#icBuscar').innerHTML = ic('search');
$('#icBici').innerHTML = ic('bike', 30);
$('#loc').innerHTML = `${ic('pin', 18)}<span>Tu colonia</span>`;

function pintarCats() {
  $('#cats').innerHTML = CATEGORIAS.map(([k, l, i]) => `<button class="cat" data-cat="${k}" aria-pressed="${cat === k}"><span class="bola">${ic(i, 26)}</span>${l}</button>`).join('');
}

function coincide(p) {
  if (!q) return true;
  const t = q.toLowerCase();
  return p.nombre.toLowerCase().includes(t) || p.productos.some((x) => x.nombre.toLowerCase().includes(t));
}

function pintar() {
  const lista = puestos.filter(coincide);
  const abiertos = lista.filter((p) => p.abierto_hoy).length;
  $('#tituloLista').textContent = q ? 'Resultados' : 'Abiertos ahora';
  $('#conteo').textContent = `${abiertos} abierto${abiertos === 1 ? '' : 's'}`;
  $('#banner').classList.toggle('oculto', !!q);
  $('#tiendas').innerHTML = lista.map((p) => {
    const desde = p.productos.length ? Math.min(...p.productos.map((x) => x.precio)) : null;
    return `<a class="tienda ${p.abierto_hoy ? '' : 'cerrada'}" href="/${esc(p.slug)}">
      <div class="portada" style="background-color:${esc(p.color)}${p.foto_id ? `;background-image:url(/img/p/${p.foto_id});background-size:cover;background-position:center` : ''}">
        <span class="badge chip ${p.abierto_hoy ? 'ok' : 'no'}">${p.abierto_hoy ? 'Abierto' : 'Cerrado hoy'}</span>
        <span class="ini" style="color:${esc(p.color)}">${esc(iniciales(p.nombre))}</span>
      </div>
      <div class="cuerpo">
        <h3>${esc(p.nombre)}</h3>
        <p class="m" style="margin-top:2px">${esc(p.productos.slice(0, 3).map((x) => x.nombre).join(' · ') || 'Sin productos por ahora')}</p>
        <div class="meta">
          ${p.horario ? `<span>${ic('clock', 16)}${esc(p.horario)}</span>` : ''}
          <span>${ic(p.lleva_domicilio ? 'bike' : 'store', 16)}${ENVIO_TXT(p)}</span>
          ${desde != null ? `<span>${ic('money', 16)}Desde ${dinero(desde)}</span>` : ''}
        </div>
      </div></a>`;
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

$('#tiendas').innerHTML = esqueleto(3, 'tienda');
pintarCats();
cargar();
pedidoEnCurso();
setInterval(pedidoEnCurso, 30000);
conectar({ tipo: 'hoy' }, { 'puesto:cambio': cargar });

// Quien ya pidió alguna vez ve la invitación a agregar Mandi a su pantalla de inicio
try { if ((JSON.parse(localStorage.getItem('misPedidos')) || []).length) setTimeout(() => invitarInstalar($('#instalar')), 1500); } catch { /* */ }
