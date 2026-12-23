import { $, esc, api, dinero, cant, toast, conectar, requiereRol, salir, beep, distancia, minutos, ic, iniciales, submuestra, fmtDistancia, avanzarEnRuta, Seguidor, confirmar, mantenerPresionado, abrirChat, estrellas, textoOpciones, reducirFoto, metaTxt, comprobanteHtml, datosCopiables, montarVerificacion, montarPerfil, notaItem , tarjetaAvisos } from './comun.js';
import { crearMapa } from './mapa.js';

const usuario = await requiereRol('repartidor');
tarjetaAvisos('#bloqueDisp', { titulo: 'Entérate de cada mandadito', texto: 'Activa los avisos y te llega una notificación cuando haya un pedido, aunque tengas Mandi cerrada.' });
$('#nombre').textContent = `Hola, ${usuario.nombre}`;
$('#salir').innerHTML = ic('logout', 20);
$('#salir').addEventListener('click', async () => {
  if (activo && !(await confirmar({ titulo: '¿Salir con un mandadito en curso?', texto: 'El cliente dejará de ver dónde vas hasta que vuelvas a entrar.', si: 'Salir de todos modos' }))) return;
  pararGPS(); await salir();
});

let activo = null, disponibles = [], yo = null, mapaP = null, encuadrado = false;
// Ruta por calles: se calcula al empezar cada tramo y solo se recalcula si te desvías (cada cálculo cuesta)
let rutaActual = null, calculando = false, ultimoIntento = 0;
const tramoDe = (p) => (p.estado === 'en_camino' ? 'cliente' : 'puesto');
let conectado = true;
try { conectado = localStorage.getItem('repConectado') !== 'no'; } catch { /* */ }

/* ---------- conectado / desconectado (solo en este celular) ---------- */
function pintarConexion() {
  $('#conectado').setAttribute('aria-pressed', conectado);
  $('#onTxt').textContent = conectado ? 'Conectado' : 'Desconectado';
  $('#onSub').textContent = conectado ? 'Recibes mandaditos de tu colonia' : 'No verás mandaditos nuevos';
  if (SIMULAR && !$('#avisoSim')) {
    $('.ops-head').insertAdjacentHTML('beforeend', '<div id="avisoSim" style="margin-top:12px;background:#e5484d;color:#fff;border-radius:14px;padding:10px 12px;display:flex;align-items:center;justify-content:space-between;gap:10px;font-weight:700"><span>MODO SIMULACIÓN: tu ubicación no es real</span><button class="sm" id="salirSim" style="background:#fff;color:#b42318">Salir</button></div>');
    $('#salirSim').addEventListener('click', () => { salirSimulacion(); toast('Simulación apagada'); if (activo) { pararGPS(); iniciarGPS(); } });
  }
  $('#bloqueDisp').classList.toggle('oculto', !conectado || !!activo);   // con un mandadito en curso no estorban los disponibles
}
$('#conectado').addEventListener('click', () => {
  conectado = !conectado;
  try { localStorage.setItem('repConectado', conectado ? 'si' : 'no'); } catch { /* */ }
  pintarConexion();
  toast(conectado ? 'Estás conectado' : 'Te desconectaste');
});

/* ---------- GPS mientras hay mandadito ---------- */
let watchId = null, ultimoEnvio = 0, wakeLock = null, gpsTxt = '';
async function pedirWakeLock() {
  try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch { /* no soportado */ }
}
// Modo simulación (para pruebas y demos): /repartidor?simular — el repartidor avanza solo por la ruta.
// Solo funciona si el servidor lo permite (PERMITIR_SIMULACION=true en Railway) y se apaga al entregar.
const pideSimular = new URLSearchParams(location.search).has('simular');
const cfg = await api('/api/config').catch(() => ({}));
let SIMULAR = pideSimular && cfg.simulacion === true;
if (pideSimular && !SIMULAR) history.replaceState(null, '', '/repartidor');   // no permitido: se ignora
function salirSimulacion() {
  SIMULAR = false;
  if (simTimer) { clearInterval(simTimer); simTimer = null; }
  history.replaceState(null, '', '/repartidor');
  $('#avisoSim')?.remove();
  pintarConexion();
}
let simTimer = null;

let ultimaPosT = 0, msAnim = 0;
function nuevaPosicion(lat, lng, precision = 0) {
  // Lecturas muy imprecisas (más de 60 m, típico bajo techo) hacen brincar la moto: se ignoran si ya tenemos una
  if (yo && precision > 60) return;
  const t = Date.now();
  msAnim = ultimaPosT ? Math.min(5000, Math.max(300, t - ultimaPosT)) * 0.95 : 0;
  ultimaPosT = t;
  yo = { lat, lng };
  gpsTxt = SIMULAR ? 'Modo simulación: el repartidor avanza solo por la ruta.' : 'Compartiendo tu ubicación. Deja esta pantalla abierta.';
  const ahora = Date.now();
  if (ahora - ultimoEnvio > (SIMULAR ? 2000 : 5000)) { ultimoEnvio = ahora; api('/api/mandaditos/ubicacion', { method: 'POST', body: yo }).catch(() => {}); }
  actualizarMapa(); if ($('#gps')) $('#gps').textContent = gpsTxt; pintarEta();
}

