/* Admin → "Mandar aviso" a negocios y repartidores, y ver quién lo vio. */
import { $, esc, api, toast, confirmar, hoja } from './comun.js';

const DESTINOS = { negocios: '🏪 Todos los negocios', repartidores: '🛵 Todos los repartidores', todos: '📣 Negocios y repartidores', uno: '👤 Una sola persona' };
const fecha = (t) => t ? new Date(t).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
const hora = (t) => new Date(t).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });

const caja = $('#avisosCaja');
if (caja) {
  caja.innerHTML = `<div class="panel"><div class="fila" style="align-items:center;justify-content:space-between;gap:8px">
      <div><b>📢 Avisos</b><p class="m" style="margin:2px 0 0">Notificación + ventana en la app. Ves quién lo vio.</p></div>
      <button class="pri sm" type="button" id="avNuevo">Mandar aviso</button></div>
    <div id="avLista"></div></div>`;
  $('#avNuevo').addEventListener('click', nuevo);
  $('#avLista').addEventListener('click', (e) => { const b = e.target.closest('[data-av]'); if (b) detalle(Number(b.dataset.av)); });
  document.querySelector('.nav [data-tab="usuarios"]')?.addEventListener('click', lista);
  lista();
}

async function lista() {
  let r; try { r = await api('/api/anuncios/admin'); } catch { return; }
  $('#avLista').innerHTML = r.anuncios.length ? r.anuncios.slice(0, 5).map((a) => `
    <button type="button" class="av-fila" data-av="${a.id}" style="width:100%;background:none;border:0;border-top:1px solid var(--line);text-align:left;cursor:pointer;color:inherit;font:inherit">
      <span class="av-n"><b>${esc(a.titulo)}</b><small>${fecha(a.creado)} · ${esc(DESTINOS[a.destino] || '')}</small></span>
      <span class="av-chip ${a.vistos === a.total ? 'ok' : 'med'}">👀 ${a.vistos}/${a.total}</span>
      <span class="av-chip ${a.enterados === a.total ? 'ok' : ''}">✅ ${a.enterados}</span>
    </button>`).join('') : '';
}

async function nuevo() {
  let gente = [];
  try { gente = (await api('/api/anuncios/admin/destinatarios')).usuarios; } catch (e) { return toast(e.message); }
  const cuenta = (f) => { const g = gente.filter(f); return `${g.length} · 🔔 ${g.filter((u) => u.con_avisos).length}`; };
  const neg = (u) => u.rol === 'vendedor', rep = (u) => u.rol === 'repartidor';
  const h = hoja(`<h2>📢 Mandar aviso</h2>
    <p class="m">Les llega como notificación (a quien activó los avisos) y les sale en una ventana cuando entren a Mandi.</p>
    <form id="avForm" novalidate>
      <label for="avPara">Para</label>
      <select id="avPara">
        <option value="negocios">${DESTINOS.negocios} · ${cuenta(neg)}</option>
        <option value="repartidores">${DESTINOS.repartidores} · ${cuenta(rep)}</option>
        <option value="todos">${DESTINOS.todos} · ${cuenta(() => true)}</option>
        <option value="uno">${DESTINOS.uno}</option>
      </select>
      <div id="avUnoCaja" class="oculto"><label for="avUno">¿A quién?</label><select id="avUno">${gente.map((u) =>
        `<option value="${u.id}">${rep(u) ? '🛵' : '🏪'} ${esc(u.puesto || u.nombre)}${u.puesto ? ' · ' + esc(u.nombre) : ''}${u.con_avisos ? ' 🔔' : ''}</option>`).join('')}</select></div>
      <label for="avTit">Título</label><input id="avTit" maxlength="60" placeholder="Ej. ¿Ya tienes tu flyer?">
      <label for="avMsg">Mensaje</label><textarea id="avMsg" maxlength="600" rows="5" placeholder="Escribe el aviso…"></textarea>
      <p class="err" id="avErr"></p>
      <div class="fila" style="margin-top:14px"><button type="button" class="out" data-cerrar-hoja>Cancelar</button><button class="pri">Enviar aviso</button></div>
    </form>`);
  const f = h.el.querySelector('#avForm'), q = (s) => h.el.querySelector(s);
  q('#avPara').addEventListener('change', () => q('#avUnoCaja').classList.toggle('oculto', q('#avPara').value !== 'uno'));
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = { destino: q('#avPara').value, titulo: q('#avTit').value, mensaje: q('#avMsg').value };
    if (body.destino === 'uno') body.usuario_id = Number(q('#avUno').value);
    const para = body.destino === 'uno' ? q('#avUno').selectedOptions[0].textContent.replace(' 🔔', '') : DESTINOS[body.destino];
    if (!await confirmar({ titulo: '¿Enviar este aviso?', texto: `Para: ${para}`, si: 'Enviar' })) return;
    const b = f.querySelector('button.pri'); b.disabled = true; q('#avErr').textContent = '';
    try {
      const r = await api('/api/anuncios/admin', { method: 'POST', body });
      h.cerrar();
      toast(`📢 Enviado a ${r.total} · ${r.con_avisos} con notificación`);
      lista(); setTimeout(() => detalle(r.id), 400);
    } catch (err) { q('#avErr').textContent = err.message; b.disabled = false; }
  });
}

