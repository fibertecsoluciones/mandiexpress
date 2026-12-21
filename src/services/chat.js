/**
 * Chat del pedido entre cliente, puesto y repartidor. Gratis (va por la misma conexión del mapa en vivo)
 * y sin enseñar teléfonos. Se abre cuando el puesto acepta y se cierra al entregar.
 */
import { query } from '../db.js';
import { HttpError } from '../util.js';
import { emitir } from '../sockets.js';

const MAX_MENSAJES = 80;
export const chatAbierto = (p) => (!!p.repartidor_id || !!p.puesto_id) && ['aceptado', 'listo', 'en_camino'].includes(p.estado);

/**
 * A quién le habla el cliente: al puesto mientras preparan; al repartidor de Mandi cuando ya está listo o en camino.
 * Si el puesto entrega con su gente, todo va al puesto (su repartidor usa el link del puesto).
 */
export const canalCliente = (p) => (p.repartidor_id && !p.entrega_puesto && ['listo', 'en_camino'].includes(p.estado) ? 'repartidor' : 'puesto');

/** `ver` = cliente (todo) | puesto | repartidor (solo su parte; los mensajes viejos sin canal los ven todos). */
export async function mensajes(pedidoId, ver = 'cliente') {
  const filtro = ver === 'cliente' ? '' : 'AND (canal IS NULL OR canal = $2)';
  return (await query(`SELECT id, de, texto, creado FROM mensajes WHERE pedido_id = $1 ${filtro} ORDER BY id`, ver === 'cliente' ? [pedidoId] : [pedidoId, ver])).rows;
}

/** `p` = fila de pedidos (id, token, estado, repartidor_id, puesto_id, grupo_id). `de` = cliente | repartidor | puesto. */
export async function enviarMensaje(p, de, texto) {
  if (!chatAbierto(p)) throw new HttpError(409, 'El chat se abre cuando el puesto acepta el pedido y se cierra al entregarlo');
  const t = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!t) throw new HttpError(400, 'Escribe un mensaje');
  const n = (await query('SELECT COUNT(*)::int AS n FROM mensajes WHERE pedido_id = $1', [p.id])).rows[0].n;
  if (n >= MAX_MENSAJES) throw new HttpError(429, 'Ya son muchos mensajes en este pedido. Mejor llama.');
  let canal = de === 'cliente' ? canalCliente(p) : de;
  // Si el repartidor ya le escribió antes de recoger, la respuesta del cliente es para él
  if (canal === 'puesto' && de === 'cliente' && p.repartidor_id && !p.entrega_puesto) {
    const ult = (await query(`SELECT de FROM mensajes WHERE pedido_id = $1 AND de <> 'cliente' ORDER BY id DESC LIMIT 1`, [p.id])).rows[0];
    if (ult?.de === 'repartidor') canal = 'repartidor';
  }
  const m = (await query('INSERT INTO mensajes (pedido_id, de, texto, canal) VALUES ($1,$2,$3,$4) RETURNING id, de, texto, creado', [p.id, de, t, canal])).rows[0];
  const data = { pedido_id: p.id, mensaje: m };
  emitir(`pedido:${p.token}`, 'chat:nuevo', data);
  // Grupo (varios puestos): el cliente puede estar viendo el link de otro de los pedidos
  if (p.grupo_id != null) {
    const ts = (await query('SELECT token FROM pedidos WHERE grupo_id = $1 AND token <> $2', [p.grupo_id, p.token])).rows;
    ts.forEach((x) => emitir(`pedido:${x.token}`, 'chat:nuevo', data));
  }
  if (canal === 'repartidor' && p.repartidor_id) emitir(`usuario:${p.repartidor_id}`, 'chat:nuevo', data);
  if (canal === 'puesto' && p.puesto_id) emitir(`puesto:${p.puesto_id}`, 'chat:nuevo', data);
  return m;
}
