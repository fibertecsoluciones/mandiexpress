import { CATEGORIAS } from '../categorias.js';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query, tx } from '../db.js';
import { ah, validar, HttpError, normalizarTelefono, slugify, dinero } from '../util.js';
import { requiere } from '../middleware/auth.js';
import { detallePedidos, hoySQL, TZ, entregarSinCodigo, cancelarAdmin } from '../services/pedidos.js';
import { emitir } from '../sockets.js';
import { limpiarGrupos } from '../services/opciones.js';
import { darBono, resolverRecarga, ajustarSaldo, saldoDe, movimientos } from '../services/saldo.js';
import { SLUGS_RESERVADOS } from './auth.js';
import { borrarImagen, ponerImagenPuesto } from '../services/imagenes.js';
import express from 'express';
import { guardarVisitas, visitantesRecientes } from '../services/visitas.js';
import { repartidoresEnLinea, enLinea } from '../sockets.js';
import { revisarZona } from '../localidades.js';

const r = Router();
r.use(requiere('admin'));

/* ---------- estadísticas ---------- */
const fechaISO = (d) => d.toISOString().slice(0, 10);
const masDias = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return fechaISO(d); };
const EN = `(creado AT TIME ZONE $3)::date BETWEEN $1 AND $2`;

/** Los números del periodo (se usa dos veces: el periodo pedido y el anterior, para comparar). */
async function numeros(desde, hasta) {
  const a = [desde, hasta, TZ];
  const [ped, nuevos, volvieron, mov, vis, reg] = await Promise.all([
    query(`SELECT COUNT(*)::int AS pedidos,
              COUNT(*) FILTER (WHERE estado = 'entregado')::int AS entregados,
              COUNT(*) FILTER (WHERE estado = 'cancelado')::int AS cancelados,
              COALESCE(SUM(subtotal) FILTER (WHERE estado = 'entregado'), 0)::float AS ventas,
              COALESCE(SUM(envio) FILTER (WHERE estado = 'entregado'), 0)::float AS envios,
              COALESCE(AVG(total) FILTER (WHERE estado = 'entregado'), 0)::float AS ticket,
              COUNT(DISTINCT cliente_id)::int AS clientes
         FROM pedidos WHERE ${EN}`, a),
    query(`SELECT COUNT(*)::int AS n FROM (SELECT MIN(creado) AS creado FROM pedidos GROUP BY cliente_id) x WHERE ${EN}`, a),
    query(`SELECT COUNT(DISTINCT p.cliente_id)::int AS n FROM pedidos p WHERE (p.creado AT TIME ZONE $3)::date BETWEEN $1 AND $2
              AND EXISTS (SELECT 1 FROM pedidos q WHERE q.cliente_id = p.cliente_id AND q.estado = 'entregado' AND q.creado < p.creado)`, a),
    query(`SELECT COALESCE(-SUM(monto) FILTER (WHERE tipo = 'cuota'), 0)::float AS cuotas,
              COALESCE(SUM(monto) FILTER (WHERE tipo = 'recarga'), 0)::float AS recargas,
              COALESCE(SUM(monto) FILTER (WHERE tipo IN ('bono', 'meta')), 0)::float AS bonos
         FROM movimientos_saldo WHERE estado = 'aplicado' AND (COALESCE(resuelto, creado) AT TIME ZONE $3)::date BETWEEN $1 AND $2`, a),
    query(`SELECT COALESCE(SUM(vistas), 0)::int AS vistas, COALESCE(SUM(unicos), 0)::int AS visitantes FROM visitas WHERE pagina = '_total' AND dia BETWEEN $1 AND $2`, [desde, hasta]),
    query(`SELECT COUNT(*) FILTER (WHERE rol = 'vendedor')::int AS puestos, COUNT(*) FILTER (WHERE rol = 'repartidor')::int AS repartidores
         FROM usuarios WHERE ${EN}`, a),
  ]);
  return { ...ped.rows[0], clientes_nuevos: nuevos.rows[0].n, clientes_volvieron: volvieron.rows[0].n, ...mov.rows[0], ...vis.rows[0],
    registros_puestos: reg.rows[0].puestos, registros_repartidores: reg.rows[0].repartidores };
}

