/* Avisos del admin a negocios y repartidores.
   Llegan como notificación (a quien activó los avisos) y como ventana dentro de la app (a todos).
   El admin ve quién lo recibió, quién lo abrió y quién tocó "Enterado". */
import { Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, validar, HttpError } from '../util.js';
import { requiere } from '../middleware/auth.js';
import { aUsuarioContando } from '../services/push.js';

const r = Router();

const ES_NEGOCIO = `u.rol = 'vendedor' AND u.activo AND u.estado = 'aprobado' AND EXISTS (SELECT 1 FROM puestos p WHERE p.usuario_id = u.id)`;
const ES_REPARTIDOR = `u.rol = 'repartidor' AND u.activo AND u.estado = 'aprobado' AND u.puesto_id IS NULL`;
const PARA = { negocios: ES_NEGOCIO, repartidores: ES_REPARTIDOR, todos: `((${ES_NEGOCIO}) OR (${ES_REPARTIDOR}))` };
const PAGINA = { vendedor: '/vendedor', repartidor: '/repartidor' };
const corto = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

/* ---------- admin ---------- */
const admin = requiere('admin');

/** A quién se le puede mandar (con nombre de su negocio y si tiene la notificación activada). */
r.get('/admin/destinatarios', admin, ah(async (req, res) => {
  const { rows } = await query(
    `SELECT u.id, u.rol, u.nombre, u.telefono,
            (SELECT p.nombre FROM puestos p WHERE p.usuario_id = u.id ORDER BY p.id LIMIT 1) AS puesto,
            EXISTS (SELECT 1 FROM push_subs s WHERE s.usuario_id = u.id) AS con_avisos
       FROM usuarios u WHERE ${PARA.todos} ORDER BY u.rol DESC, u.nombre`);
  res.json({ usuarios: rows });
}));

r.post('/admin', admin, ah(async (req, res) => {
  const d = validar(z.object({
    titulo: z.string().trim().min(2, 'Escribe un título').max(60),
    mensaje: z.string().trim().min(2, 'Escribe el mensaje').max(600),
    destino: z.enum(['negocios', 'repartidores', 'todos', 'uno']),
    usuario_id: z.coerce.number().int().positive().optional(),
  }), req.body);
  if (d.destino === 'uno' && !d.usuario_id) throw new HttpError(400, 'Elige a quién mandárselo');
  const dest = d.destino === 'uno'
    ? await query(`SELECT u.id, u.rol FROM usuarios u WHERE u.id = $1 AND ${PARA.todos}`, [d.usuario_id])
    : await query(`SELECT u.id, u.rol FROM usuarios u WHERE ${PARA[d.destino]}`);
  if (!dest.rows.length) throw new HttpError(400, 'No hay a quién mandárselo');

  const a = (await query('INSERT INTO anuncios (titulo, mensaje, destino) VALUES ($1, $2, $3) RETURNING id',
    [d.titulo, d.mensaje, d.destino])).rows[0];
  const envios = dest.rows.map((u) => ({ ...u, token: crypto.randomBytes(12).toString('base64url') }));
  await query(
    `INSERT INTO anuncio_envios (anuncio_id, usuario_id, token)
     SELECT $1, x.u, x.t FROM unnest($2::int[], $3::text[]) AS x(u, t)`,
    [a.id, envios.map((e) => e.id), envios.map((e) => e.token)]);

  // Notificación a cada uno; se guarda si se pudo mandar (la confirmación de "recibido" la manda su celular).
  let conAvisos = 0;
  await Promise.all(envios.map(async (e) => {
    const r2 = await aUsuarioContando(e.id, {
      title: `📢 ${d.titulo}`, body: corto(d.mensaje, 180), url: PAGINA[e.rol] || '/',
      tag: `anuncio-${a.id}`, anuncio: e.token,
    }).catch(() => ({ subs: 0, ok: 0 }));
    if (r2.ok) conAvisos++;
    const estado = r2.ok ? 'enviado' : r2.subs ? 'fallo' : 'sin_avisos';
    await query(`UPDATE anuncio_envios SET push = $1 WHERE anuncio_id = $2 AND usuario_id = $3 AND push = 'sin_avisos'`, [estado, a.id, e.id]);
  }));
  res.json({ id: a.id, total: envios.length, con_avisos: conAvisos });
}));

