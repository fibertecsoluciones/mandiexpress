import express, { Router } from 'express';
import { guardarImagen } from '../services/imagenes.js';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, validar, HttpError } from '../util.js';
import { requiere } from '../middleware/auth.js';
import { cambiarEstado, detallePedidos, tomarMandadito, hoySQL, TZ, cuotaServicio, visibleParaRepartidor, casiListo } from '../services/pedidos.js';
import { emitir } from '../sockets.js';
import { mensajes, enviarMensaje, chatAbierto } from '../services/chat.js';
import { saldoDe, reglasSaldo, estadoDeCuenta, solicitarRecarga, enBono, entregasDe, INE_BLOQUEO } from '../services/saldo.js';

const r = Router();
r.use(requiere('repartidor'));

r.get('/', ah(async (req, res) => {
  const [disponibles, mios, ganado] = await Promise.all([
    // Libres para todos, más los exclusivos de su puesto si es mandadito de un puesto
    // De un grupo (varios puestos, un envío) solo se ofrece el principal, y cuando todos los puestos ya aceptaron
    detallePedidos(`pe.modo = 'domicilio' AND pe.repartidor_id IS NULL AND pe.estado IN ('aceptado','listo') AND (${visibleParaRepartidor('$1')})
      AND (pe.grupo_id IS NULL OR (pe.grupo_id = pe.id AND NOT EXISTS (SELECT 1 FROM pedidos g WHERE g.grupo_id = pe.id AND g.estado <> 'cancelado'
           AND (g.estado = 'enviado' OR NOT ${casiListo('g')}))))`, [req.usuario.id]),
    detallePedidos(`pe.repartidor_id = $1 AND pe.estado IN ('aceptado','listo','en_camino') AND (pe.grupo_id IS NULL OR pe.grupo_id = pe.id)`, [req.usuario.id]),
    query(`SELECT COALESCE(SUM(COALESCE(pago_repartidor, envio)),0) AS total, COUNT(*)::int AS viajes FROM pedidos
            WHERE repartidor_id = $1 AND estado = 'entregado' AND ${hoySQL('actualizado', 2)}`, [req.usuario.id, TZ]),
  ]);
  // El mandadito de un puesto no maneja saldo: la cuota la paga su puesto
  const yo = (await query(`SELECT u.puesto_id, u.foto_id, p.nombre AS puesto FROM usuarios u LEFT JOIN puestos p ON p.id = u.puesto_id WHERE u.id = $1`, [req.usuario.id])).rows[0];
  const saldo = yo?.puesto_id ? null : { ...(await saldoDe({ repartidor_id: req.usuario.id })), minimo: reglasSaldo().minimo, cuota: cuotaServicio(), piloto: await enBono({ repartidor_id: req.usuario.id }) };
  // El teléfono del cliente solo se ve mientras lleva el pedido (para llamarle al llegar)
  for (const p of disponibles) delete p.cliente_tel;
  disponibles.forEach(sumarGrupo);
  const activo = mios[0] ? sumarGrupo(mios[0]) : null;
  if (activo) delete activo.cliente_tel;   // sin teléfonos: se hablan por el chat del pedido
  const calif = (await query(
    `SELECT ROUND(AVG(estrellas_repartidor)::numeric, 1) AS promedio, COUNT(estrellas_repartidor)::int AS n FROM calificaciones WHERE repartidor_id = $1`,
    [req.usuario.id])).rows[0];
  res.json({ disponibles, activo, hoy: ganado.rows[0], saldo, puesto: yo?.puesto || null, foto_id: yo?.foto_id || null, calif });
}));

const ORDEN = ['aceptado', 'listo', 'en_camino'];
/**
 * Pedido de varios puestos: el repartidor ve un solo mandadito con lo que gana y cobra en total.
 * Su estado es el del puesto más atrasado (sale "en camino" cuando ya recogió en todos).
 */
