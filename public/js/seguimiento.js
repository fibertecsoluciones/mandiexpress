import { $, esc, api, dinero, cant, conectar, distancia, minutos, toast, ic, iniciales, fmtDistancia, Seguidor, confirmar, abrirChat, textoOpciones, invitarInstalar, filaCopiar, notaItem , tarjetaAvisos } from './comun.js';
import { crearMapa } from './mapa.js';

const token = location.pathname.split('/').pop();
tarjetaAvisos('#detalle', { titulo: 'Te avisamos de tu pedido', texto: 'Recibe una notificación cuando lo acepten, cuando vaya en camino y cuando llegue.', token });
let ped = null, ubic = null, ruta = null, mapaP = null;
// Seguimiento estilo app de delivery: la moto pegada a la calle, deslizándose, y la línea acortándose
let seguidor = null, rutaSeguida = null, encuadreDe = null, ultimaUbicT = 0;

$('#icAtras').innerHTML = ic('back');

const TITULOS = {
  enviado: 'Esperando confirmación', aceptado: 'Preparando tu pedido', listo: 'Tu pedido está listo',
  en_camino: 'Tu pedido va en camino', entregado: '¡Entregado! Buen provecho', cancelado: 'Pedido cancelado',
};
const ICONO_ESTADO = { enviado: 'clock', aceptado: 'food', listo: 'bag', en_camino: 'bike', entregado: 'check', cancelado: 'x' };

const libre = () => ped?.tipo === 'libre';
// Mandadito libre: no hay puesto que confirme; sale directo a los repartidores
const TITULOS_LIBRE = {
  listo: () => (ped.repartidor ? `${ped.repartidor.nombre} va por tu mandadito` : 'Buscando repartidor…'),
  en_camino: () => 'Tu mandadito va en camino', entregado: () => '¡Mandadito entregado!', cancelado: () => 'Mandadito cancelado',
};

