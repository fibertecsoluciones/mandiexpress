/**
 * Chat del pedido entre cliente, puesto y repartidor. Gratis (va por la misma conexión del mapa en vivo)
 * y sin enseñar teléfonos. Se abre cuando el puesto acepta y se cierra al entregar.
 */
import { query } from '../db.js';
import { HttpError } from '../util.js';
import { emitir } from '../sockets.js';

const MAX_MENSAJES = 80;
export const chatAbierto = (p) => (!!p.repartidor_id || !!p.puesto_id) && ['aceptado', 'listo', 'en_camino'].includes(p.estado);

export async function mensajes(pedidoId) {
  return (await query('SELECT id, de, texto, creado FROM mensajes WHERE pedido_id = $1 ORDER BY id', [pedidoId])).rows;
}

/** `p` = fila de pedidos (id, token, estado, repartidor_id, puesto_id, grupo_id). `de` = cliente | repartidor | puesto. */
export async function enviarMensaje(p, de, texto) {
  if (!chatAbierto(p)) throw new HttpError(409, 'El chat se abre cuando el puesto acepta el pedido y se cierra al entregarlo');
  const t = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!t) throw new HttpError(400, 'Escribe un mensaje');
  const n = (await query('SELECT COUNT(*)::int AS n FROM mensajes WHERE pedido_id = $1', [p.id])).rows[0].n;
  if (n >= MAX_MENSAJES) throw new HttpError(429, 'Ya son muchos mensajes en este pedido. Mejor llama.');
  const m = (await query('INSERT INTO mensajes (pedido_id, de, texto) VALUES ($1,$2,$3) RETURNING id, de, texto, creado', [p.id, de, t])).rows[0];
  const data = { pedido_id: p.id, mensaje: m };
  emitir(`pedido:${p.token}`, 'chat:nuevo', data);
  // Grupo (varios puestos): el cliente puede estar viendo el link de otro de los pedidos
  if (p.grupo_id != null) {
    const ts = (await query('SELECT token FROM pedidos WHERE grupo_id = $1 AND token <> $2', [p.grupo_id, p.token])).rows;
    ts.forEach((x) => emitir(`pedido:${x.token}`, 'chat:nuevo', data));
  }
  if (p.repartidor_id) emitir(`usuario:${p.repartidor_id}`, 'chat:nuevo', data);
  if (p.puesto_id) emitir(`puesto:${p.puesto_id}`, 'chat:nuevo', data);
  return m;
}
