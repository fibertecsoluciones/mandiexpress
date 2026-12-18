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

/** GET /img/p/:id — foto de producto (pública). La URL cambia con cada foto nueva, así que se puede guardar en caché un año. */
export async function servirImagen(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).end();
    // Solo fotos de productos y logos/portadas de puestos: la INE, las selfies, los comprobantes y las fotos de repartidores nunca salen por aquí
    const r = await query(`SELECT i.datos, i.tipo FROM imagenes i WHERE i.id = $1 AND (EXISTS (SELECT 1 FROM productos p WHERE p.foto_id = i.id)
                                 OR EXISTS (SELECT 1 FROM puestos pu WHERE pu.logo_id = i.id OR pu.portada_id = i.id))`, [id]);
    if (!r.rowCount) return res.status(404).end();
    res.set({ 'Content-Type': r.rows[0].tipo, 'Cache-Control': 'public, max-age=31536000, immutable' });
    res.send(r.rows[0].datos);
  } catch (e) { next(e); }
}

/** GET /img/a/:id — documentos privados (INE, selfie con INE, comprobantes). Solo el admin; sin caché compartida. */
export async function servirImagenPrivada(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).end();
    const r = await query(
      `SELECT i.datos, i.tipo FROM imagenes i WHERE i.id = $1 AND (
         EXISTS (SELECT 1 FROM usuarios u WHERE u.ine_foto_id = i.id OR u.selfie_ine_id = i.id OR u.foto_id = i.id)
      OR EXISTS (SELECT 1 FROM movimientos_saldo m WHERE m.comprobante_id = i.id))`, [id]);
    if (!r.rowCount) return res.status(404).end();
    res.set({ 'Content-Type': r.rows[0].tipo, 'Cache-Control': 'private, no-store' });
    res.send(r.rows[0].datos);
  } catch (e) { next(e); }
}

/** Cambia el logo o la portada de un puesto (tipo: 'logo' | 'portada'); borra la imagen anterior. */
export async function ponerImagenPuesto(puestoId, tipo, datos, mime) {
  const col = tipo === 'logo' ? 'logo_id' : 'portada_id';
  const antes = (await query(`SELECT ${col} AS id FROM puestos WHERE id = $1`, [puestoId])).rows[0];
  const nueva = datos ? await guardarImagen(datos, mime) : null;
  await query(`UPDATE puestos SET ${col} = $2 WHERE id = $1`, [puestoId, nueva]);
  if (antes?.id) await borrarImagen(antes.id);
  return nueva;
}
