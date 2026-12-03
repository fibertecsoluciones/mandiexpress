import { $, esc, api, dinero, conectar, iniciales } from './comun.js';

const CATS = [['', 'Todo'], ['comida', 'Comida'], ['verdura', 'Verdura y fruta'], ['pan', 'Pan'], ['productos', 'Productos'], ['servicios', 'Servicios']];
let cat = '';

function chips() {
  $('#chips').innerHTML = CATS.map(([k, l]) => `<button data-cat="${k}" aria-pressed="${cat === k}">${l}</button>`).join('');
}

async function cargar() {
  try {
    const { puestos } = await api('/api/hoy' + (cat ? `?categoria=${cat}` : ''));
    const abiertos = puestos.filter((p) => p.abierto_hoy).length;
    $('#resumen').textContent = `${abiertos} puesto${abiertos === 1 ? '' : 's'} abierto${abiertos === 1 ? '' : 's'} ahora`;
    $('#lista').innerHTML = puestos.map((p) => {
      const desde = p.productos.length ? Math.min(...p.productos.map((x) => x.precio)) : null;
      return `<a class="card puesto ${p.abierto_hoy ? '' : 'cerrado'}" href="/${esc(p.slug)}">
        <span class="av" style="background:${esc(p.color)}">${esc(iniciales(p.nombre))}</span>
        <span style="flex:1">
          <b>${esc(p.nombre)}</b><br>
          <span class="m">${esc(p.productos.slice(0, 3).map((x) => x.nombre).join(', ') || 'Sin productos por ahora')}</span><br>
          ${p.abierto_hoy ? '<span class="pill g">Abierto</span>' : '<span class="pill r">Cerrado hoy</span>'}
          <span class="m">${esc(p.horario || '')}${p.lleva_domicilio ? ' · lleva a domicilio' : ''}${desde != null ? ` · desde ${dinero(desde)}` : ''}</span>
        </span></a>`;
    }).join('') || '<p class="vacio">No hay puestos en esta categoría todavía.</p>';
  } catch (e) {
    $('#lista').innerHTML = `<p class="err">${esc(e.message)}</p>`;
  }
}

$('#chips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  cat = b.dataset.cat; chips(); cargar();
});

chips();
cargar();
conectar({ tipo: 'hoy' }, { 'puesto:cambio': cargar });
