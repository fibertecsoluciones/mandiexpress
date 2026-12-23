import { $, esc, api, dinero, cant, toast, conectar, requiereRol, salir, ESTADOS, ic, confirmar, haceCuanto, timbre, activarSonido, sonidoActivo, hoja, estrellas, textoOpciones, reducirFoto as fotoDataUrl, metaTxt, comprobanteHtml, funciones, datosCopiables, iniciales, montarVerificacion, abrirChat, notaItem , tarjetaAvisos } from './comun.js';
const sinLeerP = {}; let chatP = null, chatPid = null;   // chat de cada pedido con el cliente
let F = {}; funciones.then((f) => { F = f; if (puesto) pintarPropio(); });
import { elegirUbicacion, crearMapa } from './mapa.js';

let puesto, productos = [], pedidos = [], propios = [], editando = null, domicilio = true, calif = null;
let llamados = [], enRuta = false, cuotaLlamado = 2;

const usuario = await requiereRol('vendedor');
tarjetaAvisos('#pedidos', { titulo: 'Que no se te pase ningún pedido', texto: 'Activa los avisos y te llega una notificación aunque tengas Mandi cerrada o el celular bloqueado.' });
$('#salir').innerHTML = ic('logout', 20);
$('#salir').addEventListener('click', async () => {
  const activos = pedidos.filter((p) => ['enviado', 'aceptado', 'listo'].includes(p.estado)).length;
  if (activos && !(await confirmar({ titulo: '¿Salir de tu puesto?', texto: `Tienes ${activos} pedido${activos > 1 ? 's' : ''} sin terminar. Si sales, no te van a sonar los pedidos nuevos.`, si: 'Salir de todos modos' }))) return;
  salir();
});
$('#icPed').innerHTML = ic('receipt', 24);
$('#icMenu').innerHTML = ic('menu', 24);
$('#icAj').innerHTML = ic('store', 24);

/* ---------- pestañas (barra inferior) ---------- */
document.querySelector('.nav').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  for (const t of document.querySelectorAll('[data-tab]')) t.setAttribute('aria-selected', t === b);
  $('#tPedidos').classList.toggle('oculto', b.dataset.tab !== 'pedidos');
  $('#tProductos').classList.toggle('oculto', b.dataset.tab !== 'productos');
  $('#tAjustes').classList.toggle('oculto', b.dataset.tab !== 'ajustes');
  scrollTo(0, 0);
});

/* ---------- puesto ---------- */
const miLink = () => `${location.origin}/${puesto.slug}`;
function pintarPuesto() {
  $('#nombre').textContent = puesto.nombre;
  $('#link').textContent = `${location.host}/${puesto.slug}`;
  $('#abierto').setAttribute('aria-pressed', puesto.abierto_hoy);
  const pausado = puesto.abierto_hoy && puesto.pausado_hasta && new Date(puesto.pausado_hasta) > new Date();
  $('#estadoTxt').textContent = !puesto.abierto_hoy ? 'Cerrado por hoy' : pausado ? 'En pausa' : 'Recibiendo pedidos';
  pintarPausa();
  $('#horario').value = puesto.horario || '';
  pintarImagenes();
  domicilio = puesto.lleva_domicilio;
  $('#ambulante').setAttribute('aria-pressed', !!puesto.ambulante);
  pintarRuta();
  $('#copiarLink').innerHTML = `${ic('copy', 20)}${esc(location.host)}/${esc(puesto.slug)}`;
  pintarPropio();
  pintarUbicacion();
  $('#pBanco').value = puesto.pago_banco || '';
  $('#pCuenta').value = puesto.pago_cuenta || '';
  $('#pTitular').value = puesto.pago_titular || '';
  $('#transTxt').textContent = puesto.pago_cuenta && puesto.pago_titular
    ? 'Tus clientes ya pueden pagarte por transferencia.'
    : 'Llena estos datos para que tus clientes puedan pagarte por transferencia.';
}

$('#abierto').addEventListener('click', async () => {
  try {
    ({ puesto } = await api('/api/mi-puesto', { method: 'PATCH', body: { abierto_hoy: !puesto.abierto_hoy } }));
    pintarPuesto();
    toast(puesto.abierto_hoy ? 'Ya apareces como abierto' : 'Ya no recibes pedidos hoy');
  } catch (e) { toast(e.message); }
});
$('#ajustes').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    ({ puesto } = await api('/api/mi-puesto', { method: 'PATCH', body: { horario: $('#horario').value.trim() } }));
    pintarPuesto(); toast('Cambios guardados');
  } catch (err) { toast(err.message); }
});
/* ---------- ubicación del puesto: dirección escrita + pin en el mapa ---------- */
let selectorUbic = null;
function pintarUbicacion() {
  const tiene = puesto.lat != null && puesto.lng != null;
  $('#ubicacion').innerHTML = `<h2>Ubicación de tu puesto</h2>
    <p class="m">${tiene ? '✅ Tu puesto está marcado en el mapa. Así el repartidor llega directo y el envío se calcula por distancia.'
      : '⚠️ Aún no marcas tu puesto en el mapa. Sin ubicación, el repartidor no ve la ruta y el envío se cobra con tarifa fija.'}</p>
    <label for="uDir">Dirección</label><input id="uDir" maxlength="160" value="${esc(puesto.direccion || '')}" placeholder="Calle, número y colonia">
    <div id="uMapa"></div>
    <p class="err" id="uErr"></p>
    <button class="${tiene ? 'out' : 'pri'} blk" type="button" id="uAbrir" style="margin-top:10px">${tiene ? 'Cambiar en el mapa' : 'Marcar en el mapa'}</button>
    <button class="pri blk oculto" type="button" id="uGuardar" style="margin-top:10px">Guardar ubicación</button>`;
  selectorUbic = null;
}
$('#ubicacion').addEventListener('click', async (e) => {
  if (e.target.closest('#uAbrir')) {
    e.target.closest('#uAbrir').classList.add('oculto');
    $('#uGuardar').classList.remove('oculto');
    selectorUbic = await elegirUbicacion($('#uMapa'), { inicial: puesto.lat != null ? { lat: puesto.lat, lng: puesto.lng } : null, texto: 'Elige tu pueblo y mueve el mapa hasta que el pin quede sobre tu local.', gpsTexto: '📍 Estoy en mi local', fueraTexto: 'Tu local quedó fuera de la zona: mueve el pin.' });
    return;
  }
  if (!e.target.closest('#uGuardar')) return;
  $('#uErr').textContent = '';
  const body = { direccion: $('#uDir').value.trim() };
  if (body.direccion.length < 5) { $('#uErr').textContent = 'Escribe la dirección de tu puesto'; return; }
  if (selectorUbic) {
    if (!selectorUbic.movido()) { $('#uErr').textContent = 'Mueve el mapa o usa tu ubicación para marcar tu puesto'; return; }
    if (!selectorUbic.enZona()) { $('#uErr').textContent = 'Tu local quedó fuera de Cuichapa y Tlacuilolapan: mueve el pin hasta tu negocio'; return; }
    Object.assign(body, selectorUbic.valor());
  }
  try {
    ({ puesto } = await api('/api/mi-puesto', { method: 'PATCH', body }));
    pintarUbicacion(); $('#avisoUbic')?.remove(); toast('Ubicación guardada');
  } catch (err) { $('#uErr').textContent = err.message; }
});

/** ¿Quién entrega tus pedidos a domicilio? Repartidores de Mandi o el mismo puesto ("Yo los entrego"). */
let quienEntrega = null, precioCerca = null;
/** Mapa (el mismo de toda la app: Google si hay llave) con el círculo donde el puesto entrega gratis. */
async function pintarMapaGratis(km) {
  const el = $('#mapaGratis'); if (!el) return;
  const m = await crearMapa(el);
  if (!m || !el.isConnected) return;
  const c = { lat: Number(puesto.lat), lng: Number(puesto.lng) };
  // El kilómetro es por calle: en línea recta el círculo es un poco más chico
  const radio = (km * 1000) / (puesto.factor_calles || 1.3);
  m.circulo('gratis', c, radio);
  m.punto('puesto', c, '#e4126b', esc(iniciales(puesto.nombre)), 30);
  const dLat = radio / 111320, dLng = radio / (111320 * Math.cos((c.lat * Math.PI) / 180));
  const bordes = [{ lat: c.lat + dLat, lng: c.lng }, { lat: c.lat - dLat, lng: c.lng }, { lat: c.lat, lng: c.lng + dLng }, { lat: c.lat, lng: c.lng - dLng }];
  // La pestaña puede estar oculta al crearlo: se encuadra cuando el mapa ya tiene tamaño
  const encuadrar = () => { if (el.offsetWidth) m.encuadrar(bordes, { top: 12, left: 12, right: 12, bottom: 12 }); };
  encuadrar();
  new ResizeObserver(encuadrar).observe(el);
}
const OPCIONES_ENTREGA = {
  mandi: { icono: 'bike', titulo: 'Que entreguen los repartidores de Mandi', rec: true, txt: () => 'Nosotros llevamos tus pedidos. El envío lo paga el cliente y tú recibes tu dinero completo.' },
  propia: { icono: 'store', titulo: 'Tengo mi propio repartidor', aviso: '⚠️ Solo si SÍ tienes quien entregue. Si un día lo lleva Mandi, tú pones el envío.', txt: (km) => `Hasta ${km} km de tu puesto: gratis o un envío bajo. Más lejos cobras la tarifa de Mandi. Al salir le mandas un link por WhatsApp a quien entrega.` },
  no: { icono: 'bag', titulo: 'No entrego, solo para recoger', txt: () => 'Tus clientes pasan por su pedido.' },
};
function pintarQuienEntrega() {
  quienEntrega ??= !puesto.lleva_domicilio ? 'no' : puesto.entrega_propia ? 'propia' : 'mandi';
  precioCerca ??= Number(puesto.envio_propio) > 0 ? Number(puesto.envio_propio) : 0;
  const km = puesto.gratis_km || 1, tope = puesto.tope_cerca || 20;
  $('#propio').innerHTML = `<h2>¿Cómo entregas a domicilio?</h2>
    ${Object.entries(OPCIONES_ENTREGA).map(([k, o]) => `<button type="button" class="opcion-entrega ${quienEntrega === k ? 'sel' : ''}" data-quien="${k}" aria-pressed="${quienEntrega === k}">
      <b>${ic(o.icono, 18)} ${o.titulo}${o.rec ? ' <span class="chip ok" style="font-size:.7rem">Recomendado</span>' : ''}</b><span class="m">${o.txt(km)}</span>${o.aviso ? `<span class="aviso-propia">${o.aviso}</span>` : ''}</button>`).join('')}
    ${quienEntrega === 'propia' ? `<label style="margin-top:12px">Envío dentro del círculo (hasta ${km} km)</label>
      <div class="seg"><button type="button" data-precio="gratis" aria-pressed="${!precioCerca}">Gratis</button><button type="button" data-precio="cobro" aria-pressed="${!!precioCerca}">Cobro un envío</button></div>
      ${precioCerca ? `<label for="precioCerca">¿Cuánto cobras? (hasta ${dinero(tope)})</label><input id="precioCerca" type="number" inputmode="numeric" min="1" max="${tope}" step="1" value="${precioCerca}">` : ''}
      <div id="mapaGratis" class="mapa-gratis" role="img" aria-label="Zona de entrega cerca de tu puesto"></div>
      <p class="m" style="margin-top:6px">Dentro del círculo tu cliente paga <b>${precioCerca ? dinero(precioCerca) : 'envío gratis'}</b>. Fuera de él paga la tarifa de Mandi y tú te quedas el envío (menos $6 de Mandi). Si algún día no puedes, lo pasas a un repartidor de Mandi.</p>` : ''}
    <p class="err" id="qErr"></p>
    <button class="pri blk" id="guardarQuien" type="button" style="margin-top:10px">Guardar</button>`;
  if (quienEntrega === 'propia' && puesto.lat != null) pintarMapaGratis(km).catch(() => {});
}
$('#propio').addEventListener('click', async (e) => {
  const q = e.target.closest('[data-quien]');
  if (q) { quienEntrega = q.dataset.quien; pintarQuienEntrega(); return; }
  const pr = e.target.closest('[data-precio]');
  if (pr) { precioCerca = pr.dataset.precio === 'gratis' ? 0 : (precioCerca || 10); pintarQuienEntrega(); if (precioCerca) $('#precioCerca')?.focus(); return; }
  if (!e.target.closest('#guardarQuien')) return;
  const tope = puesto.tope_cerca || 20;
  if (quienEntrega === 'propia' && precioCerca) {
    const v = Math.round(Number($('#precioCerca').value));
    if (!(v >= 1 && v <= tope)) { $('#qErr').textContent = `Escribe de $1 a ${dinero(tope)}, o elige Gratis`; return; }
    precioCerca = v;
  }
  try {
    ({ puesto } = await api('/api/mi-puesto', { method: 'PATCH', body: { lleva_domicilio: quienEntrega !== 'no', entrega_propia: quienEntrega === 'propia', ...(quienEntrega === 'propia' ? { envio_propio: precioCerca } : {}) } }));
    toast({ propia: `Listo: tú entregas, ${precioCerca ? `${dinero(precioCerca)} de envío` : 'gratis'} cerca de tu puesto`, mandi: 'Listo: entregan los repartidores de Mandi', no: 'Listo: solo para recoger' }[quienEntrega]);
    pintarQuienEntrega();
  } catch (err) { $('#qErr').textContent = err.message; }
});