function sumarGrupo(p) {
  if (!p.grupo?.length) return p;
  const todos = [p, ...p.grupo];
  p.estado_principal = p.estado;
  p.estado = ORDEN[Math.min(...todos.map((x) => Math.max(0, ORDEN.indexOf(x.estado))))];
  p.envio_total = todos.reduce((s, x) => s + Number(x.envio), 0);
  p.total_grupo = todos.reduce((s, x) => s + Number(x.total), 0);
  p.ganancia_grupo = todos.reduce((s, x) => s + Number(x.pago_repartidor ?? x.envio), 0);
  return p;
}

/** Saldo Mandi: movimientos y datos para recargar. */
r.get('/saldo', ah(async (req, res) => {
  res.json({ ...(await estadoDeCuenta({ repartidor_id: req.usuario.id })), cuota: cuotaServicio() });
}));

/** El repartidor avisa que ya transfirió para recargar. Queda pendiente hasta que el admin la confirme. */
r.post('/recargas', ah(async (req, res) => {
  const d = validar(z.object({
    monto: z.number().int().min(20, 'la recarga mínima es de $20').max(5000),
    referencia: z.string().trim().max(60).optional(),
    comprobante: z.string({ required_error: 'sube la foto de tu comprobante' }).min(100, 'sube la foto de tu comprobante').max(600000, 'la foto es muy pesada'),
  }), req.body);
  res.status(201).json({ recarga: await solicitarRecarga({ repartidor_id: req.usuario.id }, d.monto, d.referencia, d.comprobante) });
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
  const yo = (await query('SELECT foto_id, verificado_at FROM usuarios WHERE id = $1', [req.usuario.id])).rows[0];
  if (!yo?.foto_id) throw new HttpError(409, 'Sube tu foto para poder tomar mandaditos. El puesto la ve para saber que eres tú.');
  // La INE se pide al penúltimo viaje del bono: el viaje 10 ya requiere estar verificado
  if (!yo.verificado_at && (await entregasDe({ repartidor_id: req.usuario.id })) >= INE_BLOQUEO)
    throw new HttpError(409, 'Para tu viaje 10 y tu bono de $100, verifica tu cuenta con tu INE (arriba en tu panel).');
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

/* ---------- chat con el cliente (solo su pedido en curso) ---------- */
async function miPedido(req) {
  const p = (await query('SELECT id, token, estado, repartidor_id, grupo_id, puesto_id, entrega_puesto FROM pedidos WHERE id = $1 AND repartidor_id = $2',
    [Number(req.params.id), req.usuario.id])).rows[0];
  if (!p) throw new HttpError(404, 'Ese pedido no es tuyo');
  return p;
}
r.get('/:id/chat', ah(async (req, res) => {
  const p = await miPedido(req);
  res.json({ abierto: chatAbierto(p), mensajes: await mensajes(p.id, 'repartidor') });
}));
r.post('/:id/chat', ah(async (req, res) => {
  const p = await miPedido(req);
  res.status(201).json({ mensaje: await enviarMensaje(p, 'repartidor', req.body?.texto) });
}));

/** "Ya llegué al puesto": se le avisa al puesto (por si aún no lo marca listo). */
r.post('/:id/llegue', ah(async (req, res) => {
  const p = (await query(
    `SELECT pe.id, pe.puesto_id, pe.estado FROM pedidos pe WHERE pe.id = $1 AND pe.repartidor_id = $2 AND pe.estado IN ('aceptado','listo')`,
    [Number(req.params.id), req.usuario.id])).rows[0];
  if (!p) throw new HttpError(409, 'Ese pedido ya no está por recoger');
  // En un grupo, se avisa a todos los puestos del viaje
  const ids = (await query(`SELECT id, puesto_id FROM pedidos WHERE (id = $1 OR grupo_id = $1) AND estado IN ('aceptado','listo')`, [p.id])).rows;
  for (const x of ids) emitir(`puesto:${x.puesto_id}`, 'repartidor:llego', { id: x.id, nombre: req.usuario.nombre });
  res.json({ ok: true });
}));

r.post('/:id/:accion', ah(async (req, res) => {
  const accion = { recogido: 'recogido', entregado: 'entregar', 'no-esta': 'no_esta' }[req.params.accion];
  if (!accion) throw new HttpError(400, 'Acción no válida');
  const p = await cambiarEstado(Number(req.params.id), accion, req.usuario, { codigo: req.body?.codigo, gastado: req.body?.gastado });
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
