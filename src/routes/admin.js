import { CATEGORIAS } from '../categorias.js';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query, tx } from '../db.js';
import { ah, validar, HttpError, normalizarTelefono, slugify, dinero } from '../util.js';
import { requiere } from '../middleware/auth.js';
import { detallePedidos, hoySQL, TZ, entregarSinCodigo } from '../services/pedidos.js';
import { emitir } from '../sockets.js';
import { darBono, resolverRecarga, ajustarSaldo } from '../services/saldo.js';
import { SLUGS_RESERVADOS } from './auth.js';
import { borrarImagen } from '../services/imagenes.js';

const r = Router();
r.use(requiere('admin'));

/* ---------- usuarios ---------- */
/** Clientes pausados por no recibir un pedido. */
r.get('/clientes/bloqueados', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT id, nombre, telefono, bloqueado, bloqueo_motivo FROM clientes WHERE bloqueado IS NOT NULL ORDER BY bloqueado DESC LIMIT 200`);
  res.json({ clientes: rows });
}));

r.post('/clientes/:id/desbloquear', ah(async (req, res) => {
  const r2 = await query('UPDATE clientes SET bloqueado = NULL, bloqueo_motivo = NULL WHERE id = $1 RETURNING id', [Number(req.params.id)]);
  if (!r2.rowCount) throw new HttpError(404, 'Cliente no encontrado');
  res.json({ ok: true });
}));

/** Quitar la foto de un repartidor (no es él, se ve mal). Él sube otra desde su app. */
r.delete('/usuarios/:id/foto', ah(async (req, res) => {
  const u = (await query('SELECT foto_id FROM usuarios WHERE id = $1', [Number(req.params.id)])).rows[0];
  if (!u) throw new HttpError(404, 'Usuario no encontrado');
  await query('UPDATE usuarios SET foto_id = NULL WHERE id = $1', [Number(req.params.id)]);
  if (u.foto_id) await borrarImagen(u.foto_id);
  res.json({ ok: true });
}));

r.get('/usuarios', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT u.id, u.rol, u.nombre, u.telefono, u.activo, u.creado, u.puesto_id, p.nombre AS puesto_nombre,
            u.estado, u.vehiculo, u.registrado, u.foto_id, u.ine_foto_id, u.selfie_ine_id, ps.nombre AS puesto_solicitado_nombre,
            (SELECT json_build_object('promedio', ROUND(AVG(k.estrellas_repartidor)::numeric, 1), 'n', COUNT(k.estrellas_repartidor))
               FROM calificaciones k WHERE k.repartidor_id = u.id) AS calif,
            mp.nombre AS mi_puesto, mp.slug AS mi_puesto_slug, mp.categoria AS mi_puesto_categoria, mp.direccion AS mi_puesto_direccion, mp.horario AS mi_puesto_horario, mp.lat AS mi_puesto_lat, mp.lng AS mi_puesto_lng
       FROM usuarios u
       LEFT JOIN puestos p  ON p.id = u.puesto_id
       LEFT JOIN puestos ps ON ps.id = u.puesto_solicitado
       LEFT JOIN puestos mp ON mp.usuario_id = u.id
      ORDER BY (u.estado = 'pendiente') DESC, u.rol, u.nombre`);
  res.json({ usuarios: rows });
}));

r.post('/usuarios', ah(async (req, res) => {
  const d = validar(z.object({
    rol: z.enum(['admin', 'vendedor', 'repartidor']),
    nombre: z.string().trim().min(2).max(60),
    telefono: z.string().min(10),
    pin: z.string().regex(/^\d{4,6}$/, 'el PIN debe tener de 4 a 6 dígitos'),
    puesto_id: z.number().int().positive().nullable().optional(),   // repartidor que trabaja para un puesto
  }), req.body);
  if (d.puesto_id && d.rol !== 'repartidor') throw new HttpError(400, 'Solo un repartidor puede ser mandadito de un puesto');
  if (d.puesto_id && !(await query('SELECT 1 FROM puestos WHERE id = $1', [d.puesto_id])).rowCount) throw new HttpError(404, 'Ese puesto no existe');
  const tel = normalizarTelefono(d.telefono);
  const ya = await query('SELECT 1 FROM usuarios WHERE telefono = $1', [tel]);
  if (ya.rowCount) throw new HttpError(409, 'Ya existe un usuario con ese teléfono');
  const hash = await bcrypt.hash(d.pin, 10);
  const u = await tx(async (c) => {
    const x = (await c.query(
      'INSERT INTO usuarios (rol, nombre, telefono, pin_hash, puesto_id) VALUES ($1,$2,$3,$4,$5) RETURNING id, rol, nombre, telefono, activo, puesto_id',
      [d.rol, d.nombre, tel, hash, d.puesto_id ?? null])).rows[0];
    if (x.rol === 'repartidor' && !x.puesto_id) await darBono({ repartidor_id: x.id }, c);   // saldo de bienvenida (el mandadito de un puesto no lo necesita)
    return x;
  });
  res.status(201).json({ usuario: u });
}));