function pintarPropio() {
  if (!F.repartidorPropio) {
    // Esquema viejo (repartidor registrado con el código del puesto) apagado: "Yo los entrego"
    pintarQuienEntrega();
    $('#saldoPuesto').classList.remove('oculto');
    cargarSaldoPuesto().catch(() => {});
    return;
  }
  const link = `${location.origin}/registro?codigo=${encodeURIComponent(puesto.codigo || '')}`;
  const invitar = `<div style="background:var(--bg);border-radius:12px;padding:12px;margin-top:10px">
      <span class="m">Código de tu puesto</span><b style="display:block;font-size:1.4rem;letter-spacing:.12em">${esc(puesto.codigo || '—')}</b>
      <p class="m" style="margin-top:4px">Tu mandadito se registra en Mandi con este código. Lo validamos y queda ligado a tu puesto.</p>
      <div class="fila" style="margin-top:8px"><button class="out sm" type="button" data-copiar-link="${esc(link)}">${ic('copy', 16)}Copiar link</button>
      <a class="btn out sm" href="https://wa.me/?text=${encodeURIComponent(`Regístrate como mandadito de ${puesto.nombre} en Mandi Express: ${link}`)}" target="_blank" rel="noopener">${ic('chat', 16)}Mandar por WhatsApp</a></div></div>`;
  if (!propios.length) {
    $('#propio').innerHTML = `<h2>Tu propio mandadito</h2><p class="m">¿Ya tienes quien te haga las entregas? Que se registre con tu código: tus pedidos le llegarán primero a él y tu cliente lo verá en el mapa.</p>${invitar}`;
    // Todos los puestos tienen saldo: de ahí sale la cuota de cada pedido entregado
    $('#saldoPuesto').classList.remove('oculto');
    cargarSaldoPuesto().catch(() => {});
    return;
  }
  const min = puesto.soltar_min;
  $('#propio').innerHTML = `<h2>Tu propio mandadito</h2>
    ${propios.map((r) => `<div class="item" style="padding:8px 0"><span class="txt"><b>${esc(r.nombre)}</b><br><span class="m">${esc(r.telefono)}${r.vehiculo ? ' · ' + esc(r.vehiculo) : ''}</span></span><button class="ghost sm" type="button" data-quitar-rep="${r.id}">Quitar</button></div>`).join('')}
    <p class="m" style="margin-top:6px">Recibe primero tus pedidos a domicilio. Tus clientes ven "Entrega propia del puesto".</p>
    <label for="eProp">Precio de tu envío</label>
    <input id="eProp" type="number" inputmode="decimal" min="0" step="1" placeholder="Vacío = el envío de Mandi según la distancia" value="${puesto.envio_propio ?? ''}">
    <label for="sMin">Si tu mandadito no lo toma…</label>
    <select id="sMin">
      <option value="" ${min == null ? 'selected' : ''}>Esperarlo; yo lo paso a Mandi</option>
      ${[3, 5, 10, 15].map((m) => `<option value="${m}" ${min === m ? 'selected' : ''}>Pasarlo a Mandi a los ${m} min</option>`).join('')}
    </select>
    <p class="err" id="pErr"></p>
    <button class="pri blk" id="guardarPropio" type="button" style="margin-top:12px">Guardar</button>
    <details style="margin-top:14px"><summary class="m" style="cursor:pointer">Agregar otro mandadito</summary>${invitar}</details>`;
  $('#saldoPuesto').classList.remove('oculto');
  cargarSaldoPuesto().catch(() => {});
}

/* ---------- saldo del puesto: de aquí sale la cuota Mandi de cada pedido entregado ---------- */
let saldoP = null, montoRecarga = 100, comprobanteP = null;
const TIPO_MOV = { bono: 'Bono de bienvenida', meta: 'Bono por meta', recarga: 'Recarga', cuota: 'Cuota Mandi', ajuste: 'Ajuste' };
async function cargarSaldoPuesto() { saldoP = await api('/api/mi-puesto/saldo'); pintarSaldoPuesto(); }
function pintarSaldoPuesto() {
  const d = saldoP; if (!d) return;
  const bajo = d.saldo - d.cuota < d.minimo;
  // Piloto: mientras le alcance, no ve su saldo ni la cuota; solo el avance de su bono
  if (d.piloto && !bajo && !d.pendiente) {
    $('#saldoPuesto').innerHTML = d.meta ? `<h2>Tu bono</h2>${metaTxt(d.meta, 'pedidos entregados')}` : '';
    $('#saldoPuesto').classList.toggle('oculto', !d.meta);
    return;
  }
  $('#saldoPuesto').innerHTML = `<h2>Saldo Mandi del puesto</h2>
    <b style="display:block;font-size:1.6rem;color:${bajo ? '#b42318' : 'inherit'}">${dinero(d.saldo)}</b>
    <p class="m">${bajo ? `${d.piloto ? 'Se terminó tu saldo de bienvenida. ' : ''}Sin saldo tus clientes no pueden pedirte. Recarga y vuelves a aparecer al momento en que Mandi confirme tu recarga.`
      : `Te alcanza para ${Math.max(0, Math.floor((d.saldo - d.minimo) / d.cuota))} pedidos. Cada pedido entregado descuenta ${dinero(d.cuota)}. Sin porcentajes ni mensualidad.`}${d.pendiente ? ` Recarga de ${dinero(d.pendiente)} por confirmar.` : ''}</p>
    ${metaTxt(d.meta, 'pedidos entregados')}
    <details style="margin-top:10px" ${bajo ? 'open' : ''}><summary style="cursor:pointer;font-weight:700">Recargar</summary>
      ${d.datosRecarga ? datosCopiables(d.datosRecarga, [['Concepto', d.concepto]]) : `<p class="m" style="margin-top:8px">Pide los datos de la cuenta al administrador.</p>${datosCopiables('', [['Concepto', d.concepto]])}`}
      <div class="seg" style="margin-top:8px">${[100, 200, 300, 500].map((m) => `<button type="button" data-monto-p="${m}" aria-pressed="${m === montoRecarga}">${dinero(m)}</button>`).join('')}</div>
      ${comprobanteHtml('rFotoP')}
      <label for="rRefP">Folio o clave de rastreo (opcional)</label><input id="rRefP" maxlength="60">
      <p class="err" id="rErrP"></p>
      <button class="pri blk" type="button" id="recargarP" style="margin-top:10px">Ya transferí</button>
    </details>
    <details style="margin-top:10px"><summary style="cursor:pointer;font-weight:700">Movimientos</summary>
      ${d.movimientos.map((m) => `<div class="linea"><span>${TIPO_MOV[m.tipo] || m.tipo}${m.pedido_id ? ` #${m.pedido_id}` : ''}${m.estado !== 'aplicado' ? ` · ${m.estado === 'pendiente' ? 'por confirmar' : 'rechazada'}` : ''}</span><b>${m.monto > 0 ? '+' : ''}${dinero(m.monto)}</b></div>`).join('') || '<p class="m">Sin movimientos.</p>'}
    </details>`;
}
$('#saldoPuesto').addEventListener('click', async (e) => {
  const m = e.target.closest('[data-monto-p]');
  if (m) { montoRecarga = Number(m.dataset.montoP); for (const b of document.querySelectorAll('[data-monto-p]')) b.setAttribute('aria-pressed', b === m); return; }
  if (!e.target.closest('#recargarP')) return;
  if (!comprobanteP) { $('#rErrP').textContent = 'Sube la foto de tu comprobante'; $('#rFotoPCaja').focus(); return; }
  const b = $('#recargarP'); b.disabled = true;
  try {
    await api('/api/mi-puesto/recargas', { method: 'POST', body: { monto: montoRecarga, referencia: $('#rRefP').value.trim() || undefined, comprobante: comprobanteP } });
    comprobanteP = null;
    toast('Listo. Te avisamos cuando se confirme tu recarga'); await cargarSaldoPuesto();
  } catch (err) { $('#rErrP').textContent = err.message; b.disabled = false; }
});
$('#saldoPuesto').addEventListener('change', async (e) => {
  if (e.target.id !== 'rFotoP') return;
  const f = e.target.files?.[0]; if (!f) return;
  try { comprobanteP = await fotoDataUrl(f, 1100); $('#rFotoPPrev').style.backgroundImage = `url(${comprobanteP})`; $('#rFotoPBtn').textContent = 'Cambiar'; $('#rErrP').textContent = ''; }
  catch { $('#rErrP').textContent = 'No se pudo leer la foto. Prueba otra vez.'; }
});
$('#propio').addEventListener('click', async (e) => {
  const cl = e.target.closest('[data-copiar-link]');
  if (cl) { try { await navigator.clipboard.writeText(cl.dataset.copiarLink); toast('Link copiado'); } catch { toast(cl.dataset.copiarLink); } return; }
  const q = e.target.closest('[data-quitar-rep]');
  if (q) {
    const r = propios.find((x) => x.id === Number(q.dataset.quitarRep));
    if (!(await confirmar({ titulo: `¿Quitar a ${r.nombre}?`, texto: 'Ya no recibirá tus pedidos ni podrá entrar como tu mandadito.', si: 'Sí, quitar', peligro: true }))) return;
    try { await api(`/api/mi-puesto/mandaditos/${r.id}`, { method: 'DELETE' }); propios = propios.filter((x) => x.id !== r.id); pintarPropio(); toast('Mandadito quitado'); }
    catch (err) { toast(err.message); }
    return;
  }
  if (!e.target.closest('#guardarPropio')) return;
  const v = $('#eProp').value.trim();
  try {
    ({ puesto } = await api('/api/mi-puesto', { method: 'PATCH', body: { envio_propio: v === '' ? null : Number(v), soltar_min: $('#sMin').value ? Number($('#sMin').value) : null } }));
    pintarPropio(); toast('Guardado');
  } catch (err) { $('#pErr').textContent = err.message; }
});

