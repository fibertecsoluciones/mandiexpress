import { $, esc, api, dinero, cant, conectar, distancia, minutos, toast } from './comun.js';

const token = location.pathname.split('/').pop();
let ped = null, ubic = null, mapa = null, capas = {};

const TITULOS = {
  enviado: 'Esperando que el vendedor lo acepte', aceptado: 'Lo están preparando', listo: 'Tu pedido está listo',
  en_camino: 'Va en camino', entregado: 'Entregado. ¡Buen provecho!', cancelado: 'El pedido fue cancelado',
};

function pasos() {
  const dom = ped.modo === 'domicilio';
  const lista = [['enviado', 'Pedido enviado'], ['aceptado', 'Aceptado por el vendedor'], ['listo', 'Listo']]
    .concat(dom ? [['en_camino', `En camino${ped.repartidor ? ' con ' + esc(ped.repartidor.nombre) : ''}`], ['entregado', 'Entregado']] : [['entregado', 'Recogido']]);
  const orden = lista.map((x) => x[0]);
  const nivel = orden.indexOf(ped.estado);
  return lista.map(([k, l], i) => {
    const hecho = ped.estado !== 'cancelado' && i <= nivel;
    const actual = !hecho && i === nivel + 1 && ped.estado !== 'cancelado';
    return `<li class="${hecho ? 'd' : actual ? 'c' : ''}"><i>${hecho ? '✓' : ''}</i>${l}</li>`;
  }).join('');
}

function eta() {
  const dest = ped.lat != null ? { lat: ped.lat, lng: ped.lng } : null;
  const pu = ped.puesto.lat != null ? { lat: ped.puesto.lat, lng: ped.puesto.lng } : null;
  if (!ped.repartidor || !['aceptado', 'listo', 'en_camino'].includes(ped.estado)) return '';
  const nombre = esc(ped.repartidor.nombre);
  if (!ubic) return `${nombre} tomó tu mandadito`;
  const hace = (Date.now() - new Date(ubic.actualizado || ubic.t || Date.now()).getTime()) / 60000;
  const viejo = hace > 2 ? ` · última ubicación hace ${Math.round(hace)} min` : '';
  if (ped.estado === 'en_camino' && dest) {
    const m = distancia(ubic, dest);
    return m < 60 ? `${nombre} está llegando${viejo}` : `${nombre} llega en ~${minutos(m)} min${viejo}`;
  }
  if (pu && dest) return `${nombre} va por tu pedido · llega a tu casa en ~${minutos(distancia(ubic, pu) + distancia(pu, dest))} min${viejo}`;
  return `${nombre} va por tu pedido${viejo}`;
}

function pintarMapa() {
  const visible = ped.modo === 'domicilio' && ['aceptado', 'listo', 'en_camino'].includes(ped.estado) && ped.repartidor && window.L;
  $('#mapa').classList.toggle('oculto', !visible);
  if (!visible) return;
  if (!mapa) {
    mapa = L.map('mapa', { zoomControl: false, attributionControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa);
  }
  const punto = (k, ll, color, txt) => {
    if (!ll || ll.lat == null) return null;
    const pos = [ll.lat, ll.lng];
    if (capas[k]) capas[k].setLatLng(pos);
    else capas[k] = L.circleMarker(pos, { radius: k === 'rep' ? 10 : 8, color: '#fff', weight: 3, fillColor: color, fillOpacity: 1 }).addTo(mapa).bindTooltip(txt);
    return pos;
  };
  const pts = [
    punto('puesto', ped.puesto, '#b5135f', esc(ped.puesto.nombre)),
    punto('casa', { lat: ped.lat, lng: ped.lng }, '#22121a', 'Tu casa'),
    punto('rep', ubic, '#1f6f8a', ped.repartidor ? esc(ped.repartidor.nombre) : 'Repartidor'),
  ].filter(Boolean);
  if (pts.length === 1) mapa.setView(pts[0], 16);
  else if (pts.length) mapa.fitBounds(pts, { padding: [40, 40], maxZoom: 17 });
}

function pintar() {
  $('#sub').textContent = `Pedido #${ped.id} · ${ped.puesto.nombre}`;
  $('#titulo').textContent = TITULOS[ped.estado] || '';
  $('#eta').innerHTML = eta();
  $('#pasos').innerHTML = pasos();
  $('#detalle').innerHTML = `${ped.items.map((i) => `<div class="tot"><span>${cant(i.cantidad, i.unidad)} ${esc(i.nombre)}</span><span>${dinero(i.importe)}</span></div>`).join('')}
    ${ped.envio ? `<div class="tot m"><span>Envío</span><span>${dinero(ped.envio)}</span></div>` : ''}
    <div class="tot b"><span>Total</span><span>${dinero(ped.total)}</span></div>
    <p class="m">Pago: ${esc(ped.metodo_pago)} · ${ped.modo === 'domicilio' ? 'Entrega en ' + esc(ped.direccion_entrega || '') : 'Recoges en el puesto'}</p>
    ${ped.estado === 'entregado' || ped.estado === 'cancelado' ? `<a class="btn pri blk" href="/${esc(ped.puesto.slug)}">Volver a pedir</a>` : ''}`;
  pintarMapa();
}

async function cargar() {
  try {
    const d = await api(`/api/seguimiento/${encodeURIComponent(token)}`);
    const antes = ped?.estado;
    ped = d.pedido; ubic = d.ubicacion;
    pintar();
    if (antes && antes !== ped.estado) {
      toast(TITULOS[ped.estado]);
      if (navigator.vibrate) navigator.vibrate(200);
    }
  } catch (e) {
    $('#sub').textContent = e.message;
  }
}

conectar({ tipo: 'pedido', token }, {
  'pedido:estado': cargar,
  'repartidor:ubicacion': (u) => { if (!ped) return; ubic = u; $('#eta').innerHTML = eta(); pintarMapa(); },
});
cargar();
setInterval(() => { if (ped && !['entregado', 'cancelado'].includes(ped.estado)) cargar(); }, 30000);
