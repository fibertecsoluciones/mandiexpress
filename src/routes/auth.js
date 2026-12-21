import { CATEGORIAS } from '../categorias.js';
import { LOCALIDADES } from '../localidades.js';
import { entregasDe, INE_AVISO, INE_BLOQUEO } from '../services/saldo.js';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, validar, normalizarTelefono, slugify, HttpError } from '../util.js';
import { tx } from '../db.js';
import { guardarDataUrl, borrarImagen } from '../services/imagenes.js';
import { emitir } from '../sockets.js';

const r = Router();

// Máximo 10 intentos de login por IP cada 15 minutos.
const limite = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera unos minutos.' } });

r.post('/login', limite, ah(async (req, res) => {
  const d = validar(z.object({ telefono: z.string().min(8), pin: z.string().min(4).max(8) }), req.body);
  const { rows } = await query('SELECT * FROM usuarios WHERE telefono = $1 AND activo', [normalizarTelefono(d.telefono)]);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(d.pin, u.pin_hash))) return res.status(401).json({ error: 'Teléfono o PIN incorrectos' });
  if (u.estado === 'pendiente') return res.status(403).json({ error: 'Tu registro está en revisión. Te avisamos cuando esté aprobado.' });
  if (u.estado === 'rechazado') return res.status(403).json({ error: 'Tu registro no fue aprobado. Escríbenos si crees que es un error.' });
  req.session.regenerate((err) => {
    if (err) return res.status(500).json({ error: 'No se pudo iniciar sesión' });
    req.session.usuario = { id: u.id, rol: u.rol, nombre: u.nombre };
    res.json({ usuario: req.session.usuario });
  });
}));

/* ---------- registro propio (el admin lo valida) ---------- */
const limiteRegistro = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Demasiados registros desde esta conexión. Intenta más tarde.' } });
export const SLUGS_RESERVADOS = ['api', 'p', 'a', 'login', 'registro', 'integracion', 'vendedor', 'repartidor', 'admin', 'pedidos', 'salud', 'css', 'js', 'img', 'socket.io', 'manifest', 'sw', 'mandadito', 'mandadito-libre', 'cerca', 'l'];

/** Busca un link libre para el puesto: tamales-lupe, tamales-lupe-2, … */
async function slugLibre(c, nombre) {
  const base = slugify(nombre) || 'puesto';
  for (let i = 1; i < 50; i++) {
    const s = i === 1 ? base : `${base}-${i}`;
    if (SLUGS_RESERVADOS.includes(s)) continue;
    if (!(await c.query('SELECT 1 FROM puestos WHERE slug = $1', [s])).rowCount) return s;
  }
  throw new HttpError(409, 'Elige otro nombre para tu puesto');
}

const COLORES = ['#e4126b', '#7c3aed', '#0e9f6e', '#d97706', '#2563eb', '#db2777', '#0891b2', '#65a30d'];