$('#transferencia').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#tErr').textContent = '';
  const cuenta = $('#pCuenta').value.trim(), titular = $('#pTitular').value.trim();
  if ((cuenta || titular) && (!cuenta || !titular)) { $('#tErr').textContent = 'Escribe la cuenta y el nombre del titular'; return; }
  try {
    ({ puesto } = await api('/api/mi-puesto', { method: 'PATCH', body: { pago_banco: $('#pBanco').value.trim(), pago_cuenta: cuenta, pago_titular: titular } }));
    pintarPuesto(); toast(cuenta ? 'Datos para transferencia guardados' : 'Ya no recibes transferencias');
  } catch (err) { $('#tErr').textContent = err.message; }
});
$('#copiarLink').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(miLink()); toast('Link copiado'); } catch { toast(miLink()); }
});

/* ---------- pausa: "se me juntaron los pedidos" (se reactiva solo) ---------- */
const hora = (t) => new Date(t).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
function pintarPausa() {
  const c = estrellas(calif);
  const pausado = puesto.pausado_hasta && new Date(puesto.pausado_hasta) > new Date();
  $('#pausaCaja').innerHTML = !puesto.abierto_hoy ? (c ? `<span class="chip estrella">${c}</span>` : '')
    : pausado
      ? `<div class="pausa-on"><span><b>En pausa hasta las ${hora(puesto.pausado_hasta)}</b><br><span class="m">Nadie puede pedirte mientras tanto.</span></span><button class="ok sm" data-pausa="0">Reanudar</button></div>`
      : `${c ? `<span class="chip estrella">${c}</span>` : ''}<span class="m" style="color:rgba(255,255,255,.75)">¿Muchos pedidos? Pausa:</span>
         <button class="out sm" data-pausa="15">15 min</button><button class="out sm" data-pausa="30">30 min</button><button class="out sm" data-pausa="60">1 h</button>`;
}
$('#pausaCaja').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-pausa]'); if (!b) return;
  b.disabled = true;
  try {
    const { pausado_hasta } = await api('/api/mi-puesto/pausa', { method: 'POST', body: { minutos: Number(b.dataset.pausa) } });
    puesto.pausado_hasta = pausado_hasta; pintarPuesto();
    toast(pausado_hasta ? `En pausa hasta las ${hora(pausado_hasta)}` : 'Ya recibes pedidos otra vez');
  } catch (err) { toast(err.message); b.disabled = false; }
});
// Cuando se acaba la pausa, se ve solo
setInterval(() => { if (puesto?.pausado_hasta && new Date(puesto.pausado_hasta) <= new Date()) { puesto.pausado_hasta = null; pintarPuesto(); } }, 20000);

/* ---------- timbre: suena y repite mientras haya pedidos sin aceptar ---------- */
let sonando = null;
function revisarTimbre() {
  const nuevos = pedidos.filter((p) => p.estado === 'enviado').length + llamados.filter((l) => l.estado === 'pendiente').length;
  document.title = nuevos ? `(${nuevos}) ¡Pedido nuevo! · Mandi` : 'Mi puesto · Mandi Express';
  if (nuevos && !sonando) {
    const sonar = () => { timbre(); if (navigator.vibrate) navigator.vibrate([300, 150, 300]); };
    sonar(); sonando = setInterval(sonar, 5000);
  } else if (!nuevos && sonando) { clearInterval(sonando); sonando = null; }
  $('#activarSonido').classList.toggle('oculto', sonidoActivo());
}
// El navegador solo deja sonar después de un toque: el primero que haga lo activa
document.addEventListener('pointerdown', () => activarSonido().then(() => $('#activarSonido').classList.toggle('oculto', sonidoActivo())), { once: true });
$('#activarSonido').addEventListener('click', async () => { if (await activarSonido()) { timbre(); toast('Listo, te van a sonar los pedidos'); } revisarTimbre(); });

/* ---------- rescate de cierre: lo que sobró, más barato, por un rato ---------- */
function editarRescate(p) {
  const activo = p.oferta_hasta && new Date(p.oferta_hasta) > new Date();
  const h = hoja(`<h2>🌙 Rescate de cierre</h2><p class="m">${esc(p.nombre)} · precio normal ${dinero(p.precio)}. Vende lo que te sobró en lugar de tirarlo: sale en el inicio de Mandi.</p>
    <div class="fila" style="margin-top:12px">
      <div><label for="resPrecio">Precio de rescate</label><input id="resPrecio" type="number" inputmode="decimal" min="0" step="0.5" value="${activo ? p.oferta_precio : Math.max(1, Math.round(Number(p.precio) / 2))}"></div>
      <div><label for="resCant">¿Cuántos te quedan?</label><input id="resCant" type="number" inputmode="numeric" min="1" step="1" value="${p.existencias ?? ''}"></div>
    </div>
    <label for="resMin">¿Hasta cuándo?</label>
    <select id="resMin"><option value="60">1 hora</option><option value="120" selected>2 horas</option><option value="180">3 horas</option></select>
    <p class="err" id="resErr"></p>
    <div class="fila" style="margin-top:12px">${activo ? '<button type="button" class="out" id="resQuitar">Quitar rescate</button>' : '<button type="button" class="out" data-cerrar-hoja>Cancelar</button>'}<button type="button" class="pri" id="resGuardar">Publicar</button></div>`);
  h.el.addEventListener('click', async (e) => {
    try {
      if (e.target.closest('#resQuitar')) {
        const { producto } = await api(`/api/mi-puesto/productos/${p.id}/rescate`, { method: 'DELETE' });
        Object.assign(p, producto); editando = null; pintarProductos(); h.cerrar(); toast('Rescate quitado'); return;
      }
      if (!e.target.closest('#resGuardar')) return;
      const { producto } = await api(`/api/mi-puesto/productos/${p.id}/rescate`, { method: 'PUT', body: {
        precio: Number($('#resPrecio').value), existencias: Number($('#resCant').value), minutos: Number($('#resMin').value) } });
      Object.assign(p, producto); editando = null; pintarProductos(); h.cerrar();
      toast(`🌙 ${p.nombre} a ${dinero(producto.oferta_precio)} hasta las ${new Date(producto.oferta_hasta).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })}`);
    } catch (err) { h.el.querySelector('#resErr').textContent = err.message; }
  });
}