/** Validar a quien se registró solo. */
r.post('/usuarios/:id/:accion(aprobar|rechazar)', ah(async (req, res) => {
  const id = Number(req.params.id), aprobar = req.params.accion === 'aprobar';
  const u = await tx(async (c) => {
    const x = (await c.query(
      `UPDATE usuarios SET estado = $2 WHERE id = $1 AND estado = 'pendiente' RETURNING *`, [id, aprobar ? 'aprobado' : 'rechazado'])).rows[0];
    if (!x) throw new HttpError(409, 'Ese registro ya fue revisado');
    // La INE y la selfie con INE ya cumplieron: se borran (aprobado o rechazado). Solo queda la foto de perfil.
    await c.query('UPDATE usuarios SET ine_foto_id = NULL, selfie_ine_id = NULL WHERE id = $1', [x.id]);
    await c.query('DELETE FROM imagenes WHERE id = ANY($1::int[])', [[x.ine_foto_id, x.selfie_ine_id].filter(Boolean)]);
    if (!aprobar) return x;
    if (x.rol === 'vendedor') {
      const pu = (await c.query('UPDATE puestos SET activo = true WHERE usuario_id = $1 RETURNING id', [x.id])).rows;
      for (const p of pu) await darBono({ puesto_id: p.id }, c);
    } else if (x.rol === 'repartidor') {
      if (x.puesto_solicitado) await c.query('UPDATE usuarios SET puesto_id = puesto_solicitado WHERE id = $1', [x.id]);
      else await darBono({ repartidor_id: x.id }, c);
    }
    return x;
  });
  emitir('hoy', 'puesto:cambio', {});
  res.json({ usuario: { id: u.id, estado: aprobar ? 'aprobado' : 'rechazado' } });
}));

r.patch('/usuarios/:id', ah(async (req, res) => {
  const d = validar(z.object({
    activo: z.boolean().optional(),
    pin: z.string().regex(/^\d{4,6}$/).optional(),
    nombre: z.string().trim().min(2).max(60).optional(),
    puesto_id: z.number().int().positive().nullable().optional(),
  }), req.body);
  const hash = d.pin ? await bcrypt.hash(d.pin, 10) : null;
  if (d.puesto_id && !(await query('SELECT 1 FROM puestos WHERE id = $1', [d.puesto_id])).rowCount) throw new HttpError(404, 'Ese puesto no existe');
  const u = (await query(
    `UPDATE usuarios SET activo = COALESCE($2, activo), pin_hash = COALESCE($3, pin_hash), nombre = COALESCE($4, nombre),
            puesto_id = CASE WHEN $5 AND rol = 'repartidor' THEN $6::int ELSE puesto_id END
      WHERE id = $1 RETURNING id, rol, nombre, telefono, activo, puesto_id`,
    [Number(req.params.id), d.activo ?? null, hash, d.nombre ?? null, d.puesto_id !== undefined, d.puesto_id ?? null])).rows[0];
  if (!u) throw new HttpError(404, 'Usuario no encontrado');
  res.json({ usuario: u });
}));