r.get('/admin', admin, ah(async (req, res) => {
  const { rows } = await query(
    `SELECT a.id, a.titulo, a.mensaje, a.destino, a.creado,
            count(*)::int AS total,
            count(*) FILTER (WHERE e.push IN ('enviado', 'recibido'))::int AS enviados,
            count(*) FILTER (WHERE e.recibido IS NOT NULL)::int AS recibidos,
            count(*) FILTER (WHERE e.visto IS NOT NULL OR e.abierto IS NOT NULL)::int AS vistos,
            count(*) FILTER (WHERE e.enterado IS NOT NULL)::int AS enterados
       FROM anuncios a JOIN anuncio_envios e ON e.anuncio_id = a.id
      GROUP BY a.id ORDER BY a.id DESC LIMIT 20`);
  res.json({ anuncios: rows });
}));

r.get('/admin/:id', admin, ah(async (req, res) => {
  const a = (await query('SELECT * FROM anuncios WHERE id = $1', [Number(req.params.id) || 0])).rows[0];
  if (!a) throw new HttpError(404, 'No existe ese aviso');
  const { rows } = await query(
    `SELECT u.id, u.rol, u.nombre, u.telefono,
            (SELECT p.nombre FROM puestos p WHERE p.usuario_id = u.id ORDER BY p.id LIMIT 1) AS puesto,
            e.push, e.recibido, e.abierto, e.visto, e.enterado
       FROM anuncio_envios e JOIN usuarios u ON u.id = e.usuario_id
      WHERE e.anuncio_id = $1
      ORDER BY (e.enterado IS NOT NULL), (e.visto IS NOT NULL OR e.abierto IS NOT NULL), u.nombre`, [a.id]);
  res.json({ anuncio: a, envios: rows });
}));

/* ---------- el celular confirma (sin sesión: lo hace la notificación con su token) ---------- */
r.post('/recibido', ah(async (req, res) => {
  const t = typeof req.body?.t === 'string' ? req.body.t.slice(0, 40) : '';
  if (t) {
    await query(
      `UPDATE anuncio_envios SET push = 'recibido', recibido = COALESCE(recibido, now()),
              abierto = CASE WHEN $2 THEN COALESCE(abierto, now()) ELSE abierto END
        WHERE token = $1`, [t, req.body?.abierto === true]);
  }
  res.json({ ok: true });
}));

/* ---------- negocio / repartidor ---------- */
const suyo = requiere('vendedor', 'repartidor');

/** Avisos que todavía no marca como "Enterado". Al pedirlos quedan como vistos (salvo si el admin entra como él). */
r.get('/pendientes', suyo, ah(async (req, res) => {
  const { rows } = await query(
    `SELECT a.id, a.titulo, a.mensaje, a.creado FROM anuncio_envios e JOIN anuncios a ON a.id = e.anuncio_id
      WHERE e.usuario_id = $1 AND e.enterado IS NULL AND a.creado > now() - interval '30 days'
      ORDER BY a.id LIMIT 5`, [req.usuario.id]);
  if (rows.length && !req.session.admin) {
    await query(`UPDATE anuncio_envios SET visto = COALESCE(visto, now()) WHERE usuario_id = $1 AND anuncio_id = ANY($2::int[])`,
      [req.usuario.id, rows.map((x) => x.id)]);
  }
  res.json({ anuncios: rows });
}));

r.post('/:id/enterado', suyo, ah(async (req, res) => {
  if (!req.session.admin) {
    await query(`UPDATE anuncio_envios SET enterado = COALESCE(enterado, now()), visto = COALESCE(visto, now())
                  WHERE anuncio_id = $1 AND usuario_id = $2`, [Number(req.params.id) || 0, req.usuario.id]);
  }
  res.json({ ok: true });
}));

export default r;