function iniciarGPS() {
  if (SIMULAR) {
    if (simTimer) return;
    const arrancar = (ll) => {
      if (!yo) yo = ll;
      simTimer = setInterval(() => {
        const r = activo && rutaActual?.tramo === tramoDe(activo) ? rutaActual : null;
        const p = r ? avanzarEnRuta(r.path, yo, 12) : yo;             // ~12 m por segundo
        nuevaPosicion(p.lat, p.lng);
      }, 1000);
    };
    // Si tu ubicación real está pegada al destino (pruebas desde el mismo lugar), arranca a ~450 m para ver el recorrido
    const lejosDe = (ll) => {
      const meta = activo && (tramoDe(activo) === 'cliente' ? destino(activo) : origen(activo));
      return meta && distancia(ll, meta) < 150 ? { lat: meta.lat + 0.003, lng: meta.lng - 0.003 } : ll;
    };
    navigator.geolocation?.getCurrentPosition((pos) => arrancar(lejosDe({ lat: pos.coords.latitude, lng: pos.coords.longitude })),
      () => { const o = origen(activo) || destino(activo); if (o) arrancar({ lat: o.lat + 0.004, lng: o.lng - 0.004 }); }, { timeout: 8000 });
    return;
  }
  if (watchId != null || !navigator.geolocation) return;
  pedirWakeLock();
  watchId = navigator.geolocation.watchPosition((pos) => nuevaPosicion(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy), () => {
    gpsTxt = 'Activa la ubicación del celular para que el cliente te vea.';
    if ($('#gps')) $('#gps').textContent = gpsTxt;
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}
function pararGPS() {
  if (simTimer) { clearInterval(simTimer); simTimer = null; }
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = null; yo = null;
  wakeLock?.release().catch(() => {}); wakeLock = null;
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && watchId != null) pedirWakeLock(); });

/* ---------- pintar ---------- */
const destino = (p) => (p.lat != null ? { lat: p.lat, lng: p.lng } : null);
const origen = (p) => (p.puesto_lat != null ? { lat: p.puesto_lat, lng: p.puesto_lng } : null);
const mapsUrl = (ll, txt) => (ll ? `https://www.google.com/maps/dir/?api=1&destination=${ll.lat},${ll.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(txt || '')}`);

function ruta(p) {
  return `<div class="ruta">
    <div><i></i><span><b>${p.tipo === 'libre' ? 'Recoger / comprar en' : esc(p.puesto_nombre)}</b><br><span class="m">${esc(p.puesto_direccion || 'Recoger en el puesto')}</span></span></div>
    <div><i></i><span><b>${esc(p.cliente_nombre)}</b><br><span class="m">${esc(p.direccion_entrega || '')}${p.referencia ? ` · ${esc(p.referencia)}` : ''}</span></span></div></div>`;
}
// Lo que gana el repartidor y los km estimados del puesto a la casa.
// Mandadito de un puesto: todo el envío (la cuota la paga el puesto). Repartidor de Mandi: envío − cuota.
const ganancia = (p) => (p.ganancia_grupo != null ? p.ganancia_grupo : !p.repartidor_id && miPuesto ? Number(p.envio) : Number(p.pago_repartidor ?? p.envio));
// Varios puestos en un solo envío: paradas = el principal + los demás
const enGrupo = (p) => Array.isArray(p.grupo) && p.grupo.length > 0;
const paradas = (p) => [{ id: p.id, estado: p.estado_principal || p.estado, puesto_nombre: p.puesto_nombre, puesto_direccion: p.puesto_direccion,
  subtotal: p.subtotal, pagado_al_puesto: p.pagado_al_puesto, items: p.items }, ...(p.grupo || [])];
const kmTxt = (p) => (p.envio_km != null ? `${Number(p.envio_km).toLocaleString('es-MX')} km` : 'distancia sin calcular');
// Qué cobra al cliente: con transferencia los productos ya se pagaron al puesto y solo cobra el envío
// Efectivo con repartidor de Mandi: paga los productos al puesto al recoger
const pagaAlPuesto = (p) => !esLibre(p) && p.metodo_pago === 'efectivo' && !p.repartidor_propio && !p.pagado_al_puesto;
const aCobrar = (p) => (p.metodo_pago === 'transferencia' ? Number(p.total) - Number(p.subtotal) : Number(p.total));
const esLibre = (p) => p.tipo === 'libre';
/** Para la etiqueta de la tarjeta: corto, para que quepa en el celular. */
function listoCorto(p) {
  if (!p.listo_estimado) return 'Preparando';
  const min = Math.round((new Date(p.listo_estimado) - Date.now()) / 60000);
  return min > 0 ? `Listo en ${min} min` : 'Tardando más';
}
/** Cuándo estará listo, según lo que dijo el puesto al aceptar. */
function listoTxt(p) {
  if (p.estado === 'listo') return 'Ya está listo';
  if (!p.listo_estimado) return 'Lo están preparando';
  const min = Math.round((new Date(p.listo_estimado) - Date.now()) / 60000);
  const hora = new Date(p.listo_estimado).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
  return min > 0 ? `Listo en ${min} min (${hora})` : 'Está tardando un poco más';
}
const conCompra = (p) => esLibre(p) && Number(p.compra_max) > 0;
// Mandadito libre: el repartidor paga la compra y el cliente le paga ticket + envío
const cobroLibre = (p) => (!conCompra(p) ? `Cobra ${dinero(p.envio)} en efectivo`
  : p.compra_real != null ? `Cobra ${dinero(p.total)} (compra ${dinero(p.compra_real)} + envío)`
    : `Compra hasta ${dinero(p.compra_max)} · cobra el ticket + ${dinero(p.envio)} de envío`);
