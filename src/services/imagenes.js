import { query } from '../db.js';
import { HttpError } from '../util.js';

/**
 * Fotos guardadas en PostgreSQL. El disco de Railway se borra en cada deploy, así que no se guardan como archivos.
 * El celular las reduce antes de subirlas (~900 px, ~100 KB), así que la base crece poco.
 */
const FIRMAS = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
  'image/png': (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/webp': (b) => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP',
};

export async function guardarImagen(buf, tipo) {
  const t = String(tipo || '').split(';')[0].trim();
  if (!Buffer.isBuffer(buf) || buf.length < 100) throw new HttpError(400, 'No llegó la foto');
  if (!FIRMAS[t] || !FIRMAS[t](buf)) throw new HttpError(400, 'Sube una foto JPG, PNG o WebP');
  const r = await query('INSERT INTO imagenes (datos, tipo, bytes) VALUES ($1,$2,$3) RETURNING id', [buf, t, buf.length]);
  return r.rows[0].id;
}

export async function borrarImagen(id) {
  await query('DELETE FROM imagenes WHERE id = $1', [id]).catch(() => {});
}

/** Foto mandada como data URL (registro): "data:image/jpeg;base64,...". */
export async function guardarDataUrl(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new HttpError(400, 'Sube una foto JPG, PNG o WebP');
  return guardarImagen(Buffer.from(m[2], 'base64'), m[1]);
}

/** GET /img/r/:id — foto de un repartidor. Solo para quien inició sesión (puesto, repartidor, admin). */
export async function servirFotoPersona(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).end();
    const r = await query('SELECT i.datos, i.tipo FROM imagenes i JOIN usuarios u ON u.foto_id = i.id WHERE i.id = $1', [id]);
    if (!r.rowCount) return res.status(404).end();
    res.set({ 'Content-Type': r.rows[0].tipo, 'Cache-Control': 'private, max-age=86400' });
    res.send(r.rows[0].datos);
  } catch (e) { next(e); }
}

/** GET /img/p/:id — la URL cambia con cada foto nueva, así que se puede guardar en caché un año. */
export async function servirImagen(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).end();
    const r = await query('SELECT datos, tipo FROM imagenes WHERE id = $1', [id]);
    if (!r.rowCount) return res.status(404).end();
    res.set({ 'Content-Type': r.rows[0].tipo, 'Cache-Control': 'public, max-age=31536000, immutable' });
    res.send(r.rows[0].datos);
  } catch (e) { next(e); }
}