r.post('/registro', limiteRegistro, ah(async (req, res) => {
  const base = {
    nombre: z.string().trim().min(2, 'escribe tu nombre').max(60),
    telefono: z.string().min(10, 'el teléfono lleva 10 dígitos'),
    pin: z.string().regex(/^\d{4,6}$/, 'el PIN debe tener de 4 a 6 dígitos'),
    // Verificación (privada, solo la ve el admin y se borra al aprobar o rechazar)
    // La INE ya no es obligatoria al registrarse: se pide después desde el panel (POST /api/auth/verificacion)
    ine: z.string().min(100).max(600000, 'la foto es muy pesada').optional(),
    selfie_ine: z.string().min(100).max(600000, 'la foto es muy pesada').optional(),
  };
  const d = validar(z.discriminatedUnion('tipo', [
    z.object({
      tipo: z.literal('puesto'), ...base,
      puesto: z.object({
        nombre: z.string().trim().min(3, 'escribe el nombre de tu puesto').max(60),
        categoria: z.enum(CATEGORIAS, { errorMap: () => ({ message: 'elige qué vendes' }) }),
        direccion: z.string().trim().min(5, 'escribe dónde está tu puesto').max(160),
        horario: z.string().trim().max(60).optional(),
        lleva_domicilio: z.boolean().default(true),
        // ¿Cómo entregas a domicilio? propia = tengo quien entregue (gratis hasta 1 km), mandi, no = solo para recoger
        entrega: z.enum(['propia', 'mandi', 'no']).optional(),
        ambulante: z.boolean().default(false),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
      }),
    }),
    z.object({
      tipo: z.literal('repartidor'), ...base,
      vehiculo: z.enum(['moto', 'bici', 'pie', 'auto']),
      localidad: z.enum(LOCALIDADES, { errorMap: () => ({ message: 'elige dónde vives' }) }),
      foto: z.string({ required_error: 'falta tu foto' }).min(100, 'falta tu foto').max(400000, 'la foto es muy pesada'),
      codigo_puesto: z.string().trim().max(10).optional(),
    }),
  ]), req.body);
  const tel = normalizarTelefono(d.telefono);
  if (tel.length !== 10) throw new HttpError(400, 'El teléfono lleva 10 dígitos');
  if ((await query('SELECT 1 FROM usuarios WHERE telefono = $1', [tel])).rowCount) {
    throw new HttpError(409, 'Ya hay una cuenta con ese teléfono. Inicia sesión o escríbenos.');
  }
  let puestoDe = null;
  if (d.tipo === 'repartidor' && d.codigo_puesto) {
    puestoDe = (await query('SELECT id, nombre FROM puestos WHERE codigo = upper($1)', [d.codigo_puesto])).rows[0];
    if (!puestoDe) throw new HttpError(404, 'No encontramos un puesto con ese código. Pídeselo de nuevo al puesto.');
  }
  const hash = await bcrypt.hash(d.pin, 10);
  // Foto de cara del repartidor: el puesto la ve para entregarle el pedido solo a él
  const fotos = [];
  const guarda = async (u) => { const id = await guardarDataUrl(u); fotos.push(id); return id; };
  let fotoId = null, ineId, selfieId;
  try {
    fotoId = d.tipo === 'repartidor' ? await guarda(d.foto) : null;
    if (d.ine && d.selfie_ine) { ineId = await guarda(d.ine); selfieId = await guarda(d.selfie_ine); }
  } catch (e) { for (const id of fotos) await borrarImagen(id); throw e; }
  const r2 = await tx(async (c) => {
    const u = (await c.query(
      `INSERT INTO usuarios (rol, nombre, telefono, pin_hash, estado, vehiculo, puesto_solicitado, registrado, foto_id, ine_foto_id, selfie_ine_id, localidad)
       VALUES ($1,$2,$3,$4,'pendiente',$5,$6,now(),$7,$8,$9,$10) RETURNING id`,
      [d.tipo === 'puesto' ? 'vendedor' : 'repartidor', d.nombre, tel, hash, d.tipo === 'repartidor' ? d.vehiculo : null, puestoDe?.id ?? null, fotoId, ineId, selfieId, d.tipo === 'repartidor' ? d.localidad : null])).rows[0];
    if (d.tipo === 'puesto') {
      const slug = await slugLibre(c, d.puesto.nombre);
      await c.query(
        `INSERT INTO puestos (usuario_id, nombre, slug, categoria, horario, lleva_domicilio, color, direccion, lat, lng, activo, ambulante, entrega_propia)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,false,$11,$12)`,
        [u.id, d.puesto.nombre, slug, d.puesto.categoria, d.puesto.horario || null, d.puesto.entrega ? d.puesto.entrega !== 'no' : d.puesto.lleva_domicilio,
          COLORES[Math.floor(Math.random() * COLORES.length)], d.puesto.direccion, d.puesto.lat ?? null, d.puesto.lng ?? null, d.puesto.ambulante,
          d.puesto.entrega === 'propia']);
    }
    return u;
  }).catch(async (e) => { for (const id of fotos) await borrarImagen(id); throw e; });
  emitir('admin', 'registro:nuevo', { id: r2.id });
  res.status(201).json({ ok: true, puesto: puestoDe?.nombre || null });
}));