r.get('/stats', ah(async (req, res) => {
  const d = validar(z.object({ desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }), req.query);
  if (d.desde > d.hasta) throw new HttpError(400, 'La fecha inicial va antes que la final');
  const dias = Math.round((Date.parse(d.hasta) - Date.parse(d.desde)) / 864e5) + 1;
  if (dias > 366) throw new HttpError(400, 'Elige un rango de máximo un año');
  await guardarVisitas();                                          // que cuenten las visitas del último minuto
  const a = [d.desde, d.hasta, TZ];
  const [ahora, antes, serie, horas, puestos, repartidores, cancel, cats, paginas] = await Promise.all([
    numeros(d.desde, d.hasta),
    numeros(masDias(d.desde, -dias), masDias(d.desde, -1)),
    query(`WITH dias AS (SELECT g::date AS dia FROM generate_series($1::date, $2::date, interval '1 day') g),
                pe AS (SELECT (creado AT TIME ZONE $3)::date AS dia, COUNT(*) AS n, COUNT(*) FILTER (WHERE estado = 'entregado') AS e,
                              SUM(subtotal) FILTER (WHERE estado = 'entregado') AS v FROM pedidos WHERE ${EN} GROUP BY 1),
                vi AS (SELECT dia, unicos FROM visitas WHERE pagina = '_total' AND dia BETWEEN $1 AND $2)
           SELECT to_char(dias.dia, 'YYYY-MM-DD') AS dia, COALESCE(pe.n, 0)::int AS pedidos, COALESCE(pe.e, 0)::int AS entregados,
                  COALESCE(pe.v, 0)::float AS ventas, COALESCE(vi.unicos, 0)::int AS visitantes
             FROM dias LEFT JOIN pe USING (dia) LEFT JOIN vi USING (dia) ORDER BY 1`, a),
    query(`SELECT EXTRACT(hour FROM creado AT TIME ZONE $3)::int AS hora, COUNT(*)::int AS n FROM pedidos WHERE ${EN} GROUP BY 1`, a),
    query(`SELECT pu.id, pu.usuario_id, pu.nombre, pu.slug, pu.categoria, pu.activo,
                  COUNT(p.id)::int AS pedidos, COUNT(p.id) FILTER (WHERE p.estado = 'entregado')::int AS entregados,
                  COALESCE(SUM(p.subtotal) FILTER (WHERE p.estado = 'entregado'), 0)::float AS ventas,
                  (SELECT COALESCE(SUM(v.unicos), 0)::int FROM visitas v WHERE v.pagina = 'puesto' AND v.puesto_id = pu.id AND v.dia BETWEEN $1 AND $2) AS visitas,
                  (SELECT ROUND(AVG(k.estrellas_puesto)::numeric, 1)::float FROM calificaciones k WHERE k.puesto_id = pu.id AND (k.creado AT TIME ZONE $3)::date BETWEEN $1 AND $2) AS calif
             FROM puestos pu LEFT JOIN pedidos p ON p.puesto_id = pu.id AND (p.creado AT TIME ZONE $3)::date BETWEEN $1 AND $2
            GROUP BY pu.id ORDER BY ventas DESC, visitas DESC, pu.nombre`, a),
    query(`SELECT u.id, u.nombre, u.activo, u.puesto_id IS NOT NULL AS de_puesto,
                  COUNT(p.id) FILTER (WHERE p.estado = 'entregado')::int AS viajes,
                  COALESCE(SUM(COALESCE(p.pago_repartidor, p.envio)) FILTER (WHERE p.estado = 'entregado'), 0)::float AS ganado,
                  (SELECT ROUND(AVG(k.estrellas_repartidor)::numeric, 1)::float FROM calificaciones k WHERE k.repartidor_id = u.id AND (k.creado AT TIME ZONE $3)::date BETWEEN $1 AND $2) AS calif,
                  (SELECT actualizado FROM ubicaciones ub WHERE ub.repartidor_id = u.id) AS visto
             FROM usuarios u LEFT JOIN pedidos p ON p.repartidor_id = u.id AND (p.creado AT TIME ZONE $3)::date BETWEEN $1 AND $2
            WHERE u.rol = 'repartidor' AND u.estado = 'aprobado'
            GROUP BY u.id ORDER BY viajes DESC, ganado DESC, u.nombre`, a),
    query(`SELECT COALESCE(motivo_cancelacion, 'otro') AS motivo, COUNT(*)::int AS n FROM pedidos WHERE estado = 'cancelado' AND ${EN} GROUP BY 1 ORDER BY 2 DESC`, a),
    query(`SELECT pu.categoria, COUNT(*)::int AS pedidos, COALESCE(SUM(p.subtotal), 0)::float AS ventas
             FROM pedidos p JOIN puestos pu ON pu.id = p.puesto_id
            WHERE p.estado = 'entregado' AND (p.creado AT TIME ZONE $3)::date BETWEEN $1 AND $2 GROUP BY 1 ORDER BY ventas DESC`, a),
    query(`SELECT pagina, SUM(vistas)::int AS vistas, SUM(unicos)::int AS visitantes FROM visitas WHERE pagina <> '_total' AND dia BETWEEN $1 AND $2 GROUP BY 1 ORDER BY 3 DESC`, [d.desde, d.hasta]),
  ]);
  const porHora = Array.from({ length: 24 }, (_, h) => horas.rows.find((x) => x.hora === h)?.n || 0);
  res.json({ desde: d.desde, hasta: d.hasta, dias, ahora, antes, serie: serie.rows, porHora, puestos: puestos.rows,
    repartidores: repartidores.rows, cancelaciones: cancel.rows, categorias: cats.rows, paginas: paginas.rows });
}));

