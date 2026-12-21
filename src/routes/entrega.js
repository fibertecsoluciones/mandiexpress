// Link de entrega: quien lleva el pedido de un puesto ("Yo los entrego") lo abre sin cuenta.
// Ve a dónde va, comparte su ubicación con el cliente y entrega con el código del cliente.
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, validar, HttpError } from '../util.js';
import { cambiarEstado, pedidoDeEntrega } from '../services/pedidos.js';
import { emitir } from '../sockets.js';
import { mensajes, enviarMensaje, chatAbierto } from '../services/chat.js';

const r = Router();
const limite = rateLimit({ windowMs: 60 * 1000, limit: 40, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera un minuto.' } });
r.use(limite);

/** El link solo sirve mientras el pedido va en camino. */
async function vigente(tok) {
  const p = await pedidoDeEntrega(tok);
  if (p.estado === 'entregado') throw new HttpError(410, 'Este pedido ya se entregó. ¡Gracias!');
  if (p.estado !== 'en_camino') throw new HttpError(410, 'Este pedido ya no está en camino.');
  return p;
}

r.get('/:token', ah(async (req, res) => {
  const p = await vigente(req.params.token);
  const items = (await query('SELECT nombre, cantidad, unidad FROM pedido_items WHERE pedido_id = $1 ORDER BY id', [p.id])).rows;
  // Lo que cobra al entregar: todo en efectivo, o solo el envío si los productos ya se pagaron por transferencia
  const cobrar = p.metodo_pago === 'efectivo' ? Number(p.total) : Number(p.envio);
  res.json({
    pedido: {
      id: p.id, puesto: p.puesto_nombre, cliente: p.cliente_nombre,
      direccion: p.direccion_entrega, referencia: p.referencia, notas: p.notas, lat: p.lat, lng: p.lng, cobrar, items,
    },
  });
}));

/** Su ubicación en vivo: el cliente ve la moto en su mapa. */
r.post('/:token/ubicacion', ah(async (req, res) => {
  const d = validar(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }), req.body);
  const p = await vigente(req.params.token);
  const u = await query(
    `UPDATE pedidos SET entrega_lat = $2, entrega_lng = $3, entrega_ubic_at = now()
      WHERE id = $1 AND (entrega_ubic_at IS NULL OR entrega_ubic_at < now() - interval '2 seconds') RETURNING id`, [p.id, d.lat, d.lng]);
  if (u.rowCount) emitir(`pedido:${p.token}`, 'repartidor:ubicacion', { lat: d.lat, lng: d.lng, t: Date.now() });
  res.json({ ok: true });
}));

/** Entrega con el código que le da el cliente. */
/* Chat con el cliente (sin enseñar su teléfono): habla como el puesto */
async function filaChat(p) {
  return (await query('SELECT id, token, estado, repartidor_id, grupo_id, puesto_id, entrega_puesto FROM pedidos WHERE id = $1', [p.id])).rows[0];
}
r.get('/:token/chat', ah(async (req, res) => {
  const p = await filaChat(await vigente(req.params.token));
  res.json({ abierto: chatAbierto(p), mensajes: await mensajes(p.id, 'puesto') });
}));
r.post('/:token/chat', ah(async (req, res) => {
  const p = await filaChat(await vigente(req.params.token));
  res.status(201).json({ mensaje: await enviarMensaje(p, 'puesto', req.body?.texto) });
}));

r.post('/:token/entregar', ah(async (req, res) => {
  const d = validar(z.object({ codigo: z.string().trim().min(1, 'Pide al cliente su código de entrega').max(8) }), req.body);
  const p = await vigente(req.params.token);
  await cambiarEstado(p.id, 'entregar_puesto', { id: p.dueno_id, rol: 'vendedor' }, { codigo: d.codigo });
  res.json({ ok: true });
}));

export default r;