/** Envío gratis que el puesto no pudo llevar: el puesto le paga al repartidor su envío al recoger. */
const envioPuesto = (p) => Number(p.envio_puesto || 0);
function pagoPuestoTxt(p) {
  const ep = envioPuesto(p);
  if (!ep) return `Paga ${dinero(p.subtotal)} al puesto`;
  if (p.metodo_pago !== 'efectivo') return `El puesto te da ${dinero(ep)} de tu envío`;
  const neto = Number(p.subtotal) - ep;
  return neto >= 0 ? `Paga ${dinero(neto)} al puesto (ya descontados ${dinero(ep)} de tu envío)` : `El puesto te da ${dinero(-neto)} (${dinero(ep)} de tu envío menos los productos)`;
}
const cobro = (p) => esLibre(p) ? cobroLibre(p) : enGrupo(p) ? `Paga a cada puesto lo suyo · cobra ${dinero(p.total_grupo)} en efectivo` : (p.metodo_pago === 'transferencia'
  ? `Productos pagados por transferencia · ${envioPuesto(p) ? `${pagoPuestoTxt(p).toLowerCase()} · ` : ''}cobra ${dinero(aCobrar(p))} en efectivo`
  : `${pagoPuestoTxt(p)} · cobra ${dinero(p.total)} en efectivo`);
let saldo = { saldo: 0, pendiente: 0, minimo: -20, cuota: 5 };
let miPuesto = null;   // si es mandadito de un puesto, su puesto paga la cuota
const alcanza = (p) => !!miPuesto || saldo.saldo - Number(p.servicio || 0) >= saldo.minimo;

// El mapa se crea una sola vez por mandadito (cada creación es una "carga" que cobra Google).
// Al cambiar de estado solo se actualizan el título y la tarjeta; el mapa se queda.
let mapaPedidoId = null, tramoPintado = null;