/** Lo que pasa en este momento (el panel lo pide cada 30 segundos). */
r.get('/en-vivo', ah(async (req, res) => {
  const [pu, ped, ub] = await Promise.all([
    query(`SELECT COUNT(*) FILTER (WHERE activo AND abierto_hoy AND (pausado_hasta IS NULL OR pausado_hasta <= now()))::int AS abiertos,
                  COUNT(*) FILTER (WHERE activo AND abierto_hoy AND pausado_hasta > now())::int AS pausados,
                  COUNT(*) FILTER (WHERE activo)::int AS total FROM puestos`),
    query(`SELECT estado, COUNT(*)::int AS n FROM pedidos WHERE estado IN ('enviado','aceptado','listo','en_camino') GROUP BY 1`),
    query(`SELECT COUNT(*)::int AS n FROM ubicaciones WHERE actualizado > now() - interval '10 minutes'`),
  ]);
  const curso = Object.fromEntries(ped.rows.map((x) => [x.estado, x.n]));
  const ids = enLinea().map((x) => x.id);
  const linea = ids.length ? (await query(`SELECT u.id, u.rol, u.nombre, (SELECT nombre FROM puestos WHERE usuario_id = u.id ORDER BY id LIMIT 1) AS puesto
                                              FROM usuarios u WHERE u.id = ANY($1::int[]) ORDER BY u.rol, u.nombre`, [ids])).rows : [];
  res.json({ puestos: pu.rows[0], repartidores_app: repartidoresEnLinea(), repartidores_ubicacion: ub.rows[0].n,
    pedidos: curso, en_curso: ped.rows.reduce((s, x) => s + x.n, 0), visitantes_30min: visitantesRecientes(), en_linea: linea });
}));

/* ---------- logo y portada de un puesto (el admin se los sube) ---------- */
r.put('/puestos/:id/imagen/:tipo(logo|portada)', express.raw({ type: ['image/jpeg', 'image/webp', 'image/png'], limit: '900kb' }), ah(async (req, res) => {
  const id = Number(req.params.id);
  if (!(await query('SELECT 1 FROM puestos WHERE id = $1', [id])).rowCount) throw new HttpError(404, 'Puesto no encontrado');
  const img = await ponerImagenPuesto(id, req.params.tipo, req.body, req.get('content-type'));
  emitir('hoy', 'puesto:cambio', { id });
  res.json({ [req.params.tipo + '_id']: img });
}));

/* ---------- el admin acomoda la ubicación de un puesto en el mapa ---------- */
r.put('/puestos/:id/ubicacion', ah(async (req, res) => {
  const d = validar(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }), req.body);
  revisarZona(d, 'El local');
  const x = (await query('UPDATE puestos SET lat = $2, lng = $3 WHERE id = $1 RETURNING id', [Number(req.params.id), d.lat, d.lng])).rows[0];
  if (!x) throw new HttpError(404, 'Puesto no encontrado');
  emitir('hoy', 'puesto:cambio', { id: x.id });
  res.json({ ok: true });
}));