function estadoNoti(e) {
  if (e.abierto) return `<span class="av-chip ok">👆 Abrió ${hora(e.abierto)}</span>`;
  if (e.recibido) return `<span class="av-chip ok">📲 Le llegó ${hora(e.recibido)}</span>`;
  if (e.push === 'enviado') return '<span class="av-chip med">📤 Enviado</span>';
  if (e.push === 'fallo') return '<span class="av-chip no">⚠️ Falló</span>';
  return '<span class="av-chip no">🔕 Sin avisos</span>';
}
function estadoApp(e) {
  if (e.enterado) return `<span class="av-chip ok">✅ Enterado ${hora(e.enterado)}</span>`;
  if (e.visto) return `<span class="av-chip med">👀 Lo vio ${hora(e.visto)}</span>`;
  return '<span class="av-chip">⏳ No ha entrado</span>';
}

async function detalle(id) {
  let r; try { r = await api('/api/anuncios/admin/' + id); } catch (e) { return toast(e.message); }
  const { anuncio: a, envios } = r;
  const vio = envios.filter((e) => e.visto || e.abierto || e.enterado).length;
  const wa = (e) => `https://wa.me/52${String(e.telefono).replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(`Hola 👋 Te escribimos de Mandi Express. ${a.titulo}\n\n${a.mensaje}`)}`;
  hoja(`<h2>📢 ${esc(a.titulo)}</h2>
    <p class="m" style="white-space:pre-wrap">${esc(a.mensaje)}</p>
    <div class="av-res">
      <span class="av-chip ${vio === envios.length ? 'ok' : 'med'}">👀 Lo vieron ${vio} de ${envios.length}</span>
      <span class="av-chip">✅ Enterado ${envios.filter((e) => e.enterado).length}</span>
      <span class="av-chip">📲 Notificación recibida ${envios.filter((e) => e.recibido).length}</span>
    </div>
    <div>${envios.map((e) => `<div class="av-fila">
      <span class="av-n"><b>${e.rol === 'repartidor' ? '🛵' : '🏪'} ${esc(e.puesto || e.nombre)}</b>${e.puesto ? `<small>${esc(e.nombre)}</small>` : ''}
        <span style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">${estadoNoti(e)}${estadoApp(e)}</span></span>
      ${e.enterado ? '' : `<a class="out sm" href="${wa(e)}" target="_blank" rel="noopener" aria-label="Escribirle por WhatsApp">💬</a>`}
    </div>`).join('')}</div>
    <button type="button" class="out blk" data-cerrar-hoja style="margin-top:14px">Cerrar</button>`);
}