function pintarActivo() {
  if (!activo) {
    $('#activo').innerHTML = ''; mapaP = null; mapaPedidoId = null; tramoPintado = null; pararGPS();
    $('#accionFija').innerHTML = ''; $('#accionFija').classList.add('oculto'); $('.app').classList.remove('con-accion');
    return;
  }
  const p = activo;
  const enCamino = p.estado === 'en_camino';
  const principal = enCamino && p.pide_codigo
    // Con código: solo se cierra si el cliente se lo da (prueba de que sí llegó)
    ? `<form class="pide-codigo" id="formCodigo" novalidate><input id="codigoEnt" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="one-time-code" placeholder="····" aria-label="Código de entrega del cliente" required>
        <button class="ok" style="min-height:60px;border-radius:18px;padding:0 18px">${ic('check', 20)}Entregado</button></form>
       <span class="ayuda-mantener">Pídele al cliente su código de 4 números</span>`
    : enCamino
    ? `<button class="ok blk" id="btnEntregar" style="min-height:60px;border-radius:18px">${ic('check', 20)}<span>Mantén presionado: entregado</span></button><span class="ayuda-mantener">Así evitas cerrarlo por un toque accidental</span>`
    : enGrupo(p) && !enCamino
    // Varios puestos: cada uno confirma que le pagaste; cuando todos confirman, te sale el camino
    ? `<div class="aviso-pago">${ic('money', 22)}<span><b>Paga a cada puesto lo suyo</b><br>Cuando todos confirmen en su app, te sale el camino.</span></div>`
    : p.estado === 'listo' && pagaAlPuesto(p)
    // En efectivo el puesto confirma que le pagaste; entonces te sale el camino solo
    ? `<div class="aviso-pago">${ic('money', 22)}<span><b>${pagoPuestoTxt(p)}</b><br>Cuando el puesto lo confirme en su app, te sale el camino.</span></div>`
    : p.estado === 'listo' && conCompra(p)
    // Mandadito con compra: escribe lo que dice el ticket (no puede pasar de lo autorizado)
    ? `<form class="pide-codigo" id="formGasto" novalidate><input id="gastoEnt" inputmode="decimal" placeholder="$ ticket" style="letter-spacing:0;font-size:1.3rem" aria-label="Cuánto gastaste">
        <button class="pri" style="min-height:60px;border-radius:18px;padding:0 16px">${ic('bag', 20)}Ya lo tengo</button></form>
       <span class="ayuda-mantener">Escribe lo que gastaste (máximo ${dinero(p.compra_max)}). Guarda el ticket para el cliente.</span>`
    : p.estado === 'listo' ? `<button class="pri blk" data-acc="recogido" style="min-height:60px;border-radius:18px">${ic('bag', 20)}${esLibre(p) ? 'Ya lo tengo' : 'Ya lo recogí'}</button>`
      : `<p class="m" style="margin-bottom:8px">${listoTxt(p)}</p><button class="out blk" data-llegue style="min-height:52px;border-radius:16px">${ic('pin', 18)}Ya llegué al puesto</button>`;

  if (mapaPedidoId !== p.id || !$('#mapa')) {      // mandadito nuevo: se arma todo, incluido el mapa
    $('#activo').innerHTML = '<div id="activoTitulo"></div><div class="mapa-mini" id="mapa"></div><div id="activoTarjeta"></div>';
    mapaP = null; encuadrado = false; mapaPedidoId = p.id; tramoPintado = null;
  }
  $('#activoTitulo').innerHTML = `<div class="sec"><h2>${enCamino ? 'Llévalo con el cliente' : esLibre(p) ? 'Ve por el mandadito' : 'Ve al puesto'}</h2><span class="chip ${enCamino ? 'brand' : 'info'}">${enCamino ? 'En camino' : p.estado === 'listo' ? 'Listo para recoger' : 'Preparando'}</span></div>`;
  $('#activoTarjeta').innerHTML = `
    <article class="orden">
      <div class="top"><b>Mandadito #${p.id}</b><span class="eta" id="eta" style="margin:0"></span></div>
      <div class="cuerpo">${ruta(p)}
        ${enGrupo(p) ? `<div style="margin:8px 0">${paradas(p).map((x, i) => `<div class="parada" style="padding:8px 0;border-bottom:1px solid var(--line)">
            <div style="display:flex;justify-content:space-between;gap:8px"><b>${i + 1}. ${esc(x.puesto_nombre)} <span class="m">#${x.id}</span></b>
            <span class="chip ${x.estado === 'en_camino' ? 'ok' : x.estado === 'listo' ? 'info' : 'warn'}">${x.estado === 'en_camino' ? '✓ Recogido' : x.estado === 'listo' ? 'Listo' : 'Preparando'}</span></div>
            <span class="m">${esc(x.puesto_direccion || '')} · le pagas <b>${dinero(x.subtotal)}</b></span>
            <ul style="margin-top:4px">${x.items.map((it) => `<li><span>${cant(it.cantidad, it.unidad)} ${esc(it.nombre)}${it.opciones?.length ? `<span class="opc-linea">${esc(textoOpciones(it.opciones))}</span>` : ''}${notaItem(it)}</span></li>`).join('')}</ul></div>`).join('')}</div>`
          : esLibre(p) ? `<p class="mandado-txt" style="margin:8px 0">${esc(p.mandado || '')}</p>`
          : `<ul>${p.items.map((i) => `<li><span>${cant(i.cantidad, i.unidad)} ${esc(i.nombre)}${i.opciones?.length ? `<span class="opc-linea">${esc(textoOpciones(i.opciones))}</span>` : ''}${notaItem(i)}</span></li>`).join('')}</ul>`}
        <p style="font-weight:700">${ic('money', 18).replace('class="ic"', 'class="ic" style="display:inline;vertical-align:-3px;margin-right:6px"')}${cobro(p)}</p>
        ${!enCamino && !enGrupo(p) && pagaAlPuesto(p) ? `<p class="m" style="margin-top:4px">Al recoger: <b>${pagoPuestoTxt(p)}</b></p>` : ''}
        <p class="m" style="margin-top:4px">Ganas <b style="color:var(--ok)">${dinero(ganancia(p))}</b> · ${kmTxt(p)}</p>
        <p class="m" id="gps" style="margin-top:6px">${esc(gpsTxt)}</p>
        <p class="m" id="rutaEstado" style="margin-top:4px;font-weight:700">${rutaMsg ? `Ruta: ${esc(rutaMsg)}` : ''}</p>
      </div>
      <div class="acciones">
        ${!enCamino && !esLibre(p) ? `<button class="btn pri" type="button" data-muestra>${ic('receipt', 18)}Mostrar en el puesto</button>` : ''}
        <button class="btn out" type="button" data-chat style="position:relative">${ic('chat', 18)}Chat${sinLeer ? `<span class="punto-nuevo">${sinLeer}</span>` : ''}</button>
        <a class="btn out" target="_blank" rel="noopener" href="${mapsUrl(enCamino ? destino(p) : origen(p), enCamino ? p.direccion_entrega : p.puesto_nombre)}">${ic('nav', 18)}Navegar con voz</a>
      </div>
      ${enCamino ? `<button class="ghost sm blk" data-acc="no-esta" style="margin-top:6px">No encuentro al cliente</button>` : ''}
    </article>`;

  $('#accionFija').innerHTML = principal;
  $('#accionFija').classList.remove('oculto');
  $('.app').classList.add('con-accion');
  const be = $('#btnEntregar');
  if (be) mantenerPresionado(be, () => accion(be, 'entregado'), { titulo: '¿Ya entregaste y cobraste?' });
  const fg = $('#formGasto');
  if (fg) {
    fg.addEventListener('submit', (e) => {
      e.preventDefault();
      const g = Number($('#gastoEnt').value.replace(/[^\d.]/g, ''));
      if (!$('#gastoEnt').value.trim() || !Number.isFinite(g)) { toast('Escribe cuánto gastaste'); return; }
      accion(fg.querySelector('button'), 'recogido', { gastado: g });
    });
  }
  const fc = $('#formCodigo');
  if (fc) {
    const inp = $('#codigoEnt');
    inp.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 4); });
    fc.addEventListener('submit', (e) => {
      e.preventDefault();
      if (inp.value.length !== 4) { toast('Escribe los 4 números que te dé el cliente'); inp.focus(); return; }
      accion(fc.querySelector('button'), 'entregado', { codigo: inp.value });
    });
  }
  const tramo = tramoDe(p);
  if (tramo !== tramoPintado) {                    // cambió el tramo (recogió el pedido): nueva ruta y reencuadre
    tramoPintado = tramo; encuadrado = false;
    rutaActual = p.ruta && p.ruta_tramo === tramo ? { tramo, path: p.ruta, distancia: p.ruta_distancia, duracion: p.ruta_duracion } : null;
    if (!rutaActual) ultimoIntento = 0;
  }
  actualizarMapa(); pintarEta(); iniciarGPS();
}