/* ---------- puestos y productos ---------- */
r.get('/puestos', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT p.*, u.nombre AS vendedor_nombre, u.telefono AS vendedor_tel,
            COALESCE((SELECT json_agg(x ORDER BY x.orden, x.id) FROM productos x WHERE x.puesto_id = p.id AND x.activo), '[]') AS productos,
            (SELECT json_build_object('promedio', ROUND(AVG(k.estrellas_puesto)::numeric, 1), 'n', COUNT(k.estrellas_puesto))
               FROM calificaciones k WHERE k.puesto_id = p.id) AS calif
       FROM puestos p JOIN usuarios u ON u.id = p.usuario_id WHERE NOT p.es_libre ORDER BY p.nombre`);
  res.json({ puestos: rows });
}));

const esquemaPuesto = z.object({
  usuario_id: z.number().int().positive(),
  nombre: z.string().trim().min(2).max(80),
  slug: z.string().trim().max(60).optional(),
  categoria: z.enum(CATEGORIAS, { errorMap: () => ({ message: 'elige qué vendes' }) }),
  horario: z.string().max(60).optional(),
  lleva_domicilio: z.boolean().default(true),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#b5135f'),
  direccion: z.string().max(160).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
});

r.post('/puestos', ah(async (req, res) => {
  const d = validar(esquemaPuesto, req.body);
  const v = await query(`SELECT 1 FROM usuarios WHERE id = $1 AND rol = 'vendedor'`, [d.usuario_id]);
  if (!v.rowCount) throw new HttpError(400, 'El usuario elegido no es vendedor');
  const slug = slugify(d.slug || d.nombre);
  if (!slug) throw new HttpError(400, 'El nombre necesita letras o números');
  if (SLUGS_RESERVADOS.includes(slug)) {
    throw new HttpError(400, 'Ese link está reservado, elige otro');
  }
  const ya = await query('SELECT 1 FROM puestos WHERE slug = $1', [slug]);
  if (ya.rowCount) throw new HttpError(409, `El link /${slug} ya está en uso`);
  const p = (await query(
    `INSERT INTO puestos (usuario_id, nombre, slug, categoria, horario, lleva_domicilio, color, direccion, lat, lng)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [d.usuario_id, d.nombre, slug, d.categoria, d.horario || null, d.lleva_domicilio, d.color, d.direccion || null, d.lat ?? null, d.lng ?? null])).rows[0];
  await darBono({ puesto_id: p.id });
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.status(201).json({ puesto: p });
}));

r.patch('/puestos/:id', ah(async (req, res) => {
  const d = validar(esquemaPuesto.omit({ usuario_id: true, slug: true }).partial().extend({
    activo: z.boolean().optional(), abierto_hoy: z.boolean().optional(),
  }), req.body);
  const campos = Object.entries(d);
  if (!campos.length) throw new HttpError(400, 'Nada que cambiar');
  const sets = campos.map(([k], i) => `${k} = $${i + 2}`).join(', ');
  const p = (await query(`UPDATE puestos SET ${sets} WHERE id = $1 RETURNING *`,
    [Number(req.params.id), ...campos.map(([, v]) => v)])).rows[0];
  if (!p) throw new HttpError(404, 'Puesto no encontrado');
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.json({ puesto: p });
}));

r.post('/puestos/:id/productos', ah(async (req, res) => {
  const d = validar(z.object({
    nombre: z.string().trim().min(2).max(80),
    precio: z.number().min(0).max(100000),
    unidad: z.string().max(20).default('pieza'),
  }), req.body);
  const x = (await query(
    `INSERT INTO productos (puesto_id, nombre, precio, unidad, orden)
     VALUES ($1,$2,$3,$4,(SELECT COALESCE(MAX(orden),0)+1 FROM productos WHERE puesto_id = $1)) RETURNING *`,
    [Number(req.params.id), d.nombre, d.precio, d.unidad])).rows[0];
  emitir('hoy', 'puesto:cambio', { id: x.puesto_id });
  res.status(201).json({ producto: x });
}));

/* ---------- saldos de repartidores ---------- */
r.get('/saldos', ah(async (req, res) => {
  const [reps, pendientes] = await Promise.all([
    query(`SELECT u.id, u.nombre, u.telefono, u.activo,
                  COALESCE(SUM(m.monto) FILTER (WHERE m.estado = 'aplicado'), 0) AS saldo,
                  COALESCE(SUM(-m.monto) FILTER (WHERE m.estado = 'aplicado' AND m.tipo = 'cuota'), 0) AS cuotas
             FROM usuarios u LEFT JOIN movimientos_saldo m ON m.repartidor_id = u.id
            WHERE u.rol = 'repartidor' AND u.puesto_id IS NULL AND u.estado = 'aprobado' GROUP BY u.id ORDER BY u.nombre`),
    query(`SELECT m.id, m.monto, m.referencia, m.creado, m.repartidor_id, m.puesto_id, m.comprobante_id,
                  COALESCE(u.nombre, pu.nombre) AS nombre, COALESCE(u.telefono, v.telefono) AS telefono
             FROM movimientos_saldo m
             LEFT JOIN usuarios u ON u.id = m.repartidor_id
             LEFT JOIN puestos pu ON pu.id = m.puesto_id LEFT JOIN usuarios v ON v.id = pu.usuario_id
            WHERE m.tipo = 'recarga' AND m.estado = 'pendiente' ORDER BY m.id`),
  ]);
  const puestosSaldo = await query(
    `SELECT p.id, p.nombre, p.activo,
            COALESCE(SUM(m.monto) FILTER (WHERE m.estado = 'aplicado'), 0) AS saldo,
            COALESCE(SUM(-m.monto) FILTER (WHERE m.estado = 'aplicado' AND m.tipo = 'cuota'), 0) AS cuotas,
            (SELECT COUNT(*)::int FROM usuarios r WHERE r.puesto_id = p.id AND r.rol = 'repartidor' AND r.activo) AS mandaditos
       FROM puestos p LEFT JOIN movimientos_saldo m ON m.puesto_id = p.id
      GROUP BY p.id ORDER BY p.nombre`);
  res.json({ repartidores: reps.rows, puestos: puestosSaldo.rows, pendientes: pendientes.rows });
}));