/* ---------- promoción con fechas ---------- */
const diaISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'], DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const diaTxt = (iso) => { const d = new Date(iso + 'T12:00'); return `${DIAS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]}`; };
const promoVigente = (p) => p.promo_precio != null && new Date(p.promo_hasta) > new Date();
function rangoPromo(p) {   // días de la promo como texto: "23 dic al 24 dic" / "solo hoy"
  const ini = new Date(p.promo_desde), fin = new Date(new Date(p.promo_hasta) - 1);
  const f = (d) => `${d.getDate()} ${MESES[d.getMonth()]}`;
  return diaISO(ini) === diaISO(fin) ? (diaISO(fin) === diaISO(new Date()) ? 'solo hoy' : `el ${f(fin)}`) : `del ${f(ini)} al ${f(fin)}`;
}
function botonPromo(p) {
  if (!p.disponible) return '';
  return promoVigente(p)
    ? `<button class="ghost sm hay-op promo-on" data-promo="${p.id}">🔥 En promo a <b>${dinero(p.promo_precio)}</b> ${rangoPromo(p)}${new Date(p.promo_desde) > new Date() ? ' (aún no empieza)' : ''} · cambiar</button>`
    : `<button class="ghost sm hay-op" data-promo="${p.id}">🔥 Poner en promo</button>`;
}
function editarPromo(p) {
  const hoy = new Date(), man = new Date(Date.now() + 864e5);
  const sab = new Date(hoy); sab.setDate(hoy.getDate() + ((6 - hoy.getDay() + 7) % 7)); if (hoy.getDay() === 0) sab.setDate(hoy.getDate());
  const dom = new Date(sab); if (hoy.getDay() !== 0) dom.setDate(sab.getDate() + 1);
  const rangos = { hoy: [hoy, hoy], man: [man, man], finde: [sab, dom] };
  let desde = p.promo_desde && promoVigente(p) ? diaISO(new Date(p.promo_desde)) : diaISO(hoy);
  let hasta = p.promo_hasta && promoVigente(p) ? diaISO(new Date(new Date(p.promo_hasta) - 1)) : diaISO(hoy);
  if (desde < diaISO(hoy)) desde = diaISO(hoy);
  const unidad = p.unidad === 'kg' ? ' el kilo' : p.unidad !== 'pieza' ? ` / ${esc(p.unidad)}` : '';
  const h = hoja(`<h2>🔥 Promo de ${esc(p.nombre)}</h2><p class="m">Precio normal: ${dinero(p.precio)}${unidad}</p>
    <label for="prPrecio" style="margin-top:14px">¿A cuánto lo dejas?</label>
    <div class="fila" style="gap:8px;margin:6px 0 8px">${[10, 20, 30].map((x) => `<button type="button" class="chip-btn" data-pct="${x}">-${x}%</button>`).join('')}</div>
    <input id="prPrecio" type="number" inputmode="decimal" min="1" step="1" placeholder="Precio de promo" value="${p.promo_precio != null && promoVigente(p) ? Number(p.promo_precio) : ''}">
    <p class="m" id="prMenos" style="margin-top:4px"></p>
    <label style="margin-top:12px">¿Cuándo?</label>
    <div class="chips-wrap">
      <button type="button" class="chip-btn" data-r="hoy">Hoy</button><button type="button" class="chip-btn" data-r="man">Mañana</button>
      <button type="button" class="chip-btn" data-r="finde">Fin de semana</button><button type="button" class="chip-btn" data-r="otro">📅 Elegir días</button></div>
    <div class="fila" id="prDias" style="gap:8px;margin-top:8px">
      <label style="flex:1;margin:0">Desde<input type="date" id="prDesde" min="${diaISO(hoy)}" value="${desde}"></label>
      <label style="flex:1;margin:0">Hasta<input type="date" id="prHasta" min="${diaISO(hoy)}" value="${hasta}"></label></div>
    <p class="m" style="margin-top:6px">✨ Empieza y termina sola. No tienes que acordarte.</p>
    <label style="margin-top:12px">Así lo verán tus clientes</label>
    <div class="vista-promo" id="prVista"></div>
    <p class="err" id="prErr"></p>
    <div class="fila" style="margin-top:12px">${promoVigente(p) ? '<button type="button" class="out" id="prQuitar">Quitar promo</button>' : '<button type="button" class="out" data-cerrar-hoja>Cancelar</button>'}<button type="button" class="pri" id="prActivar" style="flex:1">Activar promo</button></div>`);
  const $h = (s) => h.el.querySelector(s);
  const vista = () => {
    const v = Number($h('#prPrecio').value), d = $h('#prDesde').value, a = $h('#prHasta').value;
    for (const [k, [x, y]] of Object.entries(rangos)) h.el.querySelector(`[data-r="${k}"]`).classList.toggle('on', diaISO(x) === d && diaISO(y) === a);
    $h('[data-r="otro"]').classList.toggle('on', !h.el.querySelector('[data-r].on:not([data-r="otro"])'));
    $h('#prMenos').textContent = v > 0 && v < p.precio ? `${Math.round((1 - v / p.precio) * 100)}% menos` : '';
    const dias = d === a ? (d === diaISO(hoy) ? 'Solo hoy' : `El ${diaTxt(d)}`) : `${diaTxt(d)} al ${diaTxt(a)}`;
    $h('#prVista').innerHTML = `<b>${esc(p.nombre)}</b><div style="margin-top:4px"><s class="m">${dinero(p.precio)}</s> <b class="precio-promo">${v > 0 ? dinero(v) : '$—'}${unidad}</b> <span class="chip promo">🔥 ${dias}</span></div>`;
  };
  vista();
  h.el.addEventListener('input', vista);
  h.el.addEventListener('click', async (e) => {
    const pct = e.target.closest('[data-pct]');
    if (pct) { $h('#prPrecio').value = Math.round(p.precio * (1 - pct.dataset.pct / 100)); vista(); return; }
    const rg = e.target.closest('[data-r]');
    if (rg) { if (rangos[rg.dataset.r]) { $h('#prDesde').value = diaISO(rangos[rg.dataset.r][0]); $h('#prHasta').value = diaISO(rangos[rg.dataset.r][1]); } else $h('#prDesde').focus(); vista(); return; }
    try {
      if (e.target.closest('#prQuitar')) {
        const { producto } = await api(`/api/mi-puesto/productos/${p.id}/promo`, { method: 'DELETE' });
        Object.assign(p, producto); pintarProductos(); h.cerrar(); toast('Promo quitada'); return;
      }
      if (!e.target.closest('#prActivar')) return;
      const precio = Number($h('#prPrecio').value);
      if (!(precio > 0)) throw new Error('Pon el precio de promo');
      if (precio >= p.precio) throw new Error(`El precio de promo debe ser menor a ${dinero(p.precio)}`);
      const { producto } = await api(`/api/mi-puesto/productos/${p.id}/promo`, { method: 'PUT', body: { precio, desde: $h('#prDesde').value, hasta: $h('#prHasta').value } });
      Object.assign(p, producto); pintarProductos(); h.cerrar(); compartirPromo(p);
    } catch (err) { $h('#prErr').textContent = err.message; }
  });
}
function compartirPromo(p) {
  const link = `${location.origin}/${puesto.slug}`;
  const unidad = p.unidad === 'kg' ? ' el kilo' : '';
  const cuando = rangoPromo(p);
  const msg = `🔥 ¡PROMO ${cuando.toUpperCase()}! 🔥\n${p.nombre} a solo *${dinero(p.promo_precio)}${unidad}* (antes ${dinero(p.precio)}) 😋\nPídelo a domicilio aquí 👇\n${link}`;
  const h = hoja(`<div style="text-align:center"><div style="font-size:3rem">🎉</div><h2>¡Tu promo ya está lista!</h2>
    <p class="m">Empieza y termina sola: ${esc(cuando)}.</p></div>
    <div class="msg-promo"><b class="m">MENSAJE LISTO PARA COMPARTIR</b><br>${esc(msg).replace(/\n/g, '<br>').replace(/\*(.+?)\*/g, '<b>$1</b>')}</div>
    <a class="pri blk btn-wa" href="https://wa.me/?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">📲 Compartir por WhatsApp</a>
    <a class="pri blk btn-fb" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}" target="_blank" rel="noopener">Compartir en Facebook</a>
    <button type="button" class="out blk" id="prCopiar">Copiar mensaje</button>
    <p class="m" style="margin-top:10px">💡 Compártelo en tus estados y grupos: entre más lo vean, más pedidos te llegan.</p>`);
  h.el.querySelector('#prCopiar').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(msg.replace(/\*/g, '')); toast('Mensaje copiado'); } catch { toast('No se pudo copiar'); }
  });
}

/* ---------- "se acabó este sabor": interruptor por opción ---------- */
function botonHayOp(p) {
  const ops = (p.opciones || []).flatMap((g) => g.opciones);
  if (!ops.length) return '';
  const n = ops.filter((o) => o.agotado).length;
  return `<button class="ghost sm hay-op" data-hay-op="${p.id}">${ic('menu', 16)}¿Qué hay de ${esc(p.nombre)}?${n ? ` · <b class="se-acabo">${n} se acab${n > 1 ? 'aron' : 'ó'}</b>` : ''}</button>`;
}
function hayOpciones(p) {
  const fila = (g, o) => `<div class="op-fila op-hay"><span ${o.agotado ? 'class="tachado"' : ''}>${esc(o.nombre)}</span>
    <button class="interruptor ${o.agotado ? '' : 'on'}" role="switch" aria-checked="${!o.agotado}" data-g="${esc(g.nombre)}" data-o="${esc(o.nombre)}" aria-label="${esc(o.nombre)}: ${o.agotado ? 'se acabó' : 'hay'}"><span></span></button></div>`;
  const pintar = () => p.opciones.map((g) => `<h3 style="margin-top:14px">${esc(g.nombre)}</h3>${g.opciones.map((o) => fila(g, o)).join('')}`).join('');
  const h = hoja(`<h2>¿Qué hay de ${esc(p.nombre)}?</h2><p class="m">Apaga lo que se te acabó; el cliente lo verá tachado. Préndelo cuando vuelvas a tener.</p>
    <div id="hayOps">${pintar()}</div><button type="button" class="pri blk" data-cerrar-hoja style="margin-top:14px">Listo</button>`);
  h.el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-o]'); if (!b) return;
    const agotado = b.classList.contains('on');
    try {
      const r = await api(`/api/mi-puesto/productos/${p.id}/opcion`, { method: 'PATCH', body: { grupo: b.dataset.g, opcion: b.dataset.o, agotado } });
      for (const c of r.cambiados) { const x = productos.find((y) => y.id === c.id); if (x) x.opciones = c.opciones; }
      p.opciones = r.opciones; h.el.querySelector('#hayOps').innerHTML = pintar(); pintarProductos();
      const n = r.cambiados.length;
      toast(`${b.dataset.o}: ${agotado ? 'se acabó' : 'hay otra vez'}${n > 1 ? ` en ${n} productos` : ''}`);
    } catch (err) { toast(err.message); }
  });
}

