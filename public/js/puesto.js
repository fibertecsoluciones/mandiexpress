import { $, esc, api, dinero, toast } from './comun.js';

const slug = decodeURIComponent(location.pathname.slice(1));
const KEY = `carrito:${slug}`;
let puesto, productos = [], envio = 25;
let carrito = leer(KEY, {});              // { productoId: cantidad }
let modo = 'domicilio', pago = 'efectivo', ubic = null;

function leer(k, def) { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } }
function guardar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } }

const paso = (p) => (p.unidad === 'pieza' ? 1 : 0.5);
const fmtCant = (c, u) => (u === 'pieza' ? String(c) : `${c} ${u}`);

function lineas() {
  return productos.filter((p) => carrito[p.id] > 0 && p.disponible).map((p) => ({ p, c: carrito[p.id], imp: p.precio * carrito[p.id] }));
}
const subtotal = () => lineas().reduce((s, l) => s + l.imp, 0);
const envioActual = () => (modo === 'domicilio' && puesto.lleva_domicilio ? envio : 0);

function pintarTienda() {
  document.title = `${puesto.nombre} · Mandi Express`;
  $('#hero').style.background = puesto.color;
  $('#hero').innerHTML = `<h1>${esc(puesto.nombre)}</h1>
    <div>${esc(puesto.horario || '')}${puesto.lleva_domicilio ? ' · lleva a domicilio' : ' · solo para recoger'}</div>
    ${puesto.abierto_hoy ? '' : '<p style="margin:8px 0 0"><span class="pill y">Cerrado hoy: vuelve más tarde</span></p>'}`;
  $('#productos').innerHTML = productos.map((p) => {
    const c = carrito[p.id] || 0;
    return `<div class="it"><div><b>${esc(p.nombre)}</b><br><span class="m">${p.disponible ? `${dinero(p.precio)}${p.unidad !== 'pieza' ? ' / ' + esc(p.unidad) : ''}` : 'Se acabó por hoy'}</span></div>
      ${p.disponible && puesto.abierto_hoy
        ? `<div class="qty"><button data-menos="${p.id}" aria-label="Menos ${esc(p.nombre)}" ${c ? '' : 'disabled'}>−</button><output>${esc(fmtCant(c, p.unidad))}</output><button data-mas="${p.id}" aria-label="Más ${esc(p.nombre)}">+</button></div>`
        : '<span class="pill r">No disponible</span>'}</div>`;
  }).join('') || '<p class="vacio">Este puesto aún no tiene productos.</p>';
  const ls = lineas();
  $('#barra').classList.toggle('oculto', !ls.length);
  $('#verPedido').textContent = `Ver pedido (${ls.length}) · ${dinero(subtotal())}`;
}

function pintarPedido() {
  $('#lineas').innerHTML = lineas().map((l) => `<div class="tot"><span>${esc(fmtCant(l.c, l.p.unidad))} ${l.p.unidad === 'pieza' ? '× ' : ''}${esc(l.p.nombre)}</span><span>${dinero(l.imp)}</span></div>`).join('')
    + (envioActual() ? `<div class="tot m"><span>Envío (mandadito)</span><span>${dinero(envioActual())}</span></div>` : '');
  const opt = (grupo, k, l, extra, sel) => `<button type="button" class="opt" data-${grupo}="${k}" aria-pressed="${sel}"><i></i><span>${l}</span>${extra ? `<span class="m">${extra}</span>` : ''}</button>`;
  $('#modos').innerHTML = (puesto.lleva_domicilio ? opt('modo', 'domicilio', 'Mandadito a mi casa', '+' + dinero(envio), modo === 'domicilio') : '')
    + opt('modo', 'recoger', 'Paso a recoger', 'gratis', modo === 'recoger');
  $('#pagos').innerHTML = opt('pago', 'efectivo', 'Efectivo al recibir', '', pago === 'efectivo') + opt('pago', 'transferencia', 'Transferencia', '', pago === 'transferencia');
  $('#dirBox').classList.toggle('oculto', modo !== 'domicilio');
  $('#total').textContent = dinero(subtotal() + envioActual());
}

function ver(v) {
  for (const id of ['vTienda', 'vPedido', 'vListo']) $('#' + id).classList.toggle('oculto', id !== v);
  scrollTo(0, 0);
}