r.post('/recargas/:id/:accion', ah(async (req, res) => {
  const acc = req.params.accion;
  if (!['confirmar', 'rechazar'].includes(acc)) throw new HttpError(400, 'Acción no válida');
  res.json({ recarga: await resolverRecarga(Number(req.params.id), acc === 'confirmar', req.usuario.id) });
}));

r.post('/saldos/:tipo(repartidor|puesto)/:id/ajuste', ah(async (req, res) => {
  const d = validar(z.object({
    monto: z.number().min(-5000).max(5000).refine((n) => n !== 0, 'el monto no puede ser 0'),
    nota: z.string().trim().min(3, 'escribe el motivo').max(120),
  }), req.body);
  const id = Number(req.params.id), esPuesto = req.params.tipo === 'puesto';
  const existe = await query(esPuesto ? 'SELECT 1 FROM puestos WHERE id = $1' : `SELECT 1 FROM usuarios WHERE id = $1 AND rol = 'repartidor'`, [id]);
  if (!existe.rowCount) throw new HttpError(404, esPuesto ? 'Puesto no encontrado' : 'Repartidor no encontrado');
  res.status(201).json({ movimiento: await ajustarSaldo(esPuesto ? { puesto_id: id } : { repartidor_id: id }, d.monto, d.nota, req.usuario.id) });
}));

/* ---------- pedidos y resumen ---------- */
r.get('/pedidos', ah(async (req, res) => {
  res.json({ pedidos: await detallePedidos(hoySQL('pe.creado', 1), [TZ]) });
}));

/** Cerrar un mandadito sin código: cuando el cliente no lo tiene a la mano o el repartidor se bloqueó. */
r.post('/pedidos/:id/entregar', ah(async (req, res) => {
  const p = await entregarSinCodigo(Number(req.params.id), req.usuario);
  res.json({ pedido: { id: p.id, estado: p.estado } });
}));

/** Calificaciones de 3 estrellas o menos (las que hay que atender), las más recientes primero. */
r.get('/calificaciones/bajas', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT k.pedido_id, k.estrellas_puesto, k.estrellas_repartidor, k.comentario, k.creado,
            pu.nombre AS puesto, r.nombre AS repartidor, c.nombre AS cliente, c.telefono AS cliente_tel, pe.token
       FROM calificaciones k JOIN pedidos pe ON pe.id = k.pedido_id JOIN clientes c ON c.id = pe.cliente_id
       LEFT JOIN puestos pu ON pu.id = k.puesto_id LEFT JOIN usuarios r ON r.id = k.repartidor_id
      WHERE LEAST(COALESCE(k.estrellas_puesto, 5), COALESCE(k.estrellas_repartidor, 5)) <= 3
      ORDER BY k.creado DESC LIMIT 30`);
  res.json({ calificaciones: rows });
}));

r.get('/resumen', ah(async (req, res) => {
  const base = (process.env.BASE_URL || '').replace(/\/$/, '');
  const { rows } = await query(
    `SELECT p.nombre, p.slug, p.horario, p.lleva_domicilio,
            ARRAY(SELECT x.nombre FROM productos x WHERE x.puesto_id = p.id AND x.activo AND x.disponible ORDER BY x.orden, x.id LIMIT 3) AS top,
            (SELECT MIN(x.precio) FROM productos x WHERE x.puesto_id = p.id AND x.activo AND x.disponible) AS desde
       FROM puestos p WHERE p.activo AND p.abierto_hoy ORDER BY p.categoria, p.nombre`);
  const fecha = new Intl.DateTimeFormat('es-MX', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const texto = rows.length
    ? [`*¿Qué hay hoy en Mandi Express?* (${fecha})`, '',
       ...rows.map((p) => [
         `*${p.nombre}*${p.horario ? ` · ${p.horario}` : ''}`,
         `${p.top.join(', ')}${p.desde != null ? ` · desde ${dinero(p.desde)}` : ''}${p.lleva_domicilio ? ' · lleva a domicilio' : ''}`,
         `${base}/${p.slug}`, '',
       ].join('\n')),
       `Todo lo de hoy: ${base}/`].join('\n')
    : 'Hoy todavía no hay puestos abiertos.';
  res.json({ texto, puestos: rows.length });
}));

export default r;
