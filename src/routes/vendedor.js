import express, { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, validar, HttpError } from '../util.js';
import { requiere } from '../middleware/auth.js';
import { cambiarEstado, detallePedidos, hoySQL, TZ, confirmarPago, soltarPedido, cuotaServicio } from '../services/pedidos.js';
import { estadoDeCuenta, solicitarRecarga } from '../services/saldo.js';
import { guardarImagen, borrarImagen } from '../services/imagenes.js';
import { emitir } from '../sockets.js';

const r = Router();
r.use(requiere('vendedor'));

async function miPuesto(req) {
  const p = (await query('SELECT * FROM puestos WHERE usuario_id = $1 AND activo ORDER BY id LIMIT 1', [req.usuario.id])).rows[0];
  if (!p) throw new HttpError(404, 'Aún no tienes un puesto. Pídele al administrador que lo dé de alta.');
  return p;
}

r.get('/', ah(async (req, res) => {
  const p = await miPuesto(req);
  const [productos, propios] = await Promise.all([
    query('SELECT * FROM productos WHERE puesto_id = $1 AND activo ORDER BY orden, id', [p.id]),
    query(`SELECT id, nombre, telefono, vehiculo FROM usuarios WHERE puesto_id = $1 AND rol = 'repartidor' AND activo AND estado = 'aprobado' ORDER BY nombre`, [p.id]),
  ]);
  res.json({ puesto: p, productos: productos.rows, propios: propios.rows });
}));

r.patch('/', ah(async (req, res) => {
  const p = await miPuesto(req);
  const d = validar(z.object({
    abierto_hoy: z.boolean().optional(),
    lleva_domicilio: z.boolean().optional(),
    horario: z.string().max(60).optional(),
    // Datos para recibir transferencias (vacío = no recibe transferencias)
    pago_banco: z.string().trim().max(40).optional(),
    pago_cuenta: z.string().trim().max(30).regex(/^[\d\s-]*$/, 'la cuenta solo lleva números').optional(),
    pago_titular: z.string().trim().max(80).optional(),
    // Mandadito propio: precio de su envío y minutos para soltar el pedido a todos (null = nunca solo)
    envio_propio: z.number().min(0).max(500).nullable().optional(),
    soltar_min: z.number().int().min(1).max(120).nullable().optional(),
    // Ubicación del puesto (dirección escrita + punto en el mapa)
    direccion: z.string().trim().min(5, 'escribe la dirección').max(160).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  }), req.body);
  if ((d.lat == null) !== (d.lng == null)) throw new HttpError(400, 'Falta la ubicación completa');
  const vacio = (v) => (v === undefined ? null : v.replace(/\s+/g, ' ').trim());
  const u = (await query(
    `UPDATE puestos SET abierto_hoy = COALESCE($2, abierto_hoy), lleva_domicilio = COALESCE($3, lleva_domicilio),
            horario = COALESCE($4, horario),
            pago_banco   = CASE WHEN $5::text IS NULL THEN pago_banco   ELSE NULLIF($5, '') END,
            pago_cuenta  = CASE WHEN $6::text IS NULL THEN pago_cuenta  ELSE NULLIF($6, '') END,
            pago_titular = CASE WHEN $7::text IS NULL THEN pago_titular ELSE NULLIF($7, '') END,
            envio_propio = CASE WHEN $8 THEN $9::numeric ELSE envio_propio END,
            soltar_min   = CASE WHEN $10 THEN $11::int ELSE soltar_min END,
            direccion = COALESCE($12, direccion), lat = COALESCE($13, lat), lng = COALESCE($14, lng)
      WHERE id = $1 RETURNING *`,
    [p.id, d.abierto_hoy ?? null, d.lleva_domicilio ?? null, d.horario ?? null, vacio(d.pago_banco), vacio(d.pago_cuenta), vacio(d.pago_titular),
      d.envio_propio !== undefined, d.envio_propio ?? null, d.soltar_min !== undefined, d.soltar_min ?? null,
      d.direccion ?? null, d.lat ?? null, d.lng ?? null])).rows[0];
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.json({ puesto: u });
}));

const esquemaProducto = z.object({
  nombre: z.string().trim().min(2).max(80),
  precio: z.number().min(0).max(100000),
  unidad: z.string().max(20).default('pieza'),
});

r.post('/productos', ah(async (req, res) => {
  const p = await miPuesto(req);
  const d = validar(esquemaProducto, req.body);
  const x = (await query(
    `INSERT INTO productos (puesto_id, nombre, precio, unidad, orden)
     VALUES ($1,$2,$3,$4,(SELECT COALESCE(MAX(orden),0)+1 FROM productos WHERE puesto_id = $1)) RETURNING *`,
    [p.id, d.nombre, d.precio, d.unidad])).rows[0];
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.status(201).json({ producto: x });
}));

