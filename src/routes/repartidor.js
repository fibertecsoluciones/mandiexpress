import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, validar, HttpError } from '../util.js';
import { requiere } from '../middleware/auth.js';
import { cambiarEstado, detallePedidos, tomarMandadito, hoySQL, TZ, cuotaServicio, visibleParaRepartidor } from '../services/pedidos.js';
import { emitir } from '../sockets.js';
import { saldoDe, reglasSaldo, movimientos, solicitarRecarga } from '../services/saldo.js';

const r = Router();
r.use(requiere('repartidor'));

r.get('/', ah(async (req, res) => {
  const [disponibles, mios, ganado] = await Promise.all([
    // Libres para todos, más los exclusivos de su puesto si es mandadito de un puesto
    detallePedidos(`pe.modo = 'domicilio' AND pe.repartidor_id IS NULL AND pe.estado IN ('aceptado','listo') AND (${visibleParaRepartidor('$1')})`, [req.usuario.id]),
    detallePedidos(`pe.repartidor_id = $1 AND pe.estado IN ('aceptado','listo','en_camino')`, [req.usuario.id]),
    query(`SELECT COALESCE(SUM(COALESCE(pago_repartidor, envio)),0) AS total, COUNT(*)::int AS viajes FROM pedidos
            WHERE repartidor_id = $1 AND estado = 'entregado' AND ${hoySQL('actualizado', 2)}`, [req.usuario.id, TZ]),
  ]);
  const { saldo, pendiente } = await saldoDe(req.usuario.id);
  const { minimo } = reglasSaldo();
  res.json({ disponibles, activo: mios[0] || null, hoy: ganado.rows[0], saldo: { saldo, pendiente, minimo, cuota: cuotaServicio() } });
}));

/** Saldo Mandi: movimientos y datos para recargar. */
r.get('/saldo', ah(async (req, res) => {
  const { saldo, pendiente } = await saldoDe(req.usuario.id);
  const { minimo, datosRecarga } = reglasSaldo();
  res.json({ saldo, pendiente, minimo, cuota: cuotaServicio(), datosRecarga, concepto: `MANDI-${req.usuario.id}`, movimientos: await movimientos(req.usuario.id) });
}));

/** El repartidor avisa que ya transfirió para recargar. Queda pendiente hasta que el admin la confirme. */
r.post('/recargas', ah(async (req, res) => {
  const d = validar(z.object({
    monto: z.number().int().min(20, 'la recarga mínima es de $20').max(5000),
    referencia: z.string().trim().max(60).optional(),
  }), req.body);
  res.status(201).json({ recarga: await solicitarRecarga(req.usuario.id, d.monto, d.referencia) });
}));

r.post('/:id/tomar', ah(async (req, res) => {
  const p = await tomarMandadito(Number(req.params.id), req.usuario);
  res.json({ pedido: { id: p.id, estado: p.estado } });
}));

/** El celular del repartidor manda la ruta que calculó con Google; se guarda y se reenvía al cliente. */
r.post('/:id/ruta', ah(async (req, res) => {
  const d = validar(z.object({
    tramo: z.enum(['puesto', 'cliente']),
    path: z.array(z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])).min(2).max(600),
    distancia: z.number().int().min(0).max(500000),
    duracion: z.number().int().min(0).max(86400),
  }), req.body);
  const p = (await query(
    `UPDATE pedidos SET ruta = $3, ruta_tramo = $4, ruta_distancia = $5, ruta_duracion = $6, ruta_actualizada = now()
      WHERE id = $1 AND repartidor_id = $2 AND estado IN ('aceptado','listo','en_camino') RETURNING token`,
    [Number(req.params.id), req.usuario.id, JSON.stringify(d.path), d.tramo, d.distancia, d.duracion])).rows[0];
  if (!p) throw new HttpError(409, 'Este mandadito ya no está activo');
  emitir(`pedido:${p.token}`, 'repartidor:ruta', d);
  res.json({ ok: true });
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
