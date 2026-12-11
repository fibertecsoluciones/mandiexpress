import express, { Router } from 'express';
import { guardarImagen } from '../services/imagenes.js';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, validar, HttpError } from '../util.js';
import { requiere } from '../middleware/auth.js';
import { cambiarEstado, detallePedidos, tomarMandadito, hoySQL, TZ, cuotaServicio, visibleParaRepartidor } from '../services/pedidos.js';
import { emitir } from '../sockets.js';
import { saldoDe, reglasSaldo, estadoDeCuenta, solicitarRecarga } from '../services/saldo.js';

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
  // El mandadito de un puesto no maneja saldo: la cuota la paga su puesto
  const yo = (await query(`SELECT u.puesto_id, u.foto_id, p.nombre AS puesto FROM usuarios u LEFT JOIN puestos p ON p.id = u.puesto_id WHERE u.id = $1`, [req.usuario.id])).rows[0];
  const saldo = yo?.puesto_id ? null : { ...(await saldoDe({ repartidor_id: req.usuario.id })), minimo: reglasSaldo().minimo, cuota: cuotaServicio() };
  // El teléfono del cliente solo se ve mientras lleva el pedido (para llamarle al llegar)
  for (const p of disponibles) delete p.cliente_tel;
  const activo = mios[0] || null;
  if (activo && activo.estado !== 'en_camino') delete activo.cliente_tel;
  res.json({ disponibles, activo, hoy: ganado.rows[0], saldo, puesto: yo?.puesto || null, foto_id: yo?.foto_id || null });
}));

/** Saldo Mandi: movimientos y datos para recargar. */
r.get('/saldo', ah(async (req, res) => {
  res.json({ ...(await estadoDeCuenta({ repartidor_id: req.usuario.id })), cuota: cuotaServicio() });
}));

/** El repartidor avisa que ya transfirió para recargar. Queda pendiente hasta que el admin la confirme. */
r.post('/recargas', ah(async (req, res) => {
  const d = validar(z.object({
    monto: z.number().int().min(20, 'la recarga mínima es de $20').max(5000),
    referencia: z.string().trim().max(60).optional(),
  }), req.body);
  res.status(201).json({ recarga: await solicitarRecarga({ repartidor_id: req.usuario.id }, d.monto, d.referencia) });
}));

/** Su foto de cara, una sola vez. Para cambiarla, el admin la quita y la vuelve a subir. */
r.put('/foto', express.raw({ type: ['image/jpeg', 'image/webp', 'image/png'], limit: '400kb' }), ah(async (req, res) => {
  const ya = (await query('SELECT foto_id FROM usuarios WHERE id = $1', [req.usuario.id])).rows[0];
  if (ya?.foto_id) throw new HttpError(409, 'Ya tienes foto. Para cambiarla, pídeselo a Mandi.');
  const id = await guardarImagen(req.body, req.get('content-type'));
  await query('UPDATE usuarios SET foto_id = $2 WHERE id = $1', [req.usuario.id, id]);
  emitir('admin', 'usuarios:cambio', { id: req.usuario.id });
  res.json({ foto_id: id });
}));

r.post('/:id/tomar', ah(async (req, res) => {
  // Sin foto no toma pedidos: el puesto necesita ver a quién le entrega
  const yo = (await query('SELECT foto_id FROM usuarios WHERE id = $1', [req.usuario.id])).rows[0];
  if (!yo?.foto_id) throw new HttpError(409, 'Sube tu foto para poder tomar mandaditos. El puesto la ve para saber que eres tú.');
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
  const accion = { recogido: 'recogido', entregado: 'entregar', 'no-esta': 'no_esta' }[req.params.accion];
  if (!accion) throw new HttpError(400, 'Acción no válida');
  const p = await cambiarEstado(Number(req.params.id), accion, req.usuario, { codigo: req.body?.codigo });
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
