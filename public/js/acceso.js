import { $, api, esc } from './comun.js';

// Link personal /a/<token> (lo manda Mandi por WhatsApp): guarda los datos del cliente en este celular
// para que no tenga que escribirlos, y lo lleva a su pedido en curso o a lo que hay hoy.
const tok = decodeURIComponent(location.pathname.split('/')[2] || '');
const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };
const leer = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } };

try {
  const { cliente, pedidos } = await api(`/api/acceso/${encodeURIComponent(tok)}`);
  guardar('cliente', { nombre: cliente.nombre, telefono: cliente.telefono, direccion: cliente.direccion, referencia: cliente.referencia });
  guardar('acceso', location.href);
  // Junta sus pedidos (de cualquier celular) con los que ya conocía este celular
  const conocidos = leer('misPedidos', []);
  const deServidor = pedidos.map((p) => ({ id: p.id, token: p.token, puesto: p.puesto, color: p.color, total: p.total, fecha: new Date(p.creado).getTime() }));
  const todos = [...deServidor, ...conocidos.filter((x) => !deServidor.some((y) => y.token === x.token))]
    .sort((a, b) => b.fecha - a.fecha).slice(0, 20);
  guardar('misPedidos', todos);
  const enCurso = pedidos.find((p) => ['enviado', 'aceptado', 'listo', 'en_camino'].includes(p.estado));
  $('#titulo').textContent = `Hola, ${cliente.nombre.split(' ')[0]}`;
  $('#texto').textContent = enCurso ? 'Te llevamos a tu pedido…' : 'Te llevamos a lo que hay hoy…';
  location.replace(enCurso ? `/p/${encodeURIComponent(enCurso.token)}` : '/');
} catch (e) {
  $('#titulo').textContent = 'Este link ya no funciona';
  $('#caja').insertAdjacentHTML('beforeend', `<p class="m" style="margin-top:8px">${esc(e.message)}. Escríbenos por WhatsApp para recibir uno nuevo, o entra directo:</p>
    <a class="btn pri blk" href="/" style="margin-top:16px">Ver lo que hay hoy</a>`);
}
