import { $, esc, api, dinero, cant, conectar, distancia, minutos, toast, ic, iniciales, fmtDistancia, Seguidor, confirmar } from './comun.js';
import { crearMapa } from './mapa.js';

const token = location.pathname.split('/').pop();
let ped = null, ubic = null, ruta = null, mapaP = null;
// Seguimiento estilo app de delivery: la moto pegada a la calle, deslizándose, y la línea acortándose
let seguidor = null, rutaSeguida = null, encuadreDe = null, ultimaUbicT = 0;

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
  const NOMBRE = { aceptado: 'Confirmado', listo: 'Listo', en_camino: 'En camino', entregado: ped.modo === 'domicilio' ? 'Entregado' : 'Recogido' };
  $('#barraEtq').style.setProperty('--n', pasos.length);
  $('#barraEtq').innerHTML = ped.estado === 'cancelado' ? '' : pasos.map((k, i) => `<span class="${i < nivel ? 'd' : i === nivel ? 'c' : ''}">${NOMBRE[k]}</span>`).join('');
}

/** La ruta solo vale si corresponde al tramo actual (hacia el puesto antes de recoger, hacia la casa después). */
const rutaVigente = () => (ruta && ped && ((ruta.tramo === 'cliente' && ped.estado === 'en_camino')
  || (ruta.tramo === 'puesto' && ['aceptado', 'listo'].includes(ped.estado))) ? ruta : null);
/** Avance del repartidor sobre la ruta vigente (o null si no hay ruta o ubicación). */
function avance() {
  const rv = rutaVigente();
  if (!rv || !ubic) return null;
  if (rutaSeguida !== rv.path) { seguidor = new Seguidor(rv.path); rutaSeguida = rv.path; }
  return seguidor.actualizar({ lat: Number(ubic.lat), lng: Number(ubic.lng) });
}
const minutosRuta = (r, pr) => ({
  min: Math.max(1, Math.round((r.duracion * (pr.restante / Math.max(r.distancia, 1))) / 60)), m: pr.restante,
});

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
  const rv = rutaVigente(), pr = rv ? avance() : null;
  if (pr && ped.estado === 'en_camino') {
    const { min, m } = minutosRuta(rv, pr);
    return m < 60 ? `${nombre} está llegando${viejo}` : `Llega en ~${min} min · ${fmtDistancia(m)}${viejo}`;
  }
  if (pr && pu && dest) return `Llega a tu casa en ~${minutosRuta(rv, pr).min + minutos(distancia(pu, dest))} min${viejo}`;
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

async function pintarMapa() {
  const hay = [ped.puesto.lat != null, ped.lat != null, !!ubic].some(Boolean);
  const visible = hay && ped.modo === 'domicilio' && !['entregado', 'cancelado'].includes(ped.estado);
  const mostrar = (si) => {
    $('#mapaCaja').classList.toggle('oculto', !si);
    $('#sinMapa').classList.toggle('oculto', si);
    $('#hoja').classList.toggle('alta', !si);
  };
  $('#icGrande').innerHTML = ic(ICONO_ESTADO[ped.estado] || 'bag', 72);
  if (!visible) { mostrar(false); return; }
  mostrar(true);                                   // el contenedor debe verse antes de crear el mapa
  mapaP ||= crearMapa($('#mapa'));
  const m = await mapaP;
  if (!m) { mostrar(false); return; }
  // La moto se pega a la calle (si el GPS está a menos de 45 m de la ruta) y se desliza hasta su nueva posición
  const pr = avance();
  const visto = pr && pr.desvio < 45 ? pr.punto : ubic;
  const ahora = Date.now();
  const ms = ultimaUbicT ? Math.min(5000, Math.max(400, ahora - ultimaUbicT)) * 0.95 : 0;
  ultimaUbicT = ahora;
  const lista = [
    m.punto('puesto', ped.puesto, '#e4126b', esc(iniciales(ped.puesto.nombre)), 34),
    m.punto('casa', { lat: ped.lat, lng: ped.lng }, '#14111a', 'Tú', 34),
    m.punto('rep', visto, '#1f6f8a', ic('moto', 18), 40, ms),
  ].filter(Boolean);
  // Lo que falta en rosa; lo recorrido en gris
  m.linea('ruta', pr ? pr.pendiente : rutaVigente()?.path || []);
  m.linea('hecha', pr ? pr.hecho : [], '#c9c4d1', false);
  // Encuadra una sola vez por tramo; después el mapa solo sigue a la moto, sin brincar
  const clave = `${ped.estado === 'en_camino' ? 'cliente' : 'puesto'}:${!!visto}`;
  if (encuadreDe !== clave) {
    m.encuadrar(lista, { top: 80, left: 50, right: 50, bottom: Math.round(innerHeight * 0.12) + 50 });
    encuadreDe = clave;
  } else if (visto) m.seguir(visto);
}

/** Lo que el cliente paga de envío (en pedidos viejos incluye el servicio que antes iba aparte). */
const envioTotal = () => Math.max(0, Number(ped.total) - Number(ped.subtotal));