function pasosLista() {
  if (libre()) return ['listo', 'en_camino', 'entregado'];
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
  const aprox = ped.estado === 'aceptado' && ped.listo_estimado && new Date(ped.listo_estimado) > new Date()
    ? `Listo aprox. a las ${new Date(ped.listo_estimado).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })}` : '';
  if (ped.modo === 'recoger') return ped.estado === 'listo' ? 'Pasa a recogerlo al puesto' : ped.estado === 'aceptado' ? (aprox ? `${aprox}. Te avisamos aquí.` : 'Te avisamos aquí cuando esté listo') : '';
  if (aprox && !ped.repartidor) return aprox;
  if (ped.entrega_puesto) return etaPuesto(dest);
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

/** Pedido que entrega el puesto con su gente: ubicación en vivo si quien entrega abrió el link. */
function etaPuesto(dest) {
  const quien = esc(ped.puesto.nombre);
  if (['aceptado', 'listo'].includes(ped.estado)) return `${quien} lo está preparando y te lo lleva`;
  if (ped.estado !== 'en_camino') return '';
  if (!ubic || !dest) return `${quien} ya va en camino con tu pedido`;
  const hace = (Date.now() - new Date(ubic.actualizado || ubic.t || Date.now()).getTime()) / 60000;
  const viejo = hace > 2 ? ` · ubicación de hace ${Math.round(hace)} min` : '';
  const m = distancia(ubic, dest);
  return m < 60 ? `Ya está llegando${viejo}` : `Llega en ~${minutos(m)} min${viejo}`;
}

/** Botón de chat con el repartidor (con globito de mensajes nuevos). */
let sinLeer = 0, chat = null;
const botonChat = () => (ped.chat ? `<button class="btn redondo" id="btnChat" aria-label="Chat de tu pedido" style="position:relative">${ic('chat', 20)}${sinLeer ? `<span class="punto-nuevo" style="position:absolute;top:-4px;right:-4px">${sinLeer}</span>` : ''}</button>` : '');
function persona() {
  if (libre() && !ped.repartidor) {
    return `<div class="persona"><span class="avatar" style="background:var(--brand)">M</span>
      <div class="txt"><b>Mandadito</b><p class="m">Buscando un repartidor cerca</p></div>${ic('bike', 26)}</div>`;
  }
  if (ped.entrega_puesto && ['aceptado', 'listo', 'en_camino', 'entregado'].includes(ped.estado)) {
    return `<div class="persona"><span class="avatar" style="background:var(--brand)">${esc(iniciales(ped.puesto.nombre))}</span>
      <div class="txt"><b>${esc(ped.puesto.nombre)}</b><p class="m">${ped.estado === 'en_camino' ? 'Te lo entrega el mismo puesto' : 'El puesto te lo entrega'}</p></div>
      ${botonChat() || `<a class="btn redondo" href="/${esc(ped.puesto.slug)}" aria-label="Ver el puesto">${ic('store', 20)}</a>`}</div>`;
  }
  if (ped.repartidor && ['aceptado', 'listo', 'en_camino', 'entregado'].includes(ped.estado) && ped.modo === 'domicilio') {
    const enCurso = ['aceptado', 'listo', 'en_camino'].includes(ped.estado);
    return `<div class="persona">${ped.repartidor.foto && enCurso
      ? `<span class="avatar" style="background:#1f6f8a center/cover no-repeat;background-image:url(/api/seguimiento/${encodeURIComponent(token)}/foto-repartidor)" role="img" aria-label="Foto de ${esc(ped.repartidor.nombre)}"></span>`
      : `<span class="avatar" style="background:#1f6f8a">${esc((ped.repartidor.nombre.trim()[0] || 'R').toUpperCase())}</span>`}
      <div class="txt"><b>${esc(ped.repartidor.nombre)}</b><p class="m">Tu repartidor de Mandi Express</p></div>${botonChat() || ic('bike', 26)}</div>`;
  }
  return `<div class="persona"><span class="avatar" style="background:var(--brand)">${esc(iniciales(ped.puesto.nombre))}</span>
    <div class="txt"><b>${esc(ped.puesto.nombre)}</b><p class="m">${ped.modo === 'recoger' ? 'Recoges en el puesto' : 'Prepara tu pedido'}</p></div>
    ${botonChat() || `<a class="btn redondo" href="/${esc(ped.puesto.slug)}" aria-label="Ver el puesto">${ic('store', 20)}</a>`}</div>`;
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
    <b>Transfiere ${dinero(ped.subtotal)}</b>
    <div class="datos-copiar">${t.banco ? `<div class="fila-copiar"><span class="m">Banco</span><b>${esc(t.banco)}</b></div>` : ''}${filaCopiar('Cuenta o tarjeta', t.cuenta)}${filaCopiar('Beneficiario', t.titular)}${filaCopiar('Monto', dinero(ped.subtotal), String(Number(ped.subtotal)))}</div>
    <p class="m" style="margin-top:8px">El puesto lo prepara en cuanto confirme tu pago.${efectivo}</p></div>`;
}

function pintar() {
  $('#sub').textContent = `Pedido #${ped.id} · ${libre() ? 'Mandadito' : ped.partes ? ped.partes.filter((x) => x.estado !== 'cancelado').map((x) => x.puesto.nombre).join(' + ') : ped.puesto.nombre}`;
  $('#titulo').textContent = libre() ? (TITULOS_LIBRE[ped.estado]?.() || '') : TITULOS[ped.estado] || '';
  $('#eta').innerHTML = eta();
  barra();
  $('#persona').innerHTML = ped.estado === 'cancelado' ? '' : persona();
  // Código de entrega: el cliente se lo dice al repartidor cuando ya tiene su pedido
  $('#codigo').innerHTML = ped.codigo ? `<div class="codigo-entrega"><span>Tu código de entrega</span><b>${esc(ped.codigo)}</b>
    <small>Dáselo al repartidor solo cuando tengas tu pedido en la mano.</small></div>` : '';
  $('#detalle').innerHTML = `${libre() ? detalleLibre() : ped.partes ? detalleGrupo() : ped.items.map((i) => `<div class="linea"><span>${cant(i.cantidad, i.unidad)} ${esc(i.nombre)}${i.opciones?.length ? `<span class="opc-linea">${esc(textoOpciones(i.opciones))}</span>` : ''}${notaItem(i)}</span><span>${dinero(i.importe)}</span></div>`).join('')
    + (ped.entrega_puesto ? `<div class="linea m"><span>Envío del puesto</span><span>${envioTotal() ? dinero(envioTotal()) : 'Gratis'}</span></div>`
      : envioTotal() ? `<div class="linea m"><span>Envío</span><span>${dinero(envioTotal())}</span></div>`
      : ped.modo === 'domicilio' ? `<div class="linea m"><span>Envío</span><span>Gratis</span></div>` : '')
    + `<div class="linea total"><span>Total</span><span>${dinero(ped.total)}</span></div>`}
    ${cobroTxt()}
    ${ped.modo === 'domicilio' ? `<p class="m" style="margin-top:4px">${esc(ped.direccion_entrega || '')}</p>` : ''}
    ${cancelarTxt()}
    ${calificarTxt()}
    ${['entregado', 'cancelado'].includes(ped.estado) ? `<a class="btn pri blk" href="${libre() ? '/mandadito' : `/${esc(ped.puesto.slug)}`}" style="margin-top:16px">${libre() ? 'Pedir otro mandadito' : 'Volver a pedir'}</a>` : ''}`;
  if (chat && !ped.chat) { chat.cerrar(); chat = null; }
  pintarMapa();
}

/** Cancelar: solo mientras el puesto no lo acepta. Después, ya se está preparando. */
const MOTIVOS = {
  cliente: 'Cancelaste este pedido.',
  rechazado: 'El puesto no pudo tomar tu pedido. No se te cobró nada.',
  no_se_presento: 'No se pudo entregar: no te encontraron en tu domicilio. Si fue un error, escríbenos por WhatsApp.',
};
// Respaldo: si el puesto no ve su panel, el cliente le puede avisar por WhatsApp (solo en el celular que pidió)
const waRespaldo = () => { try { return sessionStorage.getItem(`wa:${token}`); } catch { return null; } };
function cancelarTxt() {
  const wa = ped.estado === 'enviado' && !libre() && waRespaldo();
  return (wa ? `<a class="btn out blk" href="${esc(wa)}" target="_blank" rel="noopener" style="margin-top:14px">${ic('chat', 18)}¿El puesto no contesta? Avísale por WhatsApp</a>` : '') + cancelarTxtBase();
}
function cancelarTxtBase() {
  if (libre()) {
    if (ped.estado === 'listo' && !ped.repartidor) return `<button class="out blk" id="btnCancelar" style="margin-top:14px">Cancelar mandadito</button>`;
    if (ped.estado === 'cancelado' && MOTIVOS[ped.motivo]) return `<p class="m" style="margin-top:10px;font-weight:700">${MOTIVOS[ped.motivo]}</p>`;
    return '';
  }
  if (ped.estado === 'enviado') return `<button class="out blk" id="btnCancelar" style="margin-top:14px">Cancelar pedido</button>`;
  if (['aceptado', 'listo'].includes(ped.estado)) return `<p class="m" style="margin-top:10px">El puesto ya lo está preparando, por eso ya no se puede cancelar.</p>`;
  if (ped.entrega_puesto && ped.estado === 'en_camino') {
    return ped.no_llego ? `<p class="m" style="margin-top:10px;font-weight:700">Avisamos al puesto y a Mandi que no te ha llegado. Te van a contactar.</p>`
      : `<button class="out blk" id="btnNoLlego" style="margin-top:14px">No me llegó</button>`;
  }
  if (ped.estado === 'cancelado' && MOTIVOS[ped.motivo]) return `<p class="m" style="margin-top:10px;font-weight:700">${MOTIVOS[ped.motivo]}</p>`;
  return '';
}
/** Varios puestos en un solo envío: lo de cada puesto, y un solo envío. */
const EST_PARTE = { enviado: ['info', 'Por confirmar'], aceptado: ['info', 'Preparando'], listo: ['ok', 'Listo'], en_camino: ['brand', 'Recogido'], entregado: ['ok', 'Entregado'], cancelado: ['no', 'No pudo'] };
function detalleGrupo() {
  return ped.partes.map((x) => `<div style="display:flex;justify-content:space-between;align-items:center;margin:10px 0 4px"><b>${esc(x.puesto.nombre)}</b><span class="chip ${EST_PARTE[x.estado][0]}">${EST_PARTE[x.estado][1]}</span></div>
    ${x.items.map((i) => `<div class="linea ${x.estado === 'cancelado' ? 'm' : ''}"><span>${cant(i.cantidad, i.unidad)} ${esc(i.nombre)}${i.opciones?.length ? `<span class="opc-linea">${esc(textoOpciones(i.opciones))}</span>` : ''}${notaItem(i)}</span><span>${x.estado === 'cancelado' ? '<s>' : ''}${dinero(i.importe)}${x.estado === 'cancelado' ? '</s>' : ''}</span></div>`).join('')}`).join('')
    + `<div class="linea m"><span>Envío (un solo viaje)</span><span>${dinero(ped.envio)}</span></div>
    <div class="linea total"><span>Total</span><span>${dinero(ped.total)}</span></div>`;
}

/** Mandadito libre: qué se pidió, dónde, cuánto puede gastar y cuánto gastó. */
function detalleLibre() {
  const compra = Number(ped.compra_max) > 0;
  return `<p class="mandado-txt">${esc(ped.mandado || '')}</p>
    <p class="m" style="margin-top:8px">${ic('pin', 16)} Se recoge en: <b>${esc(ped.puesto.direccion || '')}</b></p>
    ${compra ? (ped.compra_real != null
      ? `<div class="linea" style="margin-top:8px"><span>Compra (con ticket)</span><span>${dinero(ped.compra_real)}</span></div>`
      : `<p class="m" style="margin-top:8px">El repartidor puede gastar hasta <b>${dinero(ped.compra_max)}</b>. Le pagas lo que diga el ticket.</p>`) : ''}
    <div class="linea m"><span>Envío</span><span>${dinero(ped.envio)}</span></div>
    <div class="linea total"><span>Total</span><span>${compra && ped.compra_real == null ? `${dinero(ped.envio)} + compra` : dinero(ped.total)}</span></div>`;
}

/* ---------- calificar al recibir ---------- */
const calif = { puesto: 0, repartidor: 0 };
const filaEstrellas = (k) => `<div class="estrellas-sel" role="radiogroup">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-estrella="${k}" data-n="${n}" class="${calif[k] >= n ? 'on' : ''}" aria-label="${n} estrella${n > 1 ? 's' : ''}" aria-pressed="${calif[k] === n}">★</button>`).join('')}</div>`;
function calificarTxt() {
  if (ped.estado !== 'entregado' || ped.calificado == null) return '';
  if (ped.calificado) return `<p class="m" style="margin-top:14px;text-align:center">¡Gracias por calificar! ★</p>`;
  return `<div class="calif-caja" id="califCaja"><b>¿Cómo te fue?</b>
    ${libre() ? '' : `<h3>${esc(ped.puesto.nombre)}</h3>${filaEstrellas('puesto')}`}
    ${ped.repartidor ? `<h3>${esc(ped.repartidor.nombre)}, tu repartidor</h3>${filaEstrellas('repartidor')}` : ''}
    <textarea id="califTxt" maxlength="300" placeholder="¿Algo que nos quieras contar? (opcional)" style="margin-top:10px"></textarea>
    <button class="pri blk" id="califEnviar" style="margin-top:10px">Enviar calificación</button></div>`;
}

document.addEventListener('click', async (e) => {
  const st = e.target.closest('[data-estrella]');
  if (st) {
    calif[st.dataset.estrella] = Number(st.dataset.n);
    st.parentElement.outerHTML = filaEstrellas(st.dataset.estrella);
    return;
  }
  if (e.target.closest('#califEnviar')) {
    if (!calif.puesto && !calif.repartidor) { toast('Toca las estrellas para calificar'); return; }
    try {
      await api(`/api/seguimiento/${encodeURIComponent(token)}/calificar`, { method: 'POST', body: {
        puesto: calif.puesto || undefined, repartidor: calif.repartidor || undefined, comentario: $('#califTxt').value.trim() || undefined } });
      toast('¡Gracias! Tu opinión ayuda a tu colonia'); await cargar();
    } catch (err) { toast(err.message); }
    return;
  }
  if (e.target.closest('#btnChat')) {
    sinLeer = 0; $('#persona').innerHTML = persona();
    chat = await abrirChat({ titulo: ped.repartidor && !ped.entrega_puesto && ['listo', 'en_camino'].includes(ped.estado) ? `Chat con ${ped.repartidor.nombre}` : `Chat con ${ped.puesto?.nombre || 'el puesto'}`, url: `/api/seguimiento/${encodeURIComponent(token)}/chat`, yo: 'cliente',
      rapidos: ['Ya salgo', 'Toca el timbre', 'Déjalo con el vigilante'], alCerrar: () => { chat = null; } });
    return;
  }
  const nl = e.target.closest('#btnNoLlego');
  if (nl) {
    if (!(await confirmar({ titulo: '¿No te ha llegado tu pedido?', texto: 'Le avisamos al puesto y a Mandi para que te contacten.', si: 'Sí, avisar', no: 'Regresar' }))) return;
    nl.disabled = true;
    try { await api(`/api/seguimiento/${encodeURIComponent(token)}/no-llego`, { method: 'POST' }); toast('Listo, ya les avisamos'); await cargar(); }
    catch (err) { toast(err.message); nl.disabled = false; }
    return;
  }
  const b = e.target.closest('#btnCancelar'); if (!b) return;
  if (!(await confirmar({ titulo: libre() ? '¿Cancelar tu mandadito?' : '¿Cancelar tu pedido?', texto: libre() ? 'Ningún repartidor lo ha tomado todavía.' : 'El puesto todavía no lo acepta, así que no pierde nada.', si: 'Sí, cancelar', no: 'No, seguir', peligro: true }))) return;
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
  'chat:nuevo': ({ mensaje }) => {
    if (mensaje.de === 'cliente') return;
    if (chat?.abierto()) { chat.agregar(mensaje); return; }
    sinLeer++; if (ped) $('#persona').innerHTML = persona();
    toast(`${ped?.repartidor?.nombre || 'Tu repartidor'}: ${mensaje.texto}`);
    if (navigator.vibrate) navigator.vibrate(60);
  },
  'pedido:pago': () => { cargar(); toast('El puesto confirmó tu pago'); },
  'repartidor:ubicacion': (u) => { if (!ped) return; ubic = u; $('#eta').innerHTML = eta(); pintarMapa(); },
  'repartidor:ruta': (r) => { if (!ped) return; ruta = r; $('#eta').innerHTML = eta(); pintarMapa(); },
});
cargar();
setInterval(() => { if (ped && !['entregado', 'cancelado'].includes(ped.estado)) cargar(); }, 30000);

// Recién pedido (viene directo del puesto): se le confirma y se le invita a agregar Mandi a su inicio
try {
  if (sessionStorage.getItem('recienPedido') === token) {
    sessionStorage.removeItem('recienPedido');
    toast('¡Pedido enviado! Aquí lo sigues en vivo');
    invitarInstalar($('#instalar'));
  }
} catch { /* */ }