function pintarDisponibles() {
  $('#nDisp').textContent = disponibles.length ? `${disponibles.length}` : '';
  $('#disponibles').innerHTML = disponibles.map((p) => `<article class="orden">
    <div class="top"><span><span class="gana">Ganas ${dinero(ganancia(p))}</span><span class="m km"> · ${kmTxt(p)}</span></span>${esLibre(p) ? '<span class="chip brand">Mandadito</span>' : p.exclusivo ? '<span class="chip dark">De tu puesto</span>' : `<span class="chip ${p.estado === 'listo' ? 'ok' : 'info'}">${p.estado === 'listo' ? 'Listo' : listoCorto(p)}</span>`}</div>
    <div class="cuerpo">${ruta(p)}${enGrupo(p) ? `<p class="m" style="margin:4px 0">🛵 <b>${paradas(p).length} puestos, un solo viaje:</b> también ${esc(p.grupo.map((x) => x.puesto_nombre).join(' y '))} (aquí cerca)</p>` : ''}${esLibre(p) ? `<p class="mandado-txt" style="margin:6px 0">${esc((p.mandado || '').slice(0, 140))}${(p.mandado || '').length > 140 ? '…' : ''}</p><p class="m">${cobro(p)}</p>`
      : `<p class="m">${paradas(p).flatMap((x) => x.items).reduce((s, i) => s + (i.unidad === 'pieza' ? Number(i.cantidad) : 1), 0)} artículos · ${cobro(p)}</p>`}</div>
    <div class="acciones">${activo ? '<button class="dark" disabled>Termina tu mandadito actual</button>'
      : alcanza(p) ? `<button class="dark" data-tomar="${p.id}">Tomar mandadito</button>`
        : '<button class="out" data-ver-saldo>Recarga tu saldo para tomarlo</button>'}</div>
  </article>`).join('') || `<div class="vacio">${ic('bike', 44)}<p><b>No hay mandaditos por ahora</b></p><p class="m" style="margin-top:4px">Te avisamos en cuanto haya uno.</p></div>`;
}

// Avance sobre la ruta del tramo actual (pega la posición a la calle y sabe cuánto falta)
let seguidor = null, rutaSeguida = null, fueraDeRuta = 0;
function avance() {
  if (!activo || !yo || rutaActual?.tramo !== tramoDe(activo)) return null;
  if (rutaSeguida !== rutaActual.path) { seguidor = new Seguidor(rutaActual.path); rutaSeguida = rutaActual.path; fueraDeRuta = 0; }
  return seguidor.actualizar(yo);
}

function pintarEta() {
  const el = $('#eta'); if (!el || !activo) return;
  if (!yo) { el.textContent = ''; return; }
  const tramo = tramoDe(activo);
  const pr = avance();
  if (pr) {
    const seg = rutaActual.duracion * (pr.restante / Math.max(rutaActual.distancia, 1));
    el.textContent = `${fmtDistancia(pr.restante)} · ${Math.max(1, Math.round(seg / 60))} min`;
    return;
  }
  const meta = tramo === 'cliente' ? destino(activo) : origen(activo);
  if (!meta) { el.textContent = ''; return; }
  const m = distancia(yo, meta);
  el.textContent = `${fmtDistancia(m)} · ${minutos(m)} min`;
}

let rutaMsg = '';
function estadoRuta(txt) {
  if (txt !== rutaMsg) { rutaMsg = txt; console.info('[ruta]', txt); }   // el detalle técnico queda en la consola
  const el = $('#rutaEstado'); if (el) el.textContent = txt ? `Ruta: ${claro(txt)}` : '';
}
/** Mensaje corto para el repartidor (sin detalles técnicos). */
const claro = (t) => (t.startsWith('no se pudo calcular') ? 'no disponible por ahora; usa "Navegar con voz"' : t);

/** Pide la ruta a Google si no hay una para este tramo, o si el repartidor se desvió más de 80 m. */
async function revisarRuta(m) {
  if (!activo) return;
  const tramo = tramoDe(activo);
  const meta = tramo === 'cliente' ? destino(activo) : origen(activo);
  if (!meta) { estadoRuta(tramo === 'cliente' ? 'el cliente no compartió su ubicación' : 'este puesto no tiene ubicación (agrégala en el admin)'); return; }
  if (!yo) { estadoRuta('esperando tu ubicación (GPS)…'); return; }
  if (distancia(yo, meta) < 40) {               // ya llegó: no hay nada que trazar (y no gastamos una consulta)
    estadoRuta(tramo === 'cliente' ? 'llegaste con el cliente' : 'ya estás en el puesto');
    m.linea('ruta', []);
    return;
  }
  if (calculando) return;
  const av = avance();
  const ahora = Date.now();
  if (av) {
    fueraDeRuta = av.desvio > 50 ? fueraDeRuta + 1 : 0;
    estadoRuta(fueraDeRuta ? 'fuera de la ruta…' : `lista · ${fmtDistancia(av.restante)}`);
  }
  // Recalcula si de verdad se fue por otra calle: 3 lecturas seguidas a más de 50 m y 30 s desde el último cálculo
  const necesita = av ? (fueraDeRuta >= 3 && ahora - ultimoIntento > 30000) : ahora - ultimoIntento > 20000;
  if (!necesita) return;
  calculando = true; ultimoIntento = ahora;
  estadoRuta(av ? 'te desviaste, recalculando…' : 'calculando…');
  const pedidoId = activo.id;
  let r;
  try { r = await m.ruta(yo, meta); } catch (e) { r = { error: e.message }; }
  calculando = false;
  if (!activo || activo.id !== pedidoId || tramoDe(activo) !== tramo) return;
  if (!r || r.error) { estadoRuta(`no se pudo calcular (${r?.error || 'sin respuesta'}). Reintento en 20 s`); return; }
  rutaActual = { tramo, path: submuestra(r.path), distancia: r.distancia, duracion: r.duracion };
  fueraDeRuta = 0;
  m.linea('ruta', rutaActual.path); m.linea('hecha', [], '#c9c4d1', false);
  estadoRuta(`lista · ${fmtDistancia(r.distancia)}`);
  pintarEta();
  api(`/api/mandaditos/${pedidoId}/ruta`, { method: 'POST', body: rutaActual }).catch(() => {});
}