/* ---------- ficha completa de un repartidor o puesto ---------- */
r.get('/usuarios/:id/ficha', ah(async (req, res) => {
  const id = Number(req.params.id);
  const u = (await query(`SELECT id, rol, nombre, telefono, activo, estado, vehiculo, localidad, registrado, foto_id, puesto_id,
                                 verificado_at, verificado_como, ine_foto_id IS NOT NULL AS ine_enviada
                            FROM usuarios WHERE id = $1 AND rol IN ('vendedor','repartidor')`, [id])).rows[0];
  if (!u) throw new HttpError(404, 'Usuario no encontrado');
  const esPuesto = u.rol === 'vendedor';
  const pu = esPuesto ? (await query(`SELECT id, logo_id, portada_id, nombre, slug, categoria, direccion, horario, lat, lng, activo, abierto_hoy, entrega_propia, envio_propio
                                         FROM puestos WHERE usuario_id = $1 ORDER BY id LIMIT 1`, [id])).rows[0] : null;
  const cuenta = esPuesto ? (pu ? { puesto_id: pu.id } : null) : { repartidor_id: id };
  const donde = esPuesto ? 'p.puesto_id = $1' : 'p.repartidor_id = $1';
  const ref = esPuesto ? pu?.id ?? 0 : id;
  const [resumen, pedidos, calif, saldo, movs] = await Promise.all([
    query(`SELECT COUNT(*)::int AS pedidos, COUNT(*) FILTER (WHERE estado = 'entregado')::int AS entregados,
                  COUNT(*) FILTER (WHERE estado = 'cancelado')::int AS cancelados,
                  COALESCE(SUM(${esPuesto ? 'subtotal' : 'COALESCE(pago_repartidor, envio)'}) FILTER (WHERE estado = 'entregado'), 0)::float AS monto,
                  MIN(creado) AS primero, MAX(creado) AS ultimo
             FROM pedidos p WHERE ${donde}`, [ref]),
    query(`SELECT p.id, p.estado, p.total::float, p.creado, p.motivo_cancelacion, c.nombre AS cliente, pu.nombre AS puesto, u.nombre AS repartidor
             FROM pedidos p LEFT JOIN clientes c ON c.id = p.cliente_id LEFT JOIN puestos pu ON pu.id = p.puesto_id LEFT JOIN usuarios u ON u.id = p.repartidor_id
            WHERE ${donde} ORDER BY p.id DESC LIMIT 30`, [ref]),
    query(`SELECT ROUND(AVG(${esPuesto ? 'estrellas_puesto' : 'estrellas_repartidor'})::numeric, 1)::float AS promedio,
                  COUNT(${esPuesto ? 'estrellas_puesto' : 'estrellas_repartidor'})::int AS total,
                  COALESCE(json_agg(json_build_object('estrellas', ${esPuesto ? 'estrellas_puesto' : 'estrellas_repartidor'}, 'comentario', comentario, 'creado', creado) ORDER BY creado DESC)
                           FILTER (WHERE comentario IS NOT NULL AND comentario <> ''), '[]') AS comentarios
             FROM calificaciones WHERE ${esPuesto ? 'puesto_id' : 'repartidor_id'} = $1`, [ref]),
    cuenta ? saldoDe(cuenta) : null,
    cuenta ? movimientos(cuenta, 30) : [],
  ]);
  const c = calif.rows[0]; c.comentarios = c.comentarios.slice(0, 10);
  res.json({ usuario: u, puesto: pu, resumen: resumen.rows[0], pedidos: pedidos.rows, calificacion: c, saldo, movimientos: movs });
}));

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
            u.estado, u.vehiculo, u.localidad, u.registrado, u.foto_id, u.ine_foto_id, u.selfie_ine_id, u.verificado_at, u.verificado_como, u.ine_nota, ps.nombre AS puesto_solicitado_nombre,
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
      `INSERT INTO usuarios (rol, nombre, telefono, pin_hash, puesto_id, verificado_at, verificado_como) VALUES ($1,$2,$3,$4,$5, now(), 'persona')   -- lo diste de alta tú
       RETURNING id, rol, nombre, telefono, activo, puesto_id`,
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
    // Si mandó INE y selfie al registrarse (ahora es opcional), al aprobar queda verificado.
    // Las fotos ya cumplieron: se borran (aprobado o rechazado). Solo queda la foto de perfil.
    const conIne = aprobar && x.ine_foto_id && x.selfie_ine_id;
    await c.query(`UPDATE usuarios SET ine_foto_id = NULL, selfie_ine_id = NULL${conIne ? ", verificado_at = now(), verificado_como = 'ine'" : ''} WHERE id = $1`, [x.id]);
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

