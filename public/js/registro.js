import { $, api, ic, formatoTelefono, marcarCampo } from './comun.js';
import { elegirUbicacion } from './mapa.js';

let tipo = 'puesto', vehiculo = 'moto';
// Mapa con pin al centro para marcar dónde está el puesto
let selector = null;
const abrirMapa = async () => { if (!selector) selector = await elegirUbicacion($('#ubicPuesto'), { alCambiar: () => marcarCampo($('#ubicPuesto'), '') }); };
abrirMapa();
const elegir = (grupo, attr, valor) => { for (const b of document.querySelectorAll(`${grupo} [${attr}]`)) b.setAttribute('aria-pressed', b.getAttribute(attr) === valor); };

$('#tipo').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tipo]'); if (!b) return;
  tipo = b.dataset.tipo; elegir('#tipo', 'data-tipo', tipo);
  $('#cPuesto').classList.toggle('oculto', tipo !== 'puesto');
  $('#cRep').classList.toggle('oculto', tipo !== 'repartidor');
  if (tipo === 'puesto') abrirMapa();
});
$('#veh').addEventListener('click', (e) => {
  const b = e.target.closest('[data-veh]'); if (!b) return;
  vehiculo = b.dataset.veh; elegir('#veh', 'data-veh', vehiculo);
});
// Si viene con ?codigo=ABC123 (link que comparte el puesto), ya se marca como repartidor de ese puesto
const q = new URLSearchParams(location.search);
if (q.get('codigo')) { $('#codigo').value = q.get('codigo').toUpperCase(); $('[data-tipo=repartidor]').click(); }
$('#telefono').addEventListener('input', (e) => { e.target.value = formatoTelefono(e.target.value); });

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#err').textContent = '';
  const tel = $('#telefono').value.replace(/\D/g, '');
  let ok = true;
  const revisa = (el, msg) => { marcarCampo(el, msg); if (msg) { if (ok) el.focus(); ok = false; } };
  revisa($('#nombre'), $('#nombre').value.trim().length >= 2 ? '' : 'Escribe tu nombre');
  revisa($('#telefono'), tel.length === 10 ? '' : 'El teléfono lleva 10 dígitos');
  revisa($('#pin'), /^\d{4,6}$/.test($('#pin').value) ? '' : 'De 4 a 6 números');
  if (tipo === 'puesto') {
    revisa($('#pNombre'), $('#pNombre').value.trim().length >= 3 ? '' : 'Escribe el nombre de tu puesto');
    revisa($('#pDir'), $('#pDir').value.trim().length >= 5 ? '' : 'Escribe dónde está tu puesto');
    if (selector) revisa($('#ubicPuesto'), selector.movido() ? '' : 'Mueve el mapa o usa tu ubicación para marcar tu puesto');
  }
  if (!ok) return;
  const body = { tipo, nombre: $('#nombre').value.trim(), telefono: tel, pin: $('#pin').value };
  if (tipo === 'puesto') {
    body.puesto = { nombre: $('#pNombre').value.trim(), categoria: $('#pCat').value, direccion: $('#pDir').value.trim(), horario: $('#pHor').value.trim() || undefined, lleva_domicilio: $('#pDom').checked };
    if (selector?.movido()) Object.assign(body.puesto, selector.valor());
  } else {
    body.vehiculo = vehiculo;
    if ($('#codigo').value.trim()) body.codigo_puesto = $('#codigo').value.trim();
  }
  const b = $('#enviar'); b.disabled = true; b.textContent = 'Enviando…';
  try {
    const r = await api('/api/auth/registro', { method: 'POST', body });
    $('#okIc').innerHTML = ic('check', 44);
    $('#listoTxt').textContent = tipo === 'puesto'
      ? 'Revisamos tu puesto y te avisamos por WhatsApp. Cuando esté aprobado, entras con tu teléfono y PIN para subir tus productos.'
      : `Revisamos tus datos y te avisamos por WhatsApp.${r.puesto ? ` Quedarás como mandadito de ${r.puesto}.` : ''} Cuando estés aprobado, entras con tu teléfono y PIN.`;
    $('#vForm').classList.add('oculto'); $('#vListo').classList.remove('oculto');
    scrollTo(0, 0);
  } catch (err) {
    $('#err').textContent = err.message; b.disabled = false; b.textContent = 'Enviar registro';
  }
});