/* ---------- opciones de un producto (salsa, extras…) ---------- */
const lineaOp = (o) => `${o.nombre}${Number(o.precio) ? ` +${Number(o.precio)}` : ''}`;
function grupoEd(g = { nombre: '', tipo: 'una', obligatorio: true, opciones: [] }) {
  return `<div class="grupo-ed">
    <label>Nombre del grupo</label><input data-g="nombre" maxlength="40" placeholder="Salsa, Extras, Relleno…" value="${esc(g.nombre)}">
    <div class="fila" style="margin-top:8px">
      <select data-g="tipo" aria-label="Cuántas puede elegir"><option value="una" ${g.tipo === 'una' ? 'selected' : ''}>Elige una</option><option value="varias" ${g.tipo === 'varias' ? 'selected' : ''}>Puede elegir varias</option></select>
      <label class="op-fila" style="border:0;padding:0 4px;min-height:44px"><input type="checkbox" data-g="obligatorio" ${g.obligatorio ? 'checked' : ''}><span>Obligatorio</span></label>
    </div>
    <label>Opciones (una por renglón; si cuesta más, ponle +precio)</label>
    <textarea data-g="opciones" placeholder="Verde&#10;Roja&#10;Queso +5">${esc(g.opciones.map(lineaOp).join('\n'))}</textarea>
    <button type="button" class="ghost sm" data-quitar-grupo style="margin-top:6px">Quitar este grupo</button></div>`;
}
function editarOpciones(p) {
  const h = hoja(`<h2>Opciones de ${esc(p.nombre)}</h2>
    <p class="m">Lo que el cliente elige al pedir: salsa, relleno, extras con costo…</p>
    <div id="gruposEd">${(p.opciones || []).map(grupoEd).join('')}</div>
    <button type="button" class="out blk" id="masGrupo" style="margin-top:12px">${ic('plus', 18)}Agregar grupo</button>
    <p class="err" id="opErr"></p>
    <div class="fila" style="margin-top:12px"><button type="button" class="out" data-cerrar-hoja>Cancelar</button><button type="button" class="pri" id="guardarOp">Guardar</button></div>`);
  if (!p.opciones?.length) h.el.querySelector('#gruposEd').innerHTML = grupoEd();
  h.el.addEventListener('click', async (e) => {
    if (e.target.closest('#masGrupo')) { h.el.querySelector('#gruposEd').insertAdjacentHTML('beforeend', grupoEd()); return; }
    if (e.target.closest('[data-quitar-grupo]')) { e.target.closest('.grupo-ed').remove(); return; }
    if (!e.target.closest('#guardarOp')) return;
    const antes = (n) => (p.opciones || []).find((g) => g.nombre === n);
    const grupos = [...h.el.querySelectorAll('.grupo-ed')].map((g) => ({
      ...(antes(g.querySelector('[data-g=nombre]').value.trim())?.max ? { max: antes(g.querySelector('[data-g=nombre]').value.trim()).max } : {}),
      nombre: g.querySelector('[data-g=nombre]').value.trim(),
      tipo: g.querySelector('[data-g=tipo]').value,
      obligatorio: g.querySelector('[data-g=obligatorio]').checked,
      opciones: g.querySelector('[data-g=opciones]').value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
        const m = /^(.*?)\s*\+\s*\$?\s*(\d+(?:\.\d+)?)\s*$/.exec(l);
        const o = m ? { nombre: m[1].trim(), precio: Number(m[2]) } : { nombre: l, precio: 0 };
        const viejo = antes(g.querySelector('[data-g=nombre]').value.trim())?.opciones.find((x) => x.nombre === o.nombre);
        return viejo?.agotado ? { ...o, agotado: true } : o;
      }),
    })).filter((g) => g.nombre || g.opciones.length);
    try {
      const r = await api(`/api/mi-puesto/productos/${p.id}/opciones`, { method: 'PUT', body: { grupos } });
      p.opciones = r.opciones; editando = null; pintarProductos(); h.cerrar();
      toast(grupos.length ? 'Opciones guardadas' : 'Sin opciones');
    } catch (err) { h.el.querySelector('#opErr').textContent = err.message; }
  });
}