async function actualizarMapa() {
  const el = $('#mapa');
  if (!activo || !el) return;
  mapaP ||= crearMapa(el);
  const m = await mapaP;
  if (!m) { el.classList.add('oculto'); return; }
  const pr = avance();
  const visto = pr && pr.desvio < 45 ? pr.punto : yo;          // pegado a la calle si el GPS está cerca de la ruta
  const pts = [
    m.punto('puesto', origen(activo), '#e4126b', esc(iniciales(activo.puesto_nombre)), 34),
    m.punto('casa', destino(activo), '#14111a', ic('home', 16), 34),
    m.punto('yo', visto, '#1f6f8a', ic('moto', 18), 40, msAnim),
  ].filter(Boolean);
  const vigente = rutaActual?.tramo === tramoDe(activo);
  m.linea('ruta', pr ? pr.pendiente : vigente ? rutaActual.path : []);
  m.linea('hecha', pr ? pr.hecho : [], '#c9c4d1', false);
  if (!encuadrado && pts.length) { m.encuadrar(pts, { top: 36, right: 36, bottom: 36, left: 36 }); encuadrado = pts.length > 1; }
  else if (visto) m.seguir(visto);
  revisarRuta(m);
}

/* ---------- acciones ---------- */
async function accion(t, acc, body) {
  t.disabled = true;
  try {
    if (acc === 'tomar') { await api(`/api/mandaditos/${t.dataset.tomar}/tomar`, { method: 'POST' }); toast(disponibles.find((x) => x.id === Number(t.dataset.tomar))?.tipo === 'libre' ? 'Mandadito tomado. Ve por él.' : 'Mandadito tomado. Ve al puesto.'); }
    else {
      await api(`/api/mandaditos/${activo.id}/${acc}`, { method: 'POST', body });
      toast(acc === 'entregado' ? '¡Entregado! Buen trabajo' : acc === 'no-esta' ? 'Pedido cancelado. Regresa la comida al puesto.' : 'Vas en camino');
      if (acc === 'entregado' && SIMULAR) salirSimulacion();     // la simulación dura un solo mandadito
    }
    await cargar(); scrollTo(0, 0);
  } catch (err) {
    toast(err.message); t.disabled = false;
    const inp = $('#codigoEnt'); if (inp) { inp.value = ''; inp.focus(); }
    await cargar();
  }
}
/** Pantalla grande para enseñar en el puesto: número, cliente y quién lo recoge (como DiDi o Rappi). */
function mostrarEnPuesto() {
  const p = activo; if (!p) return;
  const piezas = p.items.length;
  const capa = document.createElement('div');
  capa.className = 'muestra-capa'; capa.setAttribute('role', 'dialog'); capa.setAttribute('aria-label', 'Pedido para enseñar en el puesto');
  capa.innerHTML = enGrupo(p) ? `<span class="det">Vengo por el pedido</span>
    ${paradas(p).map((x) => `<span class="det" style="font-size:1.5rem;font-weight:800">#${x.id} · ${esc(x.puesto_nombre)}</span>`).join('')}
    <span class="cli">${esc(String(p.cliente_nombre || '').trim().split(/\s+/)[0])}</span>
    ${miFoto ? `<span class="cara lg" style="background-image:url(/img/r/${miFoto});margin-top:10px"></span>` : ''}
    <span class="det"><b>${esc(usuario.nombre)}</b> · Mandi</span>
    <button class="btn cerrar" type="button">Cerrar</button>` : `<span class="det">Vengo por el pedido</span>
    <span class="num">#${p.id}</span>
    <span class="cli">${esc(String(p.cliente_nombre || '').trim().split(/\s+/)[0])}</span>
    <span class="det">${piezas} producto${piezas === 1 ? '' : 's'} · ${esc(p.puesto_nombre)}</span>
    ${miFoto ? `<span class="cara lg" style="background-image:url(/img/r/${miFoto});margin-top:10px"></span>` : ''}
    <span class="det"><b>${esc(usuario.nombre)}</b> · Mandi</span>
    <button class="btn cerrar" type="button">Cerrar</button>`;
  capa.addEventListener('click', () => capa.remove());
  document.body.append(capa);
  capa.querySelector('.cerrar').focus();
}

/** Sin foto no puede tomar mandaditos: el puesto la necesita para saber a quién entregarle. */
let miFoto = null;
function pintarFotoAviso() {
  $('#fotoAviso').innerHTML = miFoto ? '' : `<div class="foto-cara" style="margin:0 0 14px;background:var(--warn-soft);border:0">
    <span class="foto-cara-img" style="display:grid;place-items:center">${ic('user', 30)}</span>
    <span><b>Sube tu foto de cara</b><br><span class="m">El puesto la ve para saber que eres tú. Sin foto no puedes tomar mandaditos.</span>
    <label class="btn pri sm" for="fotoMia" style="margin-top:8px;display:inline-flex">Tomar foto</label></span></div>`;
}
$('#fotoMia').addEventListener('change', async (e) => {
  const f = e.target.files?.[0]; if (!f) return;
  try {
    const img = await createImageBitmap(f);
    const k = Math.min(1, 480 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.8));
    const r = await fetch('/api/mandaditos/foto', { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'No se pudo subir la foto');
    miFoto = d.foto_id; pintarFotoAviso(); toast('¡Listo! Ya puedes tomar mandaditos');
  } catch (err) { toast(err.message || 'No se pudo leer la foto'); }
  e.target.value = '';
});

/* ---------- chat con el cliente ---------- */
let chat = null, sinLeer = 0;
// Solo el botón (sin redibujar la tarjeta, para no borrar el código o el gasto que esté escribiendo)
function pintarBotonChat() {
  const b = document.querySelector('[data-chat]');
  if (b) b.innerHTML = `${ic('chat', 18)}Chat${sinLeer ? `<span class="punto-nuevo">${sinLeer}</span>` : ''}`;
}
document.addEventListener('click', async (e) => {
  if (!e.target.closest('[data-chat]') || !activo) return;
  sinLeer = 0; pintarBotonChat();
  chat = await abrirChat({ titulo: `Chat con ${activo.cliente_nombre}`, url: `/api/mandaditos/${activo.id}/chat`, yo: 'repartidor',
    rapidos: ['Voy en camino', 'Ya llegué', '¿Me das una referencia?', 'Ya tengo tu pedido'], alCerrar: () => { chat = null; } });
});

document.addEventListener('click', async (e) => {
  const ll = e.target.closest('[data-llegue]');
  if (ll && activo) {
    ll.disabled = true;
    try { await api(`/api/mandaditos/${activo.id}/llegue`, { method: 'POST' }); toast('Le avisamos al puesto que ya llegaste'); }
    catch (err) { toast(err.message); }
    setTimeout(() => { ll.disabled = false; }, 30000);   // para no estar timbrando al puesto
    return;
  }
  if (e.target.closest('[data-muestra]')) { mostrarEnPuesto(); return; }
  const t = e.target.closest('[data-tomar],[data-acc]'); if (!t) return;
  if (t.dataset.acc === 'no-esta' && !(await confirmar({
    titulo: '¿No encuentras al cliente?', texto: 'Antes llámale y espera unos minutos. Si lo marcas, el pedido se cancela: regresa la comida al puesto y él te devuelve lo que le pagaste.',
    si: 'Sí, no está', no: 'Seguir buscando', peligro: true,
  }))) return;
  accion(t, t.dataset.tomar ? 'tomar' : t.dataset.acc);
});

async function cargar() {
  const antes = new Set(disponibles.map((p) => p.id));
  const d = await api('/api/mandaditos');
  const cambio = (activo?.id ?? null) !== (d.activo?.id ?? null) || activo?.estado !== d.activo?.estado;
  disponibles = d.disponibles;
  activo = d.activo;
  $('#kGanado').textContent = dinero(d.hoy.total);
  miPuesto = d.puesto;
  miFoto = d.foto_id; pintarFotoAviso();
  saldo = d.saldo || saldo;
  pintarSaldo();
  $('#kViajes').textContent = d.hoy.viajes;
  $('#nombre').textContent = `Hola, ${usuario.nombre}${estrellas(d.calif) ? ` · ${estrellas(d.calif)}` : ''}`;
  if (conectado && antes.size && !activo && disponibles.some((p) => !antes.has(p.id))) { beep(); toast('¡Hay un mandadito nuevo!'); }
  if (cambio) pintarActivo();
  pintarDisponibles();
  pintarConexion();
}

/* ---------- saldo Mandi (prepago: la cuota de cada entrega se descuenta sola) ---------- */
let verSaldo = false, detalleSaldo = null;
const TIPO = { bono: 'Bono de bienvenida', meta: 'Bono por meta', recarga: 'Recarga', cuota: 'Cuota Mandi', ajuste: 'Ajuste' };
let comprobante = null;
function pintarSaldo() {
  if (miPuesto) {
    $('#saldoCaja').innerHTML = `<div class="panel"><span class="m">Eres mandadito de</span><b style="display:block;font-size:1.15rem">${esc(miPuesto)}</b><span class="m">Te llegan sus pedidos. La cuota de Mandi la paga el puesto.</span></div>`;
    return;
  }
  const cuota = saldo.cuota || 5;
  const bajo = saldo.saldo < cuota * 2;
  // Piloto: mientras le alcance, no ve su saldo ni la cuota; solo el avance de su bono
  if (saldo.piloto && !bajo && !saldo.pendiente) {
    // En su bono: solo el avance de la meta (se pide una vez para saberlo)
    if (!detalleSaldo && !pintarSaldo.pidiendo) { pintarSaldo.pidiendo = true; cargarSaldo().catch(() => {}).finally(() => { pintarSaldo.pidiendo = false; }); }
    const m = metaTxt(detalleSaldo?.meta, 'viajes');
    $('#saldoCaja').innerHTML = m ? `<div class="panel">${m}</div>` : '';
    return;
  }
  $('#saldoCaja').innerHTML = `<div class="panel saldo ${bajo ? 'bajo' : ''}">
    <div class="fila" style="align-items:center">
      <span><span class="m">Saldo Mandi</span><b style="display:block;font-size:1.6rem">${dinero(saldo.saldo)}</b>
        <span class="m">${saldo.pendiente ? `Recarga de ${dinero(saldo.pendiente)} por confirmar` : bajo ? (saldo.piloto ? 'Se terminó tu saldo de bienvenida. Recarga para seguir tomando mandaditos' : 'Recarga para seguir tomando mandaditos') : `Te alcanza para ${Math.max(0, Math.floor((saldo.saldo - saldo.minimo) / cuota))} mandaditos`}</span></span>
      <button class="${bajo ? 'pri' : 'out'} sm" data-ver-saldo style="flex:none">${verSaldo ? 'Cerrar' : 'Recargar'}</button>
    </div>
    ${metaTxt(detalleSaldo?.meta, 'viajes')}
    <div id="saldoDetalle" class="${verSaldo ? '' : 'oculto'}"></div></div>`;
  if (verSaldo) pintarDetalleSaldo();
}
function pintarDetalleSaldo() {
  const el = $('#saldoDetalle'); if (!el) return;
  if (!detalleSaldo) { el.innerHTML = '<p class="m" style="margin-top:12px">Cargando…</p>'; return; }
  const d = detalleSaldo;
  el.innerHTML = `<div style="margin-top:14px;border-top:1px solid var(--line);padding-top:14px">
    <b>1. Transfiere a Mandi</b>
    ${d.datosRecarga ? datosCopiables(d.datosRecarga, [['Concepto', d.concepto]]) : `<p class="m" style="margin-top:4px">Pide los datos de la cuenta al administrador.</p>${datosCopiables('', [['Concepto', d.concepto]])}`}
    <form id="fRecarga" novalidate style="margin-top:12px"><b>2. Avísanos cuánto transferiste</b>
      <div class="seg" id="montos" style="margin-top:8px">${[50, 100, 200, 300].map((m) => `<button type="button" data-monto="${m}" aria-pressed="${m === 100}">${dinero(m)}</button>`).join('')}</div>
      ${comprobanteHtml('rFoto')}
      <label for="rRef">Folio o clave de rastreo (opcional)</label><input id="rRef" maxlength="60" inputmode="text">
      <p class="err" id="rErr"></p>
      <button class="pri blk" style="margin-top:10px">Ya transferí</button>
    </form>
    <p class="m" style="margin-top:10px">El administrador revisa tu transferencia y tu saldo se actualiza solo.</p>
    <h3 style="margin:16px 0 6px;font-size:1rem">Movimientos</h3>
    ${d.movimientos.map((m) => `<div class="linea"><span>${TIPO[m.tipo] || m.tipo}${m.pedido_id ? ` #${m.pedido_id}` : ''}${m.estado !== 'aplicado' ? ` <span class="chip ${m.estado === 'pendiente' ? 'warn' : 'no'}">${m.estado === 'pendiente' ? 'por confirmar' : 'rechazada'}</span>` : ''}<br><span class="m">${new Date(m.creado).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}</span></span>
      <b style="color:${m.monto < 0 ? 'var(--ink)' : '#08744a'}">${m.monto > 0 ? '+' : ''}${dinero(m.monto)}</b></div>`).join('') || '<p class="m">Sin movimientos.</p>'}</div>`;
}
async function cargarSaldo() {
  detalleSaldo = await api('/api/mandaditos/saldo');
  saldo = { saldo: detalleSaldo.saldo, pendiente: detalleSaldo.pendiente, minimo: detalleSaldo.minimo, cuota: detalleSaldo.cuota, piloto: detalleSaldo.piloto };
  pintarSaldo();
}
let montoRecarga = 100;
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-ver-saldo]')) {
    verSaldo = !verSaldo; pintarSaldo();
    if (verSaldo) { cargarSaldo().catch((err) => toast(err.message)); $('#saldoCaja').scrollIntoView({ behavior: 'smooth' }); }
    return;
  }
  const m = e.target.closest('[data-monto]');
  if (m) { montoRecarga = Number(m.dataset.monto); for (const b of document.querySelectorAll('[data-monto]')) b.setAttribute('aria-pressed', b === m); }
});
document.addEventListener('change', async (e) => {
  if (e.target.id !== 'rFoto') return;
  const f = e.target.files?.[0]; if (!f) return;
  try { comprobante = await reducirFoto(f, 1100); $('#rFotoPrev').style.backgroundImage = `url(${comprobante})`; $('#rFotoBtn').textContent = 'Cambiar'; $('#rErr').textContent = ''; }
  catch { $('#rErr').textContent = 'No se pudo leer la foto. Prueba otra vez.'; }
});
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'fRecarga') return;
  e.preventDefault();
  if (!comprobante) { $('#rErr').textContent = 'Sube la foto de tu comprobante'; $('#rFotoCaja').focus(); return; }
  const b = e.target.querySelector('button.pri'); b.disabled = true;
  try {
    await api('/api/mandaditos/recargas', { method: 'POST', body: { monto: montoRecarga, referencia: $('#rRef').value.trim() || undefined, comprobante } });
    comprobante = null;
    toast('Listo. Te avisamos cuando se confirme tu recarga');
    await cargarSaldo();
  } catch (err) { $('#rErr').textContent = err.message; b.disabled = false; }
});

