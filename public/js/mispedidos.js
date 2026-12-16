import { $, esc, api, dinero, ic, iniciales, navCliente, ESTADOS } from './comun.js';

$('#nav').innerHTML = navCliente('pedidos');

let mios = [];
try { mios = JSON.parse(localStorage.getItem('misPedidos')) || []; } catch { /* sin almacenamiento */ }

const CHIP = { enviado: 'warn', aceptado: 'info', listo: 'info', en_camino: 'brand', entregado: 'ok', cancelado: 'no' };

function fila(p, estado) {
  const fecha = new Date(p.fecha).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
  return `<a class="fila-pedido" href="/p/${esc(p.token)}">
    <span class="avatar" style="background:${esc(p.color || '#e4126b')};border-radius:14px">${esc(iniciales(p.puesto))}</span>
    <span class="txt"><b>${esc(p.puesto)}</b><br><span class="m">Pedido #${p.id} · ${fecha}${p.total ? ' · ' + dinero(p.total) : ''}</span></span>
    ${estado ? `<span class="chip ${CHIP[estado] || ''}">${ESTADOS[estado]}</span>` : ''}</a>`;
}

async function cargar() {
  if (!mios.length) {
    $('#lista').innerHTML = `<div class="vacio">${ic('receipt', 48)}<p><b>Aún no tienes pedidos</b></p><p class="m" style="margin:6px 0 18px">Lo que pidas desde este celular aparecerá aquí.</p><a class="btn pri" href="/">Ver lo que hay hoy</a></div>`;
    return;
  }
  $('#lista').innerHTML = mios.map((p) => fila(p)).join('');
  // Estado actual de cada pedido. Los que ya no existen en Mandi (borrados) se quitan de este celular.
  const BORRADO = Symbol('borrado');
  const estados = await Promise.all(mios.map((p) => api(`/api/seguimiento/${encodeURIComponent(p.token)}`)
    .then((d) => d.pedido.estado).catch((e) => (e.status === 404 ? BORRADO : null))));
  const quedan = mios.filter((_, i) => estados[i] !== BORRADO);
  if (quedan.length !== mios.length) {
    const est = estados.filter((x) => x !== BORRADO);
    mios = quedan;
    try { localStorage.setItem('misPedidos', JSON.stringify(mios)); } catch { /* sin almacenamiento */ }
    if (!mios.length) { cargar(); return; }
    $('#lista').innerHTML = mios.map((p, i) => fila(p, est[i])).join('');
    return;
  }
  $('#lista').innerHTML = mios.map((p, i) => fila(p, estados[i])).join('');
}
cargar();