/* ---------- verificación con INE, después del registro ---------- */
const conCuenta = (req) => {
  const u = req.session?.usuario;
  if (!u || !['vendedor', 'repartidor'].includes(u.rol)) throw new HttpError(401, 'Inicia sesión');
  return u;
};
/** Estado: verificado · enviada (esperando revisión) · nota (las fotos no sirvieron) */
r.get('/verificacion', ah(async (req, res) => {
  const u = conCuenta(req);
  const x = (await query('SELECT verificado_at, ine_foto_id, selfie_ine_id, ine_nota FROM usuarios WHERE id = $1', [u.id])).rows[0];
  let entregas = 0;
  if (!x?.verificado_at) {
    const pu = u.rol === 'vendedor' ? (await query('SELECT id FROM puestos WHERE usuario_id = $1 ORDER BY id LIMIT 1', [u.id])).rows[0] : null;
    entregas = u.rol === 'vendedor' ? (pu ? await entregasDe({ puesto_id: pu.id }) : 0) : await entregasDe({ repartidor_id: u.id });
  }
  res.json({ verificado: !!x?.verificado_at, enviada: !!(x?.ine_foto_id && x?.selfie_ine_id), nota: x?.ine_nota || null, rol: u.rol,
    entregas, pedir: !x?.verificado_at && entregas >= INE_AVISO, bloqueado: u.rol === 'repartidor' && !x?.verificado_at && entregas >= INE_BLOQUEO });
}));
r.post('/verificacion', ah(async (req, res) => {
  const u = conCuenta(req);
  const d = validar(z.object({
    ine: z.string({ required_error: 'falta la foto de tu INE' }).min(100, 'falta la foto de tu INE').max(600000, 'la foto es muy pesada'),
    selfie_ine: z.string({ required_error: 'falta tu selfie con la INE' }).min(100, 'falta tu selfie con la INE').max(600000, 'la foto es muy pesada'),
  }), req.body);
  const antes = (await query('SELECT verificado_at, ine_foto_id, selfie_ine_id FROM usuarios WHERE id = $1', [u.id])).rows[0];
  if (antes?.verificado_at) return res.json({ verificado: true });
  const nuevas = [];
  try { nuevas.push(await guardarDataUrl(d.ine)); nuevas.push(await guardarDataUrl(d.selfie_ine)); } catch (e) { for (const id of nuevas) await borrarImagen(id); throw e; }
  await query('UPDATE usuarios SET ine_foto_id = $2, selfie_ine_id = $3, ine_nota = NULL WHERE id = $1', [u.id, nuevas[0], nuevas[1]]);
  for (const id of [antes?.ine_foto_id, antes?.selfie_ine_id].filter(Boolean)) await borrarImagen(id);
  emitir('admin', 'registro:nuevo', { id: u.id });
  res.json({ enviada: true });
}));

/* ---------- completar perfil (repartidores registrados antes de pedir la localidad) ---------- */
r.get('/perfil', ah(async (req, res) => {
  const u = conCuenta(req);
  const x = (await query('SELECT localidad FROM usuarios WHERE id = $1', [u.id])).rows[0];
  res.json({ rol: u.rol, localidad: x?.localidad || null, localidades: LOCALIDADES, falta: u.rol === 'repartidor' && !x?.localidad ? ['localidad'] : [] });
}));
r.post('/perfil', ah(async (req, res) => {
  const u = conCuenta(req);
  const d = validar(z.object({ localidad: z.enum(LOCALIDADES, { errorMap: () => ({ message: 'elige dónde vives' }) }) }), req.body);
  await query('UPDATE usuarios SET localidad = $2 WHERE id = $1', [u.id, d.localidad]);
  res.json({ ok: true });
}));

/* ---------- PIN: cambiarlo uno mismo, y a quién escribir si se le olvidó ---------- */
r.post('/pin', limite, ah(async (req, res) => {
  const u = req.session?.usuario; if (!u) throw new HttpError(401, 'Inicia sesión');
  if (req.session.admin) throw new HttpError(403, 'Estás entrando como otra persona: su PIN no se puede cambiar desde aquí');
  const d = validar(z.object({ actual: z.string().regex(/^\d{4,6}$/, 'tu PIN actual son 4 a 6 números'), nuevo: z.string().regex(/^\d{4,6}$/, 'el PIN nuevo debe ser de 4 a 6 números') }), req.body);
  const x = (await query('SELECT pin_hash FROM usuarios WHERE id = $1', [u.id])).rows[0];
  if (!x || !(await bcrypt.compare(d.actual, x.pin_hash))) throw new HttpError(400, 'Tu PIN actual no es correcto');
  await query('UPDATE usuarios SET pin_hash = $2 WHERE id = $1', [u.id, await bcrypt.hash(d.nuevo, 10)]);
  res.json({ ok: true });
}));
/** Número de WhatsApp de Mandi para ayuda (variable SOPORTE_WHATSAPP, 10 dígitos). */
r.get('/soporte', (req, res) => res.json({ whatsapp: (process.env.SOPORTE_WHATSAPP || '').replace(/\D/g, '').slice(-10) || null }));

r.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

r.get('/yo', (req, res) => res.json({ usuario: req.session?.usuario || null, como_admin: req.session?.admin ? req.session.admin.nombre : null, viendo: req.session?.admin ? req.session.viendo : null }));
/** Termina el "Entrar como" y regresa al admin. */
r.post('/volver-admin', (req, res) => {
  if (!req.session?.admin) return res.status(400).json({ error: 'No estás entrando como nadie' });
  req.session.usuario = req.session.admin; delete req.session.admin; delete req.session.viendo;
  res.json({ ok: true });
});

export default r;
