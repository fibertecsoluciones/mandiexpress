import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, validar, HttpError } from '../util.js';
import { requiere } from '../middleware/auth.js';
import { cambiarEstado, detallePedidos, tomarMandadito, hoySQL, TZ } from '../services/pedidos.js';
import { emitir } from '../sockets.js';

const r = Router();
r.use(requiere('repartidor'));

r.get('/', ah(async (req, res) => {
  const [disponibles, mios, ganado] = await Promise.all([
    detallePedidos(`pe.modo = 'domicilio' AND pe.repartidor_id IS NULL AND pe.estado IN ('aceptado','listo')`, []),
    detallePedidos(`pe.repartidor_id = $1 AND pe.estado IN ('aceptado','listo','en_camino')`, [req.usuario.id]),
    query(`SELECT COALESCE(SUM(envio),0) AS total, COUNT(*)::int AS viajes FROM pedidos
            WHERE repartidor_id = $1 AND estado = 'entregado' AND ${hoySQL('actualizado', 2)}`, [req.usuario.id, TZ]),
  ]);
  res.json({ disponibles, activo: mios[0] || null, hoy: ganado.rows[0] });
}));

r.post('/:id/tomar', ah(async (req, res) => {
  const p = await tomarMandadito(Number(req.params.id), req.usuario);
  res.json({ pedido: { id: p.id, estado: p.estado } });
}));

r.post('/:id/:accion', ah(async (req, res) => {
  const accion = { recogido: 'recogido', entregado: 'entregar' }[req.params.accion];
  if (!accion) throw new HttpError(400, 'Acción no válida');
  const p = await cambiarEstado(Number(req.params.id), accion, req.usuario);
  res.json({ pedido: { id: p.id, estado: p.estado } });
}));

/** El celular del repartidor manda su posición mientras tiene un mandadito. */
r.post('/ubicacion', ah(async (req, res) => {
  const d = validar(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }), req.body);
  await query(
    `INSERT INTO ubicaciones (repartidor_id, lat, lng, actualizado) VALUES ($1,$2,$3,now())
     ON CONFLICT (repartidor_id) DO UPDATE SET lat = EXCLUDED.lat, lng = EXCLUDED.lng, actualizado = now()`,
    [req.usuario.id, d.lat, d.lng]);
  const act = await query(
    `SELECT token, puesto_id FROM pedidos WHERE repartidor_id = $1 AND estado IN ('aceptado','listo','en_camino')`, [req.usuario.id]);
  for (const p of act.rows) emitir(`pedido:${p.token}`, 'repartidor:ubicacion', { lat: d.lat, lng: d.lng, t: Date.now() });
  res.json({ ok: true });
}));

export default r;