pintarConexion();
await cargar();
montarPerfil($('#perfilCaja'));
montarVerificacion($('#verifCaja'));
conectar({ tipo: 'repartidores' }, {
  verificacion: ({ verificado }) => { beep(); toast(verificado ? '✅ ¡Tu cuenta quedó verificada! Ya puedes tomar mandaditos.' : 'Tus fotos de INE no se veían bien. Tómalas otra vez.'); montarVerificacion($('#verifCaja')); },
  'mandaditos:cambio': () => cargar().catch(() => {}),
  'chat:nuevo': ({ pedido_id, mensaje }) => {
    if (mensaje.de === 'repartidor' || pedido_id !== activo?.id) return;
    if (chat?.abierto()) { chat.agregar(mensaje); return; }
    sinLeer++; beep(); toast(`${mensaje.de === 'puesto' ? 'Puesto' : 'Cliente'}: ${mensaje.texto}`); pintarBotonChat();
  },
  'saldo:cambio': (x) => {
    if (x?.meta) { beep(); toast(`🎉 ¡Completaste 10 viajes! Te regalamos ${dinero(x.meta)}`); }
    else if (x?.estado === 'aplicado') { beep(); toast('¡Tu recarga ya está en tu saldo!'); }
    else if (x?.estado === 'rechazado') toast('Tu recarga no se pudo confirmar. Revisa con el administrador.');
    cargar().catch(() => {}); if (verSaldo) cargarSaldo().catch(() => {});
  },
});
setInterval(() => cargar().catch(() => {}), 30000);