/* ---------- vendo en ruta: compartir mi ubicación y atender llamados ---------- */
$('#ambulante').addEventListener('click', async () => {
  try {
    ({ puesto } = await api('/api/mi-puesto', { method: 'PATCH', body: { ambulante: !puesto.ambulante } }));
    if (!puesto.ambulante) pararRuta(false);
    pintarPuesto(); toast(puesto.ambulante ? 'Listo: en Pedidos tienes "Salir a vender"' : 'Ya no apareces como vendedor en ruta');
  } catch (e) { toast(e.message); }
});
let vigia = null, ultimoEnvio = 0;
function salirRuta() {
  if (!navigator.geolocation) { toast('Tu celular no permite compartir ubicación'); return; }
  enRuta = true; pintarRuta();
  vigia = navigator.geolocation.watchPosition(async (pos) => {
    if (Date.now() - ultimoEnvio < 15000) return;          // cada 15 s basta y ahorra datos
    ultimoEnvio = Date.now();
    try { await api('/api/mi-puesto/ruta', { method: 'POST', body: { lat: pos.coords.latitude, lng: pos.coords.longitude } }); }
    catch (err) { toast(err.message); }
  }, () => { toast('No pudimos leer tu ubicación. Revisa el permiso de ubicación.'); pararRuta(); },
  { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
}
async function pararRuta(avisar = true) {
  if (vigia != null) navigator.geolocation.clearWatch(vigia);
  vigia = null; enRuta = false; ultimoEnvio = 0;
  if (avisar) { try { await api('/api/mi-puesto/ruta', { method: 'DELETE' }); } catch { /* */ } }
  pintarRuta();
}
const estLlamado = { pendiente: ['warn', 'Nuevo'], voy: ['ok', 'Vas para allá'], atendido: ['dark', 'Atendido'], no_puedo: ['no', 'No pudiste'], cancelado: ['no', 'Cancelado'] };
function pintarRuta() {
  if (!puesto?.ambulante) { $('#rutaCaja').innerHTML = ''; return; }
  const vivos = llamados.filter((l) => ['pendiente', 'voy'].includes(l.estado));
  $('#rutaCaja').innerHTML = `<div class="ruta-caja">
    <div class="item" style="padding:0;border:0"><span class="txt"><b>${enRuta ? '🟢 Andas vendiendo' : 'Vendo en ruta'}</b><br><span class="m">${enRuta ? 'Tus clientes te ven en el mapa. Deja esta pantalla abierta.' : 'Sal a vender y te verán en el mapa de Mandi.'}</span></span>
      <button type="button" class="${enRuta ? 'out' : 'ok'}" id="btnRuta">${enRuta ? 'Terminar' : 'Salir a vender'}</button></div>
    ${vivos.length || llamados.length ? `<h3 style="margin:14px 0 6px;font-size:1rem">Te llaman a su calle${vivos.length ? ` · ${vivos.length}` : ''}</h3>` : ''}
    ${llamados.slice(0, 8).map((l) => `<div class="orden llamado ${l.estado}" style="margin:8px 0 0"><div class="cuerpo">
      <div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(l.cliente)}</b><span class="chip ${estLlamado[l.estado][0]}">${estLlamado[l.estado][1]}</span></div>
      <p class="m">${esc(l.direccion)}${l.referencia ? ` · ${esc(l.referencia)}` : ''}</p>
      ${l.nota ? `<p style="margin-top:4px">“${esc(l.nota)}”</p>` : ''}
      ${['pendiente', 'voy'].includes(l.estado) ? `<div class="fila" style="margin-top:8px">
        ${l.estado === 'pendiente' ? `<button class="ok sm" data-llamado="${l.id}" data-acc="voy">Voy${cuotaLlamado ? ` (${dinero(cuotaLlamado)})` : ''}</button>` : `<button class="ok sm" data-llamado="${l.id}" data-acc="atendido">Ya pasé</button>`}
        ${l.lat != null ? `<a class="btn out sm" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${l.lat},${l.lng}">${ic('nav', 16)}Ir</a>` : ''}
        <button class="ghost sm" data-llamado="${l.id}" data-acc="no_puedo">No puedo</button></div>` : ''}
    </div></div>`).join('')}</div>`;
}
$('#rutaCaja').addEventListener('click', async (e) => {
  if (e.target.closest('#btnRuta')) { if (enRuta) pararRuta(); else salirRuta(); return; }
  const b = e.target.closest('[data-llamado]'); if (!b) return;
  b.disabled = true;
  try {
    await api(`/api/mi-puesto/llamados/${b.dataset.llamado}/${b.dataset.acc}`, { method: 'POST' });
    toast({ voy: 'Le avisamos que vas para allá', atendido: '¡Listo!', no_puedo: 'Le avisamos que no puedes pasar' }[b.dataset.acc]);
    await cargarLlamados();
  } catch (err) { toast(err.message); b.disabled = false; }
});
async function cargarLlamados() {
  if (!puesto?.ambulante) return;
  ({ llamados } = await api('/api/mi-puesto/llamados'));
  pintarRuta(); revisarTimbre();
}

/* ---------- productos ---------- */
function pintarProductos() {
  const secs = [...new Set(productos.map((p) => p.seccion).filter(Boolean))];
  if ($('#listaSecciones')) $('#listaSecciones').innerHTML = secs.map((x) => `<option value="${esc(x)}">`).join('');
  let secAnt = null;
  const titulo = (p) => { const x = p.seccion || (secs.length ? 'Otros' : ''); if (x === secAnt) return ''; secAnt = x; return x ? `<div class="sec-menu-v">${esc(x)}</div>` : ''; };
  const orden = secs.length ? [...productos].sort((a, b) => (secs.indexOf(a.seccion) + 1 || 999) - (secs.indexOf(b.seccion) + 1 || 999)) : productos;
  $('#productos').innerHTML = orden.map((p) => titulo(p) + (editando === p.id
    ? `<div class="item" style="display:block"><b>${esc(p.nombre)}</b>
         <div class="fila" style="margin-top:10px"><input type="number" inputmode="decimal" min="0" step="0.5" value="${p.precio}" id="precio-${p.id}" aria-label="Precio de ${esc(p.nombre)}">
         <button class="pri" data-guardar="${p.id}">Guardar</button></div>
         <input id="sec-${p.id}" maxlength="40" list="listaSecciones" value="${esc(p.seccion || '')}" placeholder="Sección: Hamburguesas, Bebidas…" aria-label="Sección de ${esc(p.nombre)}" style="margin-top:8px">
         <textarea id="desc-${p.id}" maxlength="200" rows="2" placeholder="Descripción (opcional): ingredientes, tamaño…" aria-label="Descripción de ${esc(p.nombre)}" style="margin-top:8px">${esc(p.descripcion || '')}</textarea>
         <div class="fila" style="margin-top:8px;align-items:end"><div><label for="exist-${p.id}" style="margin-top:0">Porciones que quedan</label>
           <input type="number" inputmode="numeric" min="0" step="1" id="exist-${p.id}" value="${p.existencias ?? ''}" placeholder="Sin límite"></div>
           <button class="out" data-guardar-exist="${p.id}">Guardar</button></div>
         <button class="out blk" data-rescate="${p.id}" style="margin-top:8px">🌙 ${p.oferta_hasta && new Date(p.oferta_hasta) > new Date() ? `En rescate a ${dinero(p.oferta_precio)} · cambiar` : 'Rescate de cierre (lo que sobró, más barato)'}</button>
         <button class="out blk" data-opciones="${p.id}" style="margin-top:8px">${ic('menu', 18)}Opciones (salsa, extras…)${p.opciones?.length ? ` · ${p.opciones.length}` : ''}</button>
         <div class="fila" style="margin-top:8px"><button class="ghost" data-quitar="${p.id}">Quitar del menú</button>${p.foto_id ? `<button class="ghost" data-sin-foto="${p.id}">Quitar foto</button>` : ''}<button class="out" data-cancelar>Cancelar</button></div></div>`
    : `<div class="item ${p.disponible ? '' : 'agotado-v'}"><button class="foto-prod" data-foto="${p.id}" aria-label="${p.foto_id ? 'Cambiar' : 'Agregar'} foto de ${esc(p.nombre)}">${p.foto_id ? `<img src="/img/p/${p.foto_id}" alt="" loading="lazy">` : `${ic('camera', 22)}<span>Foto</span>`}</button>
       <button class="txt" style="background:none;min-height:0;padding:0;display:block;text-align:left" data-editar="${p.id}">
         <b>${esc(p.nombre)}</b>${p.descripcion ? `<br><span class="m desc-prod">${esc(p.descripcion)}</span>` : ''}<br><span class="m">${dinero(p.precio)}${p.unidad !== 'pieza' ? ' / ' + (p.unidad === 'kg' ? 'kilo' : esc(p.unidad)) : ''}${p.existencias != null ? ` · quedan ${Number(p.existencias)}` : ''}${p.oferta_hasta && new Date(p.oferta_hasta) > new Date() ? ` · 🌙 ${dinero(p.oferta_precio)}` : ''}${p.opciones?.length ? ` · ${p.opciones.length} opción${p.opciones.length > 1 ? 'es' : ''}` : ''} · editar</span></button>
       <button class="interruptor ${p.disponible ? 'on' : ''}" role="switch" aria-checked="${!!p.disponible}" data-hay="${p.id}" aria-label="${esc(p.nombre)}: ${p.disponible ? 'hay' : 'agotado'}"><span></span></button></div>${botonPromo(p)}${botonHayOp(p)}`)).join('')
    || `<div class="vacio">${ic('menu', 40)}<p>Aún no tienes productos. Agrega el primero abajo.</p></div>`;
}

/* ---------- fotos: se reducen en el celular antes de subirlas (más rápido y sin gastar datos) ---------- */
let fotoPara = null;
async function reducirFoto(archivo, max = 900) {
  const img = await createImageBitmap(archivo).catch(() => null);
  if (!img) throw new Error('No se pudo leer la foto. Prueba con otra.');
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, mal) => c.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo preparar la foto'))), 'image/jpeg', 0.82));
}
/* ---------- logo y portada del puesto ---------- */
let imgPara = null;
function pintarImagenes() {
  if (!puesto) return;
  $('#prevLogo').style.backgroundImage = puesto.logo_id ? `url(/img/p/${puesto.logo_id})` : '';
  $('#prevLogo').textContent = puesto.logo_id ? '' : iniciales(puesto.nombre);
  $('#prevPortada').style.backgroundImage = puesto.portada_id ? `url(/img/p/${puesto.portada_id})` : '';
  for (const t of ['logo', 'portada']) document.querySelector(`[data-quitar-img="${t}"]`).classList.toggle('oculto', !puesto[t + '_id']);
}
$('#imagenes').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-img]');
  if (b) { imgPara = b.dataset.img; $('#imgInput').value = ''; $('#imgInput').click(); return; }
  const q = e.target.closest('[data-quitar-img]'); if (!q) return;
  try { await api(`/api/mi-puesto/imagen/${q.dataset.quitarImg}`, { method: 'DELETE' }); puesto[q.dataset.quitarImg + '_id'] = null; pintarImagenes(); toast('Listo'); }
  catch (err) { toast(err.message); }
});
$('#imgInput').addEventListener('change', async (e) => {
  const archivo = e.target.files?.[0]; if (!archivo || !imgPara) return;
  const tipo = imgPara; imgPara = null;
  try {
    const blob = await reducirFoto(archivo, tipo === 'logo' ? 500 : 1400);
    const r = await fetch(`/api/mi-puesto/imagen/${tipo}`, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'No se pudo subir la imagen');
    puesto[tipo + '_id'] = d[tipo + '_id']; pintarImagenes(); toast(tipo === 'logo' ? '¡Tu logo quedó!' : '¡Tu portada quedó!');
  } catch (err) { toast(err.message); }
});

$('#fotoInput').addEventListener('change', async (e) => {
  const archivo = e.target.files?.[0]; if (!archivo || !fotoPara) return;
  const id = fotoPara; fotoPara = null;
  const btn = document.querySelector(`[data-foto="${id}"]`); if (btn) btn.classList.add('subiendo');
  try {
    const blob = await reducirFoto(archivo);
    const r = await fetch(`/api/mi-puesto/productos/${id}/foto`, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'No se pudo subir la foto');
    productos = productos.map((p) => (p.id === id ? { ...p, foto_id: d.producto.foto_id } : p));
    pintarProductos(); toast('Foto lista');
  } catch (err) { toast(err.message); btn?.classList.remove('subiendo'); }
});
async function quitarFoto(id) {
  try {
    await api(`/api/mi-puesto/productos/${id}/foto`, { method: 'DELETE' });
    productos = productos.map((p) => (p.id === id ? { ...p, foto_id: null } : p));
    editando = null; pintarProductos(); toast('Foto quitada');
  } catch (err) { toast(err.message); }
}

async function cambiarProducto(id, body, msg) {
  try {
    const { producto } = await api(`/api/mi-puesto/productos/${id}`, { method: 'PATCH', body });
    productos = producto.activo ? productos.map((p) => (p.id === id ? producto : p)) : productos.filter((p) => p.id !== id);
    editando = null; pintarProductos(); if (msg) toast(msg);
  } catch (e) { toast(e.message); }
}

$('#productos').addEventListener('click', (e) => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.promo) { editarPromo(productos.find((x) => x.id === Number(t.dataset.promo))); return; }
  if (t.dataset.hayOp) { hayOpciones(productos.find((x) => x.id === Number(t.dataset.hayOp))); return; }
  if (t.dataset.hay) { const p = productos.find((x) => x.id === Number(t.dataset.hay)); cambiarProducto(p.id, { disponible: !p.disponible }, p.disponible ? `${p.nombre}: se acabó` : `${p.nombre}: hay`); }
  else if (t.dataset.editar) { editando = Number(t.dataset.editar); pintarProductos(); }
  else if (t.dataset.guardar) { const id = Number(t.dataset.guardar); cambiarProducto(id, { precio: Number($(`#precio-${id}`).value), descripcion: $(`#desc-${id}`).value.trim(), seccion: $(`#sec-${id}`).value.trim() }, 'Producto actualizado'); }
  else if (t.dataset.quitar) { cambiarProducto(Number(t.dataset.quitar), { activo: false }, 'Producto quitado'); }
  else if (t.dataset.foto) { fotoPara = Number(t.dataset.foto); $('#fotoInput').value = ''; $('#fotoInput').click(); }
  else if (t.dataset.sinFoto) { quitarFoto(Number(t.dataset.sinFoto)); }
  else if (t.dataset.opciones) { editarOpciones(productos.find((x) => x.id === Number(t.dataset.opciones))); }
  else if (t.dataset.guardarExist) {
    const id = Number(t.dataset.guardarExist), v = $(`#exist-${id}`).value.trim();
    cambiarProducto(id, { existencias: v === '' ? null : Number(v) }, v === '' ? 'Sin límite de porciones' : `Quedan ${v}`);
  }
  else if (t.dataset.rescate) { editarRescate(productos.find((x) => x.id === Number(t.dataset.rescate))); }
  else if ('cancelar' in t.dataset) { editando = null; pintarProductos(); }
});

$('#nuevo').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#pErr').textContent = '';
  try {
    const { producto } = await api('/api/mi-puesto/productos', { method: 'POST', body: {
      nombre: $('#pNombre').value.trim(), precio: Number($('#pPrecio').value), unidad: $('#pUnidad').value, descripcion: $('#pDesc').value.trim() || null, seccion: $('#pSeccion').value.trim() || null } });
    productos.push(producto); pintarProductos(); e.target.reset(); toast('Producto agregado');
  } catch (err) { $('#pErr').textContent = err.message; }
});

