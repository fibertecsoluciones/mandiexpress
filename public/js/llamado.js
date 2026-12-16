import { $, esc, api, toast, ic, iniciales, conectar, confirmar } from './comun.js';
import { crearMapa } from './mapa.js';

/** El cliente ve si el vendedor ambulante ya viene a su calle, y dónde anda. */
const token = location.pathname.split('/').pop();
let l = null, m = null, encuadrado = false;
$('#icAtras').innerHTML = ic('back');

const TXT = {
  pendiente: ['Le avisamos a {n}', 'Espera a que lo vea. Si va para allá, aquí te decimos.'],
  voy: ['¡{n} va para allá!', 'Ten listo tu dinero. Lo puedes ver acercarse en el mapa.'],
  atendido: ['¡Listo!', 'Gracias por usar Mandi.'],
  no_puedo: ['{n} no pudo pasar', 'Intenta con otro vendedor o más tarde.'],
  cancelado: ['Cancelaste tu llamado', ''],
};

function pintar() {
  const [t, sub] = TXT[l.estado];
  $('#titulo').textContent = l.puesto;
  $('#estado').innerHTML = `<h2>${esc(t.replace('{n}', l.puesto))}</h2><p class="m" style="margin-top:4px">${esc(sub)}</p>
    <p class="m" style="margin-top:10px">📍 ${esc(l.direccion)}</p>
    ${!l.vendedor && ['pendiente', 'voy'].includes(l.estado) ? '<p class="m" style="margin-top:6px">Ahorita no vemos su ubicación; puede estar sin señal.</p>' : ''}
    ${['pendiente', 'voy'].includes(l.estado) ? '<button class="out blk" id="cancelar" style="margin-top:14px">Ya no lo necesito</button>' : '<a class="btn pri blk" href="/cerca" style="margin-top:14px">Ver quién más anda cerca</a>'}`;
  if (!m) return;
  if (l.lat != null) m.punto('casa', l, '#14111a', 'Tú', 32);
  if (l.vendedor) m.punto('vend', l.vendedor, l.color, esc(iniciales(l.puesto)), 40, 1200);
  if (!encuadrado) { m.encuadrar([l.lat != null ? l : null, l.vendedor].filter(Boolean), { top: 40, bottom: 40 }); encuadrado = true; }
}

async function cargar() {
  try { ({ llamado: l } = await api(`/api/llamados/${encodeURIComponent(token)}`)); pintar(); }
  catch (e) { $('#estado').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}

document.addEventListener('click', async (e) => {
  if (!e.target.closest('#cancelar')) return;
  if (!(await confirmar({ titulo: '¿Cancelar tu llamado?', texto: 'Le avisamos al vendedor que ya no pase.', si: 'Sí, cancelar', no: 'No', peligro: true }))) return;
  try { await api(`/api/llamados/${encodeURIComponent(token)}/cancelar`, { method: 'POST' }); await cargar(); }
  catch (err) { toast(err.message); }
});

m = await crearMapa($('#mapa'));
await cargar();
conectar([{ tipo: 'llamado', token }, { tipo: 'hoy' }], {
  'llamado:estado': (x) => { if (l) { l.estado = x.estado; pintar(); if (x.estado === 'voy') { toast(`¡${l.puesto} va para allá!`); if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } } },
  'ambulante:pos': (x) => { if (l && x.id === l.puesto_id) { l.vendedor = { lat: x.lat, lng: x.lng }; pintar(); } },
});
setInterval(() => { if (l && ['pendiente', 'voy'].includes(l.estado)) cargar(); }, 30000);