r.patch('/productos/:id', ah(async (req, res) => {
  const p = await miPuesto(req);
  const d = validar(esquemaProducto.partial().extend({
    disponible: z.boolean().optional(),
    activo: z.boolean().optional(),
  }), req.body);
  const x = (await query(
    `UPDATE productos SET nombre = COALESCE($3, nombre), precio = COALESCE($4, precio), unidad = COALESCE($5, unidad),
            disponible = COALESCE($6, disponible), activo = COALESCE($7, activo)
      WHERE id = $1 AND puesto_id = $2 RETURNING *`,
    [Number(req.params.id), p.id, d.nombre ?? null, d.precio ?? null, d.unidad ?? null, d.disponible ?? null, d.activo ?? null])).rows[0];
  if (!x) throw new HttpError(404, 'Producto no encontrado');
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.json({ producto: x });
}));

/* ---------- fotos de productos ---------- */
// La foto llega ya reducida desde el celular (JPEG/WebP de ~100 KB)
r.put('/productos/:id/foto', express.raw({ type: ['image/jpeg', 'image/webp', 'image/png'], limit: '700kb' }), ah(async (req, res) => {
  const p = await miPuesto(req);
  const prod = (await query('SELECT id, foto_id FROM productos WHERE id = $1 AND puesto_id = $2', [Number(req.params.id), p.id])).rows[0];
  if (!prod) throw new HttpError(404, 'Producto no encontrado');
  const foto = await guardarImagen(req.body, req.get('content-type'));
  await query('UPDATE productos SET foto_id = $2 WHERE id = $1', [prod.id, foto]);
  if (prod.foto_id) await borrarImagen(prod.foto_id);
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.json({ producto: { id: prod.id, foto_id: foto } });
}));

r.delete('/productos/:id/foto', ah(async (req, res) => {
  const p = await miPuesto(req);
  const prod = (await query('SELECT id, foto_id FROM productos WHERE id = $1 AND puesto_id = $2', [Number(req.params.id), p.id])).rows[0];
  if (!prod) throw new HttpError(404, 'Producto no encontrado');
  await query('UPDATE productos SET foto_id = NULL WHERE id = $1', [prod.id]);
  if (prod.foto_id) await borrarImagen(prod.foto_id);
  res.json({ producto: { id: prod.id, foto_id: null } });
}));

/* ---------- saldo del puesto (paga la cuota de las entregas de su mandadito) ---------- */
r.get('/saldo', ah(async (req, res) => {
  const p = await miPuesto(req);
  res.json({ ...(await estadoDeCuenta({ puesto_id: p.id })), cuota: cuotaServicio() });
}));

r.post('/recargas', ah(async (req, res) => {
  const p = await miPuesto(req);
  const d = validar(z.object({
    monto: z.number().int().min(20, 'la recarga mínima es de $20').max(5000),
    referencia: z.string().trim().max(60).optional(),
  }), req.body);
  res.status(201).json({ recarga: await solicitarRecarga({ puesto_id: p.id }, d.monto, d.referencia) });
}));

/** Ya no trabaja para el puesto: deja de recibir sus pedidos. */
r.delete('/mandaditos/:id', ah(async (req, res) => {
  const p = await miPuesto(req);
  const u = await query(`UPDATE usuarios SET puesto_id = NULL, activo = false WHERE id = $1 AND puesto_id = $2 RETURNING id`, [Number(req.params.id), p.id]);
  if (!u.rowCount) throw new HttpError(404, 'Ese mandadito no es de tu puesto');
  res.json({ ok: true });
}));

/** Pedidos de hoy del puesto (y los de días anteriores que sigan abiertos). */
r.get('/pedidos', ah(async (req, res) => {
  const p = await miPuesto(req);
  const pedidos = await detallePedidos(
    `pe.puesto_id = $1 AND (${hoySQL('pe.creado', 2)} OR pe.estado IN ('enviado','aceptado','listo','en_camino'))`,
    [p.id, TZ]);
  res.json({ pedidos });
}));

/** Su mandadito no puede: el pedido pasa a todos los repartidores de Mandi. */
r.post('/pedidos/:id/soltar', ah(async (req, res) => {
  const p = await soltarPedido(Number(req.params.id), req.usuario);
  res.json({ pedido: { id: p.id } });
}));

/** Ya me llegó la transferencia del cliente. */
r.post('/pedidos/:id/pago', ah(async (req, res) => {
  const p = await confirmarPago(Number(req.params.id), req.usuario);
  res.json({ pedido: { id: p.id, pago_confirmado: p.pago_confirmado } });
}));

r.post('/pedidos/:id/:accion', ah(async (req, res) => {
  const accion = req.params.accion;
  if (!['aceptar', 'listo', 'entregado', 'cancelar', 'pagado', 'no_vino'].includes(accion)) throw new HttpError(400, 'Acción no válida');
  const p = await cambiarEstado(Number(req.params.id), accion, req.usuario);
  res.json({ pedido: { id: p.id, estado: p.estado } });
}));

export default r;