/** Cómo paga el cliente; con transferencia, los datos del puesto hasta que confirme el pago. */
function cobroTxt() {
  if (ped.metodo_pago !== 'transferencia') {
    return `<p class="m" style="margin-top:6px">Pagas ${dinero(ped.total)} en efectivo ${ped.modo === 'domicilio' ? 'al repartidor' : 'al recoger'}.</p>`;
  }
  const resto = envioTotal();
  const efectivo = resto ? ` Al repartidor le pagas ${dinero(resto)} en efectivo.` : '';
  if (ped.pago_confirmado) return `<p class="m" style="margin-top:6px;color:var(--ok);font-weight:700">El puesto confirmó tu transferencia de ${dinero(ped.subtotal)} ✓</p><p class="m">${efectivo.trim()}</p>`;
  if (['cancelado', 'entregado'].includes(ped.estado) || !ped.transferencia) return '';
  const t = ped.transferencia;
  return `<div class="panel" style="margin:12px 0 0;background:var(--warn-soft)">
    <b>Transfiere ${dinero(ped.subtotal)} a ${esc(t.titular)}</b>
    <p style="margin-top:4px">${t.banco ? esc(t.banco) + ' · ' : ''}<b>${esc(t.cuenta)}</b></p>
    <button type="button" class="out sm" data-copiar="${esc(t.cuenta.replace(/\s/g, ''))}" style="margin-top:8px">Copiar cuenta</button>
    <p class="m" style="margin-top:8px">El puesto lo prepara en cuanto confirme tu pago.${efectivo}</p></div>`;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copiar]'); if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.copiar); toast('Cuenta copiada'); } catch { toast(b.dataset.copiar); }
});

function pintar() {
  $('#sub').textContent = `Pedido #${ped.id} · ${ped.puesto.nombre}`;
  $('#titulo').textContent = TITULOS[ped.estado] || '';
  $('#eta').innerHTML = eta();
  barra();
  $('#persona').innerHTML = ped.estado === 'cancelado' ? '' : persona();
  // Código de entrega: el cliente se lo dice al repartidor cuando ya tiene su pedido
  $('#codigo').innerHTML = ped.codigo ? `<div class="codigo-entrega"><span>Tu código de entrega</span><b>${esc(ped.codigo)}</b>
    <small>Dáselo al repartidor solo cuando tengas tu pedido en la mano.</small></div>` : '';
  $('#detalle').innerHTML = `${ped.items.map((i) => `<div class="linea"><span>${cant(i.cantidad, i.unidad)} ${esc(i.nombre)}</span><span>${dinero(i.importe)}</span></div>`).join('')}
    ${envioTotal() ? `<div class="linea m"><span>Envío</span><span>${dinero(envioTotal())}</span></div>` : ''}
    <div class="linea total"><span>Total</span><span>${dinero(ped.total)}</span></div>
    ${cobroTxt()}
    ${ped.modo === 'domicilio' ? `<p class="m" style="margin-top:4px">${esc(ped.direccion_entrega || '')}</p>` : ''}
    ${cancelarTxt()}
    ${['entregado', 'cancelado'].includes(ped.estado) ? `<a class="btn pri blk" href="/${esc(ped.puesto.slug)}" style="margin-top:16px">Volver a pedir</a>` : ''}`;
  pintarMapa();
}

/** Cancelar: solo mientras el puesto no lo acepta. Después, ya se está preparando. */
const MOTIVOS = {
  cliente: 'Cancelaste este pedido.',
  rechazado: 'El puesto no pudo tomar tu pedido. No se te cobró nada.',
  no_se_presento: 'No se pudo entregar: el repartidor no te encontró. Si fue un error, escríbenos por WhatsApp.',
};
function cancelarTxt() {
  if (ped.estado === 'enviado') return `<button class="out blk" id="btnCancelar" style="margin-top:14px">Cancelar pedido</button>`;
  if (['aceptado', 'listo'].includes(ped.estado)) return `<p class="m" style="margin-top:10px">El puesto ya lo está preparando, por eso ya no se puede cancelar.</p>`;
  if (ped.estado === 'cancelado' && MOTIVOS[ped.motivo]) return `<p class="m" style="margin-top:10px;font-weight:700">${MOTIVOS[ped.motivo]}</p>`;
  return '';
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('#btnCancelar'); if (!b) return;
  if (!(await confirmar({ titulo: '¿Cancelar tu pedido?', texto: 'El puesto todavía no lo acepta, así que no pierde nada.', si: 'Sí, cancelar', no: 'No, seguir', peligro: true }))) return;
  b.disabled = true;
  try { await api(`/api/seguimiento/${encodeURIComponent(token)}/cancelar`, { method: 'POST' }); toast('Pedido cancelado'); await cargar(); }
  catch (err) { toast(err.message); await cargar(); }
});

async function cargar() {
  try {
    const d = await api(`/api/seguimiento/${encodeURIComponent(token)}`);
    const antes = ped?.estado;
    ped = d.pedido; ubic = d.ubicacion; ruta = d.ruta;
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
  'pedido:pago': () => { cargar(); toast('El puesto confirmó tu pago'); },
  'repartidor:ubicacion': (u) => { if (!ped) return; ubic = u; $('#eta').innerHTML = eta(); pintarMapa(); },
  'repartidor:ruta': (r) => { if (!ped) return; ruta = r; $('#eta').innerHTML = eta(); pintarMapa(); },
});
cargar();
setInterval(() => { if (ped && !['entregado', 'cancelado'].includes(ped.estado)) cargar(); }, 30000);