document.addEventListener('click', (e) => {
  const mas = e.target.closest('[data-mas]'), menos = e.target.closest('[data-menos]');
  if (mas || menos) {
    const id = Number((mas || menos).dataset.mas || (mas || menos).dataset.menos);
    const p = productos.find((x) => x.id === id);
    const n = Math.max(0, Math.round(((carrito[id] || 0) + (mas ? paso(p) : -paso(p))) * 10) / 10);
    if (n) carrito[id] = n; else delete carrito[id];
    guardar(KEY, carrito); pintarTienda(); return;
  }
  const m = e.target.closest('[data-modo]'); if (m) { modo = m.dataset.modo; pintarPedido(); return; }
  const g = e.target.closest('[data-pago]'); if (g) { pago = g.dataset.pago; pintarPedido(); }
});

$('#verPedido').addEventListener('click', () => { pintarPedido(); ver('vPedido'); });
$('#regresar').addEventListener('click', () => { pintarTienda(); ver('vTienda'); });

$('#ubicarme').addEventListener('click', () => {
  if (!navigator.geolocation) { $('#ubicTxt').textContent = 'Tu celular no permite compartir ubicación.'; return; }
  $('#ubicTxt').textContent = 'Buscando tu ubicación…';
  navigator.geolocation.getCurrentPosition(
    (pos) => { ubic = { lat: pos.coords.latitude, lng: pos.coords.longitude }; $('#ubicTxt').textContent = 'Listo: el repartidor verá tu ubicación en el mapa.'; },
    () => { $('#ubicTxt').textContent = 'No se pudo obtener tu ubicación. Escribe bien la referencia.'; },
    { enableHighAccuracy: true, timeout: 10000 });
});

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#err').textContent = '';
  const cliente = {
    nombre: $('#nombre').value.trim(),
    telefono: $('#telefono').value.trim(),
    direccion: $('#direccion').value.trim() || undefined,
    referencia: $('#referencia').value.trim() || undefined,
    ...(ubic || {}),
  };
  if (cliente.nombre.length < 2) return void ($('#err').textContent = 'Escribe tu nombre');
  if (cliente.telefono.replace(/\D/g, '').length < 10) return void ($('#err').textContent = 'Escribe tu WhatsApp a 10 dígitos');
  const m = puesto.lleva_domicilio ? modo : 'recoger';
  if (m === 'domicilio' && !cliente.direccion) return void ($('#err').textContent = 'Escribe la dirección de entrega');
  $('#enviar').disabled = true;
  try {
    const r = await api('/api/pedidos', { method: 'POST', body: {
      puesto: slug, modo: m, metodo_pago: pago, notas: $('#notas').value.trim() || undefined,
      items: lineas().map((l) => ({ producto_id: l.p.id, cantidad: l.c })), cliente,
    } });
    guardar('cliente', { nombre: cliente.nombre, telefono: cliente.telefono, direccion: cliente.direccion, referencia: cliente.referencia });
    const mios = leer('misPedidos', []).filter((x) => x.token !== r.token).slice(0, 9);
    guardar('misPedidos', [{ id: r.id, token: r.token, puesto: puesto.nombre, fecha: Date.now() }, ...mios]);
    carrito = {}; guardar(KEY, carrito);
    $('#folio').textContent = r.id;
    $('#wa').href = r.whatsapp;
    $('#seg').href = `/p/${r.token}`;
    ver('vListo');
  } catch (err) {
    $('#err').textContent = err.message;
    if (err.status === 409) { await cargar(); }
  } finally {
    $('#enviar').disabled = false;
  }
});

async function cargar() {
  try {
    const d = await api(`/api/puestos/${encodeURIComponent(slug)}`);
    puesto = d.puesto; productos = d.productos; envio = d.envio;
    if (!puesto.lleva_domicilio) modo = 'recoger';
    for (const id of Object.keys(carrito)) if (!productos.some((p) => p.id === Number(id) && p.disponible)) delete carrito[id];
    pintarTienda();
  } catch (e) {
    $('#hero').innerHTML = `<h1>No encontramos este puesto</h1><p><a href="/" style="color:#fff">Ver lo que hay hoy</a></p>`;
    $('#hero').style.background = 'var(--rosa)';
    $('#productos').classList.add('oculto');
    if (e.status !== 404) toast(e.message);
  }
}

const c = leer('cliente', null);
if (c) { $('#nombre').value = c.nombre || ''; $('#telefono').value = c.telefono || ''; $('#direccion').value = c.direccion || ''; $('#referencia').value = c.referencia || ''; }
cargar();