/** Verificación de identidad después del registro:
 *  verificar = las fotos coinciden · persona = lo viste en persona (con o sin fotos) · repetir = las fotos no sirven, que las tome otra vez.
 *  En los tres casos la INE y la selfie se borran. */
r.post('/usuarios/:id/verificacion/:acc(verificar|persona|repetir)', ah(async (req, res) => {
  const id = Number(req.params.id), acc = req.params.acc;
  const nota = acc === 'repetir'
    ? (validar(z.object({ nota: z.string().trim().max(160).optional() }), req.body).nota || 'No se veían bien. Tómalas otra vez con buena luz, que se lean tu nombre y tu cara.')
    : null;
  const x = (await query(`SELECT id, ine_foto_id, selfie_ine_id, verificado_at FROM usuarios WHERE id = $1 AND rol IN ('vendedor','repartidor')`, [id])).rows[0];
  if (!x) throw new HttpError(404, 'Usuario no encontrado');
  if (x.verificado_at) throw new HttpError(409, 'Ya estaba verificado');
  if (acc === 'verificar' && !(x.ine_foto_id && x.selfie_ine_id)) throw new HttpError(409, 'Aún no manda sus fotos');
  await query(`UPDATE usuarios SET ine_foto_id = NULL, selfie_ine_id = NULL, ine_nota = $2
                ${acc === 'repetir' ? '' : ", verificado_at = now(), verificado_como = $3"} WHERE id = $1`,
    acc === 'repetir' ? [id, nota] : [id, null, acc === 'persona' ? 'persona' : 'ine']);
  for (const img of [x.ine_foto_id, x.selfie_ine_id].filter(Boolean)) await borrarImagen(img);
  emitir(`usuario:${id}`, 'verificacion', { verificado: acc !== 'repetir' });
  res.json({ ok: true });
}));

/** Eliminar una cuenta SIN pedidos ni recargas (pruebas, duplicados, registros por error).
 *  Borra la cuenta, su puesto, su menú, su bono y sus fotos. Si ya tuvo pedidos o recargas, solo se puede bloquear. */