/* ---------- pedidos ---------- */
const CHIP = { enviado: 'warn', aceptado: 'info', listo: 'ok', en_camino: 'brand', entregado: 'ok', cancelado: 'no' };
/** "Listo en 12 min" / "Ya se pasó el tiempo", según lo que el puesto dijo al aceptar. */
function faltaTxt(p) {
  if (!p.listo_estimado) return '';
  const min = Math.round((new Date(p.listo_estimado) - Date.now()) / 60000);
  const rep = p.modo === 'domicilio' && !p.entrega_puesto;
  return min > 0 ? `<p class="m falta">⏱️ Listo en <b>${min} min</b>${rep ? ' · el repartidor llega a esa hora' : ''}</p>`
    : `<p class="m falta tarde">⏱️ <b>Ya se pasó el tiempo</b>${rep ? ': el repartidor puede estar esperando' : ''}</p>`;
}
// Efectivo con repartidor de Mandi: le cobra los productos al repartidor al entregárselos
const cobraAlRepartidor = (p) => p.metodo_pago === 'efectivo' && !p.repartidor_propio;
/** Lo que se dan puesto y repartidor al recoger (con el envío que el puesto paga si no pudo llevarlo). */
function pagadoTxt(p) {
  const ep = Number(p.envio_puesto || 0), n = esc(p.repartidor_nombre);
  if (!ep) return `${n} me pagó ${dinero(p.subtotal)}`;
  const neto = Number(p.subtotal) - ep;
  return neto >= 0 ? `${n} me pagó ${dinero(neto)} (ya le descontó ${dinero(ep)} de su envío)` : `Le di ${dinero(-neto)} a ${n} (lo de su envío menos los productos)`;
}
const porPagar = (p) => p.metodo_pago === 'transferencia' && !p.pago_confirmado;
const botonPago = (p) => `<button class="ok" data-acc="pago" data-id="${p.id}">${ic('check', 18)}Ya me llegó el pago</button>`;
const ACCIONES = {
  // Aceptar = decir en cuánto estará listo: así el repartidor llega justo a tiempo
  enviado: (p) => `<div class="aceptar-caja"><b>Aceptar · ¿en cuánto lo tienes listo?</b>
      <div class="tiempos">${[5, 10, 20, 30].map((m) => `<button class="ok" data-acc="aceptar" data-min="${m}" data-id="${p.id}">${m} min</button>`).join('')}</div>
      <button class="ghost sm" data-acc="cancelar" data-id="${p.id}">Rechazar</button></div>`,
  aceptado: (p) => `${faltaTxt(p)}${porPagar(p) ? botonPago(p) : p.entrega_puesto ? `<button class="pri" data-acc="en_camino" data-id="${p.id}">${ic('bike', 18)}Va en camino</button>` : `<button class="pri" data-acc="listo" data-id="${p.id}">Marcar listo</button>`}${rescateHtml(p)}`,
  listo: (p) => (p.entrega_puesto ? `${porPagar(p) ? botonPago(p) : `<button class="pri" data-acc="en_camino" data-id="${p.id}">${ic('bike', 18)}Va en camino</button>`}${rescateHtml(p)}` : p.modo === 'recoger'
    ? (porPagar(p) ? botonPago(p)
      : `<button class="out" data-acc="no_vino" data-id="${p.id}">No vino</button><button class="ok" data-acc="entregado" data-id="${p.id}">Ya lo recogió</button>`)
    : p.repartidor_nombre
      // El puesto entrega el pedido en la mano: si es efectivo, primero cobra los productos al repartidor
      ? `<button class="ok" data-acc="pagado" data-id="${p.id}">${ic('check', 18)}${cobraAlRepartidor(p) ? pagadoTxt(p) : `Ya se lo llevó ${esc(p.repartidor_nombre)}`}</button>${Number(p.envio_puesto) && !cobraAlRepartidor(p) ? `<p class="m" style="width:100%">Dale ${dinero(p.envio_puesto)} de su envío a ${esc(p.repartidor_nombre)}</p>` : ''}`
      : `<p class="m" style="display:flex;gap:8px;align-items:center">${ic('bike', 18)}Buscando repartidor…</p>`),
  en_camino: (p) => (p.entrega_puesto ? entregaPuestoHtml(p)
    : `<p class="m" style="display:flex;gap:8px;align-items:center">${ic('bike', 18)}En camino con ${esc(p.repartidor_nombre || 'el repartidor')}</p>`),
};

/** "Hoy no puedo": el pedido pasa a los repartidores de Mandi; el cliente paga lo mismo. */
const rescateHtml = (p) => (p.entrega_puesto ? `<button class="ghost sm blk" data-acc="pasar_mandi" data-id="${p.id}" data-falta="${Math.max(0, 25 - Number(p.envio))}" data-envio="${Number(p.envio)}" style="margin-top:4px;flex:1 0 100%">Hoy no puedo, que lo lleve Mandi</button>` : '');

/** Pedido que entrega el puesto, ya en camino: link para quien lo lleva, o entregar aquí con el código. */
function entregaPuestoHtml(p) {
  const link = `${location.origin}/e/${p.entrega_token}`;
  const cobrar = p.metodo_pago === 'efectivo' ? Number(p.total) : Number(p.envio);
  const msg = `Entrega de ${puesto.nombre} para ${p.cliente_nombre}${cobrar ? ` (cobrar ${dinero(cobrar)})` : ''}. Abre este link, déjalo abierto en el camino y al llegar pide su código: ${link}`;
  return `<div class="entrega-caja">
    ${p.no_llego_at ? `<p class="m" style="color:#b42318;font-weight:700;margin-bottom:6px">El cliente reportó que no le ha llegado. Llámale.</p>` : ''}
    <a class="btn pri blk" href="https://wa.me/?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">${ic('chat', 18)}Mandar link a quien entrega</a>
    <details style="margin-top:8px"><summary class="m" style="cursor:pointer;font-weight:700">Lo entrego yo: escribir el código del cliente</summary>
      <div class="fila" style="margin-top:8px;gap:8px"><input class="input-codigo" data-codigo-de="${p.id}" inputmode="numeric" maxlength="4" placeholder="Código" aria-label="Código de entrega del pedido ${p.id}" style="flex:1">
      <button class="ok" data-acc="entregar_puesto" data-id="${p.id}">Entregar</button></div></details>
    <button class="ghost sm blk" data-acc="no_estaba" data-id="${p.id}" style="margin-top:6px">El cliente no estaba</button>
    <p class="m" style="margin-top:6px">Ya va en camino: no se puede cancelar.</p></div>`;
}

/** Quién lleva el pedido; si espera al mandadito del puesto, botón para soltarlo a Mandi. */
function repartoTxt(p) {
  if (p.modo !== 'domicilio' || !['aceptado', 'listo', 'en_camino'].includes(p.estado)) return '';
  if (p.entrega_puesto) return p.estado === 'en_camino' ? `<p class="m">${ic('store', 16)} Lo entregas tú${p.entrega_lat != null ? ' · el cliente ya ve la ubicación en vivo' : ''}</p>`
    : `<p class="m">${ic('store', 16)} Lo entregas tú · ${Number(p.envio) ? `envío ${dinero(p.envio)} (te quedas ${dinero(Number(p.envio) - (Number(p.cuota_puesto) - 3 > 0 ? 3 : 0))}${p.envio_km ? ` · ${String(p.envio_km)} km` : ''})` : `envío gratis${p.envio_km != null ? ` · ${String(p.envio_km)} km` : ''}`}</p>`;
  if (p.repartidor_nombre) {
    // Foto del repartidor: el pedido se entrega solo a esta persona
    const vehiculo = { moto: 'en moto', bici: 'en bici', auto: 'en auto', pie: 'a pie' }[p.repartidor_vehiculo] || '';
    return `<div class="quien-lleva">${p.repartidor_foto ? `<span class="cara" style="background-image:url(/img/r/${p.repartidor_foto})" role="img" aria-label="Foto de ${esc(p.repartidor_nombre)}"></span>` : `<span class="cara" style="display:grid;place-items:center">${ic('bike', 24)}</span>`}
      <span><b>${esc(p.repartidor_nombre)}</b> ${vehiculo}<br><span class="m">${p.estado === 'en_camino' ? 'Va en camino' : 'Entrégalo solo a esta persona'}</span></span></div>`;
  }
  if (p.exclusivo) {
    const hora = p.se_suelta ? new Date(p.se_suelta).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' }) : null;
    return `<div style="background:#eef6fb;border-radius:12px;padding:10px 12px;margin-top:4px">
      <b style="display:block">Esperando a tu mandadito</b>
      <span class="m">${hora ? `Se pasa solo a los repartidores de Mandi a las ${hora} si tu mandadito no lo toma.` : 'Solo tu mandadito lo puede tomar.'}</span>
      <button class="out sm blk" data-acc="soltar" data-id="${p.id}" style="margin-top:8px">Mandarlo con un repartidor de Mandi</button></div>`;
  }
  return `<p class="m">${ic('bike', 16)} Buscando repartidor de Mandi…</p>`;
}

/** Cómo le llega el dinero al puesto. */
function pagoTxt(p) {
  if (p.metodo_pago === 'transferencia') {
    return p.pago_confirmado
      ? `<p class="m" style="color:#08744a;font-weight:700">Transferencia recibida ✓</p>`
      : `<p class="m" style="background:var(--warn-soft);color:#7a3d00;padding:8px 10px;border-radius:10px">Te va a transferir ${dinero(p.subtotal)}. Revisa tu banco y confírmalo antes de entregarlo.</p>`;
  }
  if (p.modo === 'domicilio' && p.entrega_puesto) return `<p class="m">Efectivo: quien lo entrega cobra ${dinero(p.total)} al cliente</p>`;
  if (p.modo === 'domicilio' && p.repartidor_propio) return `<p class="m">Efectivo: lo cobra tu mandadito</p>`;
  return `<p class="m">${p.modo === 'domicilio' ? `Efectivo: el repartidor te paga ${dinero(p.subtotal)} al recoger. No lo sueltes sin cobrar.` : 'Efectivo: te paga al recoger'}</p>`;
}

/** Cuánto lleva el pedido sin aceptar: "Recién llegó" · "Esperando 3 min" (en rojo desde 5 min). */
function espera(fecha) {
  const min = Math.floor((Date.now() - new Date(fecha)) / 60000);
  return min < 1 ? 'Recién llegó' : `Esperando ${haceCuanto(fecha).replace('hace ', '')}`;
}

