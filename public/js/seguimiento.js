import { $, esc, api, dinero, cant, conectar, distancia, minutos, toast, ic, iniciales, pinMapa } from './comun.js';

const token = location.pathname.split('/').pop();
let ped = null, ubic = null, mapa = null, capas = {}, encuadrado = false;

$('#icAtras').innerHTML = ic('back');

const TITULOS = {
  enviado: 'Esperando confirmación', aceptado: 'Preparando tu pedido', listo: 'Tu pedido está listo',
  en_camino: 'Tu pedido va en camino', entregado: '¡Entregado! Buen provecho', cancelado: 'Pedido cancelado',
};
const ICONO_ESTADO = { enviado: 'clock', aceptado: 'food', listo: 'bag', en_camino: 'bike', entregado: 'check', cancelado: 'x' };

function pasosLista() {
  return ped.modo === 'domicilio' ? ['enviado', 'aceptado', 'listo', 'en_camino', 'entregado'] : ['enviado', 'aceptado', 'listo', 'entregado'];
}

function barra() {
  const pasos = pasosLista().slice(1);            // segmentos: aceptado → … → entregado
  const nivel = pasosLista().indexOf(ped.estado);
  $('#barra').style.setProperty('--n', pasos.length);
  $('#barra').innerHTML = ped.estado === 'cancelado' ? '' : pasos.map((_, i) => `<i class="${i < nivel ? 'd' : i === nivel ? 'c' : ''}"></i>`).join('');
}

function eta() {
  const dest = ped.lat != null ? { lat: ped.lat, lng: ped.lng } : null;
  const pu = ped.puesto.lat != null ? { lat: ped.puesto.lat, lng: ped.puesto.lng } : null;
  if (ped.estado === 'enviado') return `${esc(ped.puesto.nombre)} va a confirmar tu pedido`;
  if (ped.modo === 'recoger') return ped.estado === 'listo' ? 'Pasa a recogerlo al puesto' : ped.estado === 'aceptado' ? 'Te avisamos aquí cuando esté listo' : '';
  if (!ped.repartidor || !['aceptado', 'listo', 'en_camino'].includes(ped.estado)) return ped.estado === 'aceptado' || ped.estado === 'listo' ? 'Buscando repartidor…' : '';
  const nombre = esc(ped.repartidor.nombre);
  if (!ubic) return `${nombre} tomó tu mandadito`;
  const hace = (Date.now() - new Date(ubic.actualizado || ubic.t || Date.now()).getTime()) / 60000;
  const viejo = hace > 2 ? ` · ubicación de hace ${Math.round(hace)} min` : '';
  if (ped.estado === 'en_camino' && dest) {
    const m = distancia(ubic, dest);
    return m < 60 ? `${nombre} está llegando${viejo}` : `Llega en ~${minutos(m)} min${viejo}`;
  }
  if (pu && dest) return `Llega a tu casa en ~${minutos(distancia(ubic, pu) + distancia(pu, dest))} min${viejo}`;
  return `${nombre} va por tu pedido${viejo}`;
}

function persona() {
  if (ped.repartidor && ['aceptado', 'listo', 'en_camino', 'entregado'].includes(ped.estado) && ped.modo === 'domicilio') {
    return `<div class="persona"><span class="avatar" style="background:#1f6f8a">${esc((ped.repartidor.nombre.trim()[0] || 'R').toUpperCase())}</span>
      <div class="txt"><b>${esc(ped.repartidor.nombre)}</b><p class="m">Tu repartidor de Mandi Express</p></div>${ic('bike', 26)}</div>`;
  }
  return `<div class="persona"><span class="avatar" style="background:var(--brand)">${esc(iniciales(ped.puesto.nombre))}</span>
    <div class="txt"><b>${esc(ped.puesto.nombre)}</b><p class="m">${ped.modo === 'recoger' ? 'Recoges en el puesto' : 'Prepara tu pedido'}</p></div>
    <a class="btn redondo" href="/${esc(ped.puesto.slug)}" aria-label="Ver el puesto">${ic('store', 20)}</a></div>`;
}

function pintarMapa() {
  const pts = [ped.puesto.lat != null && ped.puesto, ped.lat != null && { lat: ped.lat, lng: ped.lng }, ubic].filter(Boolean);
  const visible = !!window.L && pts.length > 0 && ped.modo === 'domicilio' && !['entregado', 'cancelado'].includes(ped.estado);
  $('#mapa').classList.toggle('oculto', !visible);
  $('#sinMapa').classList.toggle('oculto', visible);
  $('#hoja').classList.toggle('alta', !visible);
  $('#icGrande').innerHTML = ic(ICONO_ESTADO[ped.estado] || 'bag', 72);
  if (!visible) return;
  if (!mapa) {
    mapa = L.map('mapa', { zoomControl: false, attributionControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa);
  }
  const punto = (k, ll, color, txt, tam) => {
    if (!ll || ll.lat == null) return null;
    const pos = [ll.lat, ll.lng];
    if (capas[k]) capas[k].setLatLng(pos);
    else capas[k] = L.marker(pos, { icon: pinMapa(color, txt, tam) }).addTo(mapa);
    return pos;
  };
  const lista = [
    punto('puesto', ped.puesto, '#e4126b', esc(iniciales(ped.puesto.nombre)), 34),
    punto('casa', { lat: ped.lat, lng: ped.lng }, '#14111a', 'Tú', 34),
    punto('rep', ubic, '#1f6f8a', ic('bike', 18), 40),
  ].filter(Boolean);
  if (!encuadrado || lista.length > 1) {
    // Deja espacio abajo para la hoja que tapa parte del mapa
    if (lista.length === 1) mapa.setView(lista[0], 16);
    else mapa.fitBounds(lista, { paddingTopLeft: [50, 80], paddingBottomRight: [50, Math.round(innerHeight * 0.12) + 50], maxZoom: 17 });
    encuadrado = true;
  }
}

function pintar() {
  $('#sub').textContent = `Pedido #${ped.id} · ${ped.puesto.nombre}`;
  $('#titulo').textContent = TITULOS[ped.estado] || '';
  $('#eta').innerHTML = eta();
  barra();
  $('#persona').innerHTML = ped.estado === 'cancelado' ? '' : persona();
  $('#detalle').innerHTML = `${ped.items.map((i) => `<div class="linea"><span>${cant(i.cantidad, i.unidad)} ${esc(i.nombre)}</span><span>${dinero(i.importe)}</span></div>`).join('')}
    ${ped.envio ? `<div class="linea m"><span>Envío</span><span>${dinero(ped.envio)}</span></div>` : ''}
    <div class="linea total"><span>Total</span><span>${dinero(ped.total)}</span></div>
    <p class="m" style="margin-top:6px">Pago: ${esc(ped.metodo_pago)}${ped.modo === 'domicilio' ? ' · ' + esc(ped.direccion_entrega || '') : ''}</p>
    ${['entregado', 'cancelado'].includes(ped.estado) ? `<a class="btn pri blk" href="/${esc(ped.puesto.slug)}" style="margin-top:16px">Volver a pedir</a>` : ''}`;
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