r.delete('/usuarios/:id', ah(async (req, res) => {
  const id = Number(req.params.id);
  const imgs = await tx(async (c) => {
    const u = (await c.query(`SELECT id, foto_id, ine_foto_id, selfie_ine_id FROM usuarios WHERE id = $1 AND rol IN ('vendedor','repartidor') FOR UPDATE`, [id])).rows[0];
    if (!u) throw new HttpError(404, 'Usuario no encontrado');
    const ps = (await c.query('SELECT id FROM puestos WHERE usuario_id = $1', [id])).rows.map((x) => x.id);
    const ped = await c.query('SELECT 1 FROM pedidos WHERE repartidor_id = $1 OR puesto_id = ANY($2::int[]) LIMIT 1', [id, ps]);
    if (ped.rowCount) throw new HttpError(409, 'Ya tiene pedidos, así que no se puede eliminar (se perdería el historial). Mejor bloquéalo.');
    const rec = await c.query(`SELECT 1 FROM movimientos_saldo WHERE (repartidor_id = $1 OR puesto_id = ANY($2::int[])) AND tipo = 'recarga' AND estado <> 'rechazado' LIMIT 1`, [id, ps]);
    if (rec.rowCount) throw new HttpError(409, 'Ya hizo recargas, así que no se puede eliminar. Mejor bloquéalo.');
    const fotos = [u.foto_id, u.ine_foto_id, u.selfie_ine_id,
      ...(await c.query('SELECT foto_id FROM productos WHERE puesto_id = ANY($1::int[]) AND foto_id IS NOT NULL', [ps])).rows.map((x) => x.foto_id),
      ...(await c.query('SELECT comprobante_id FROM movimientos_saldo WHERE (repartidor_id = $1 OR puesto_id = ANY($2::int[])) AND comprobante_id IS NOT NULL', [id, ps])).rows.map((x) => x.comprobante_id)];
    await c.query('DELETE FROM movimientos_saldo WHERE repartidor_id = $1 OR puesto_id = ANY($2::int[])', [id, ps]);
    await c.query('DELETE FROM ubicaciones WHERE repartidor_id = $1', [id]);
    await c.query('DELETE FROM puestos WHERE id = ANY($1::int[])', [ps]);           // borra también menú, calificaciones y ubicaciones del puesto
    await c.query('DELETE FROM usuarios WHERE id = $1', [id]);
    await c.query(`DELETE FROM session WHERE (sess::jsonb -> 'usuario' ->> 'id') = $1`, [String(id)]);  // cierra su sesión
    return fotos.filter(Boolean);
  });
  for (const img of imgs) await borrarImagen(img).catch(() => {});
  res.json({ ok: true });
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

/* ---------- "Entrar como": el admin ve el panel de un negocio o repartidor tal cual (para dar soporte) ---------- */
r.post('/entrar-como/:id', ah(async (req, res) => {
  const u = (await query(`SELECT id, rol, nombre FROM usuarios WHERE id = $1 AND rol IN ('vendedor', 'repartidor')`, [Number(req.params.id)])).rows[0];
  if (!u) throw new HttpError(404, 'Ese usuario no existe o no es negocio/repartidor');
  console.log(`[entrar-como] admin ${req.usuario.id} (${req.usuario.nombre}) entra como ${u.rol} ${u.id} (${u.nombre})`);
  req.session.admin = req.session.usuario;   // para volver
  req.session.usuario = { id: u.id, rol: u.rol, nombre: u.nombre };
  const pu = u.rol === 'vendedor' ? (await query('SELECT nombre FROM puestos WHERE usuario_id = $1 ORDER BY id LIMIT 1', [u.id])).rows[0] : null;
  req.session.viendo = pu ? `${pu.nombre} (${u.nombre})` : `${u.nombre} (repartidor)`;
  res.json({ ir: u.rol === 'vendedor' ? '/vendedor' : '/repartidor' });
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
    activo: z.boolean().optional(), abierto_hoy: z.boolean().optional(), entrega_propia: z.boolean().optional(),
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
    descripcion: z.string().trim().max(300).optional(),
    seccion: z.string().trim().max(40).optional(),
    opciones: z.array(z.any()).optional(),
  }), req.body);
  const grupos = limpiarGrupos(d.opciones ?? []);
  const x = (await query(
    `INSERT INTO productos (puesto_id, nombre, precio, unidad, descripcion, opciones, seccion, orden)
     VALUES ($1,$2,$3,$4,$5,$6,$7,(SELECT COALESCE(MAX(orden),0)+1 FROM productos WHERE puesto_id = $1)) RETURNING *`,
    [Number(req.params.id), d.nombre, d.precio, d.unidad, d.descripcion || null, JSON.stringify(grupos), d.seccion || null])).rows[0];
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

/* ---------- Seguimiento: pedidos por rango, conteo por estado y alertas de lo que se está atorando ---------- */
const RANGOS = {
  hoy: `pe.creado >= (date_trunc('day', now() AT TIME ZONE $1) AT TIME ZONE $1)`,
  ayer: `pe.creado >= (date_trunc('day', now() AT TIME ZONE $1) AT TIME ZONE $1) - interval '1 day' AND pe.creado < (date_trunc('day', now() AT TIME ZONE $1) AT TIME ZONE $1)`,
  semana: `pe.creado >= (date_trunc('day', now() AT TIME ZONE $1) AT TIME ZONE $1) - interval '6 days'`,
  todo: `$1::text IS NOT NULL`,
};
r.get('/seguimiento', ah(async (req, res) => {
  const rango = RANGOS[req.query.rango] ? req.query.rango : 'hoy';
  const { rows } = await query(
    `SELECT pe.id, pe.token, pe.tipo, pe.modo, pe.estado, pe.total, pe.creado, pe.entrega_puesto, pe.repartidor_id,
            EXTRACT(EPOCH FROM now() - pe.creado)::int / 60 AS minutos,
            pu.nombre AS puesto, c.nombre AS cliente, r.nombre AS repartidor, r.telefono AS repartidor_tel, v.telefono AS puesto_tel
       FROM pedidos pe JOIN puestos pu ON pu.id = pe.puesto_id JOIN clientes c ON c.id = pe.cliente_id
       LEFT JOIN usuarios r ON r.id = pe.repartidor_id LEFT JOIN usuarios v ON v.id = pu.usuario_id
      WHERE ${RANGOS[rango]} AND pe.estado <> 'cancelado'
      ORDER BY pe.id DESC LIMIT 300`, [TZ]);
  const cuenta = { nuevos: 0, preparando: 0, camino: 0, entregados: 0 };
  const alertas = [];
  const t = (m) => (m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : (Math.floor(m / 1440) === 1 ? "1 día" : `${Math.floor(m / 1440)} días`));
  for (const p of rows) {
    if (p.estado === 'enviado') cuenta.nuevos++;
    else if (['aceptado', 'listo'].includes(p.estado)) cuenta.preparando++;
    else if (p.estado === 'en_camino') cuenta.camino++;
    else if (p.estado === 'entregado') cuenta.entregados++;
    const llevar = p.modo === 'domicilio' && !p.entrega_puesto;
    if (p.estado === 'enviado' && p.minutos >= 5) alertas.push({ id: p.id, texto: `Pedido #${p.id} lleva ${t(p.minutos)} sin aceptar`, sub: `${p.puesto} no lo ha visto`, tel: p.puesto_tel });
    else if (llevar && !p.repartidor_id && ['aceptado', 'listo'].includes(p.estado) && p.minutos >= 10) alertas.push({ id: p.id, texto: `Pedido #${p.id}: nadie ha tomado el mandado`, sub: `Lleva ${t(p.minutos)} · ${p.puesto}`, tel: null });
    else if (p.estado === 'en_camino' && p.minutos >= 45) alertas.push({ id: p.id, texto: `Pedido #${p.id} lleva ${t(p.minutos)} y no se entrega`, sub: p.repartidor ? `Lo lleva ${p.repartidor}` : `Lo entrega ${p.puesto}`, tel: p.repartidor_tel || p.puesto_tel });
    delete p.repartidor_tel; delete p.puesto_tel;
  }
  res.json({ rango, cuenta, alertas, pedidos: rows });
}));

/* ---------- Nuevos registros: los más recientes primero, con lo que les falta para arrancar ---------- */
r.get('/nuevos', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT u.id, u.nombre, u.rol, u.telefono, u.creado, u.bienvenida_at, u.localidad, u.verificado_at,
            p.id AS puesto_id, p.nombre AS puesto, p.slug, p.logo_id, (p.lat IS NOT NULL) AS mapa,
            (SELECT COUNT(*)::int FROM productos x WHERE x.puesto_id = p.id AND x.activo) AS productos,
            (SELECT COUNT(*)::int FROM productos x WHERE x.puesto_id = p.id AND x.activo AND x.foto_id IS NOT NULL) AS fotos
       FROM usuarios u LEFT JOIN puestos p ON p.usuario_id = u.id
      WHERE u.rol IN ('vendedor', 'repartidor')
      ORDER BY u.creado DESC LIMIT 60`);
  res.json({ usuarios: rows });
}));
r.post('/usuarios/:id/bienvenida', ah(async (req, res) => {
  const { rows } = await query('UPDATE usuarios SET bienvenida_at = CASE WHEN bienvenida_at IS NULL THEN now() END WHERE id = $1 RETURNING bienvenida_at', [Number(req.params.id)]);
  if (!rows[0]) throw new HttpError(404, 'Usuario no encontrado');
  res.json(rows[0]);
}));

/** Cerrar un mandadito sin código: cuando el cliente no lo tiene a la mano o el repartidor se bloqueó. */
r.post('/pedidos/:id/entregar', ah(async (req, res) => {
  const p = await entregarSinCodigo(Number(req.params.id), req.usuario);
  res.json({ pedido: { id: p.id, estado: p.estado } });
}));

/** Cancelar un pedido atorado (listo sin repartidor, negocio que no contestó…). */
r.post('/pedidos/:id/cancelar', ah(async (req, res) => {
  const p = await cancelarAdmin(Number(req.params.id), req.usuario);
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