const primerNombre = (n) => String(n || '').trim().split(/\s+/)[0].toUpperCase();
function tarjeta(p) {
  const hora = new Date(p.creado).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
  const acc = (ACCIONES[p.estado] || (() => ''))(p);
  return `<article class="orden ${p.estado === 'enviado' ? 'nueva' : ''}">
    <div class="top"><b>#${p.id} · ${esc(p.cliente_nombre)}</b><span class="chip ${CHIP[p.estado]}">${ESTADOS[p.estado]}</span></div>
    <div class="cuerpo">
      ${p.compartido_con ? `<p class="m" style="margin-bottom:6px">🛵 <b>Envío compartido</b>: el repartidor también recoge en ${esc(p.compartido_con)}</p>` : ''}
      ${['aceptado', 'listo'].includes(p.estado) ? `<div class="etiqueta-bolsa">#${p.id} · ${esc(primerNombre(p.cliente_nombre))} <small>escríbelo en la bolsa</small></div>` : ''}
      <div class="datos">
        <span>${ic(p.modo === 'domicilio' ? 'bike' : 'store', 16)}${p.modo === 'domicilio' ? 'A domicilio · ' + esc(p.direccion_entrega || '') : 'Pasa a recoger'}</span>
        <span>${ic('clock', 16)}${hora}${p.estado === 'enviado' ? ` <span class="espera ${Date.now() - new Date(p.creado) > 5 * 60000 ? 'tarde' : ''}">${espera(p.creado)}</span>` : ''}</span>
      </div>
      <ul>${p.items.map((i) => `<li><span>${cant(i.cantidad, i.unidad)} ${esc(i.nombre)}${i.opciones?.length ? `<span class="opc-linea">${esc(textoOpciones(i.opciones))}</span>` : ''}${notaItem(i)}</span><span>${dinero(i.importe)}</span></li>`).join('')}</ul>
      ${p.notas ? `<p class="m" style="background:var(--warn-soft);color:#7a3d00;padding:8px 10px;border-radius:10px">Nota: ${esc(p.notas)}</p>` : ''}
      <div class="linea total" style="font-size:1.05rem"><span>Total</span><span>${dinero(p.subtotal)}</span></div>
      ${pagoTxt(p)}
      ${repartoTxt(p)}
    </div>
    <div class="acciones">${acc}${p.chat ? `<button type="button" class="btn out redondo" style="flex:none;position:relative" data-chat-ped="${p.id}" aria-label="Chat con el cliente">${ic('chat', 20)}${sinLeerP[p.id] ? `<span class="punto-nuevo" style="position:absolute;top:-4px;right:-4px">${sinLeerP[p.id]}</span>` : ''}</button>` : ''}</div>
  </article>`;
}

function pintarPedidos() {
  const activos = pedidos.filter((p) => !['entregado', 'cancelado'].includes(p.estado));
  const hechos = pedidos.filter((p) => ['entregado', 'cancelado'].includes(p.estado));
  const nuevos = pedidos.filter((p) => p.estado === 'enviado').length;
  $('#nNuevos').innerHTML = nuevos ? `<span class="num">${nuevos}</span>` : '';
  $('#kActivos').textContent = activos.length;
  $('#kVendido').textContent = dinero(hechos.filter((p) => p.estado === 'entregado').reduce((s, p) => s + p.subtotal, 0));
  $('#pedidos').innerHTML = (activos.map(tarjeta).join('')
    || `<div class="vacio">${ic('receipt', 44)}<p><b>Sin pedidos por ahora</b></p><p class="m" style="margin-top:4px">${puesto.abierto_hoy ? 'Comparte tu link en los grupos para recibir pedidos.' : 'Activa "Recibiendo pedidos" arriba.'}</p></div>`)
    + (hechos.length ? `<div class="sec"><h2>Terminados hoy</h2><span class="m">${hechos.length}</span></div>${hechos.map(tarjeta).join('')}` : '');
}

$('#pedidos').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-acc]'); if (!b) return;
  if (b.dataset.acc === 'cancelar' && !(await confirmar({
    titulo: `¿Rechazar el pedido #${b.dataset.id}?`, texto: 'El cliente verá que su pedido fue cancelado. Esto no se puede deshacer.', si: 'Sí, rechazar', no: 'No, regresar', peligro: true,
  }))) return;
  if (b.dataset.acc === 'pasar_mandi' && !(await confirmar({
    titulo: '¿Que lo lleve un repartidor de Mandi?',
    texto: Number(b.dataset.falta) > 0
      ? `Tu cliente paga ${Number(b.dataset.envio) ? `$${b.dataset.envio}` : 'envío gratis'}, como acordó. Tú completas el envío del repartidor: le das $${b.dataset.falta} cuando pase por el pedido (se descuenta de lo que te paga).`
      : 'El repartidor cobra el envío al cliente, como cualquier pedido de Mandi. Tú solo pagas tus $3.',
    si: 'Sí, que lo lleve Mandi', no: 'Regresar',
  }))) return;
  if (b.dataset.acc === 'no_estaba' && !(await confirmar({
    titulo: `¿El cliente del pedido #${b.dataset.id} no estaba?`, texto: 'Antes llámale y espera unos minutos. Se cancela y ese cliente ya no podrá pedir hasta que Mandi lo revise.', si: 'Sí, no estaba', no: 'Regresar', peligro: true,
  }))) return;
  let body = b.dataset.min ? { minutos: Number(b.dataset.min) } : undefined;
  if (b.dataset.acc === 'entregar_puesto') {
    const codigo = document.querySelector(`[data-codigo-de="${b.dataset.id}"]`)?.value.trim();
    if (!codigo) { toast('Pídele al cliente su código de entrega'); return; }
    body = { codigo };
  }
  if (b.dataset.acc === 'no_vino' && !(await confirmar({
    titulo: `¿No pasó por el pedido #${b.dataset.id}?`, texto: 'Se cancela y ese cliente ya no podrá pedir hasta que Mandi lo revise.', si: 'Sí, no vino', no: 'Regresar', peligro: true,
  }))) return;
  b.disabled = true;
  try {
    await api(`/api/mi-puesto/pedidos/${b.dataset.id}/${b.dataset.acc}`, { method: 'POST', body });
    if (b.dataset.acc === 'aceptar') toast(`Aceptado: listo en ${b.dataset.min} min`);
    if (b.dataset.acc === 'pagado') toast('Listo, ya va en camino');
    if (b.dataset.acc === 'soltar') toast('Listo, ya lo ven los repartidores de Mandi');
    if (b.dataset.acc === 'en_camino') toast('En camino. Manda el link a quien lo entrega');
    if (b.dataset.acc === 'pasar_mandi') toast('Listo, ya lo ven los repartidores de Mandi');
    if (b.dataset.acc === 'entregar_puesto') toast('¡Pedido entregado!');
    await cargarPedidos();
  }
  catch (err) { toast(err.message); b.disabled = false; }
});

async function cargarPedidos() {
  const antes = new Set(pedidos.map((p) => p.id));
  ({ pedidos } = await api('/api/mi-puesto/pedidos'));
  const llegaron = pedidos.filter((p) => p.estado === 'enviado' && !antes.has(p.id));
  if (antes.size && llegaron.length) toast(`¡Pedido nuevo #${llegaron[0].id}!`);
  revisarTimbre();
  pintarPedidos();
}

try {
  let ruta, sinSaldo, cuotaPedido;
  ({ puesto, productos, propios = [], calif = null, ruta, cuota_llamado: cuotaLlamado = 2, sin_saldo: sinSaldo, cuota_pedido: cuotaPedido } = await api('/api/mi-puesto'));
  // Sin saldo para la cuota de Mandi, los clientes no pueden pedirle: se le avisa bien visible
  $('#avisoSaldo')?.remove();
  if (sinSaldo) {
    $('#pedidos').insertAdjacentHTML('beforebegin', `<div class="aviso-pago" id="avisoSaldo" style="margin-bottom:12px;background:#fde8ec">${ic('money', 22)}<span><b>Recarga tu saldo Mandi</b><br>Tus clientes no pueden pedirte hasta que recargues. Cada pedido entregado descuenta ${dinero(cuotaPedido)}.<br><button type="button" class="pri sm" data-ir-saldo style="margin-top:8px">Recargar saldo</button></span></div>`);
  }
  // Sin ubicación en el mapa: el repartidor no sabe a dónde ir
  $('#avisoUbic')?.remove();
  if (puesto.lat == null && !puesto.ambulante) {
    $('#pedidos').insertAdjacentHTML('beforebegin', `<div class="aviso-pago" id="avisoUbic" style="margin-bottom:12px">${ic('pin', 22)}<span><b>Falta la ubicación de tu local</b><br>Márcala en el mapa para que el repartidor llegue directo.<br><button type="button" class="pri sm" data-ir-ubic style="margin-top:8px">Marcar mi local</button></span></div>`);
  }
  // Si quedó compartiendo ruta (recargó la página), se sigue compartiendo
  if (ruta && puesto.ambulante) salirRuta();
  cargarLlamados().catch(() => {});
  pintarPuesto(); pintarProductos();
  await cargarPedidos();
  montarVerificacion($('#verifCaja'));
  conectar({ tipo: 'puesto' }, {
    verificacion: ({ verificado }) => { toast(verificado ? '✅ ¡Tu cuenta quedó verificada!' : 'Tus fotos de INE no se veían bien. Tómalas otra vez.'); montarVerificacion($('#verifCaja')); },
    'pedido:nuevo': cargarPedidos, 'pedido:estado': cargarPedidos, 'chat:nuevo': chatNuevoPuesto,
    'pedido:no_llego': ({ id }) => { timbre(); toast(`El cliente del pedido #${id} dice que no le ha llegado. Escríbele por el chat.`); cargarPedidos(); },
    'llamado:nuevo': () => { cargarLlamados().catch(() => {}); },
    // El repartidor tocó "Ya llegué": se le avisa al puesto con timbre
    'repartidor:llego': ({ id, nombre }) => {
      timbre(); if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
      toast(`🛵 ${nombre} ya llegó por el pedido #${id}`);
    },
    'saldo:cambio': (x) => {
      if (x?.meta) { timbre(); toast(`🎉 ¡Completaste 10 pedidos! Te regalamos ${dinero(x.meta)}`); }
      else if (x?.estado === 'aplicado') toast('¡Tu recarga ya está en tu saldo!');
      cargarSaldoPuesto().catch(() => {});
    },
  });
  setInterval(cargarPedidos, 60000);
  setInterval(pintarPedidos, 30000);          // actualiza "Esperando X min"
} catch (e) {
  $('#tPedidos').innerHTML = `<div class="panel"><p class="err" style="margin:0">${esc(e.message)}</p><p class="m" style="margin-top:10px">Sesión de ${esc(usuario.nombre)}.</p></div>`;
}

document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-ir-ubic]')) return;
  e.preventDefault();
  document.querySelector('[data-tab="ajustes"]').click();
  setTimeout(() => { $('#ubicacion').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('#uAbrir')?.click(); }, 100);
});
/* Chat con el cliente (y el repartidor): sin enseñar teléfonos */
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-chat-ped]'); if (!b) return;
  const id = Number(b.dataset.chatPed); sinLeerP[id] = 0; chatPid = id; pintarPedidos();
  chatP = await abrirChat({ titulo: `Chat del pedido #${id}`, url: `/api/mi-puesto/pedidos/${id}/chat`, yo: 'puesto',
    rapidos: ['Ya está listo', 'Se acabó un producto, ¿lo cambio?', 'Ya va en camino'], alCerrar: () => { chatP = null; chatPid = null; } });
});
function chatNuevoPuesto({ pedido_id, mensaje }) {
  if (mensaje.de === 'puesto') return;
  if (chatP?.abierto() && chatPid === pedido_id) { chatP.agregar(mensaje); return; }
  sinLeerP[pedido_id] = (sinLeerP[pedido_id] || 0) + 1;
  timbre(); toast(`💬 ${mensaje.de === 'cliente' ? 'Cliente' : 'Repartidor'} (#${pedido_id}): ${mensaje.texto}`); pintarPedidos();
}
// "Recargar" desde el aviso de saldo: lleva a Mi puesto → saldo
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-ir-saldo]')) return;
  e.preventDefault();
  document.querySelector('[data-tab="ajustes"]').click();
  setTimeout(() => $('#saldoPuesto').scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
});
