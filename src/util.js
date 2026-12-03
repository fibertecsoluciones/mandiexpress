import crypto from 'node:crypto';

/** Deja solo dígitos. 10 dígitos = número mexicano sin lada de país. */
export function normalizarTelefono(t) {
  let d = String(t || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('52')) d = d.slice(2);
  if (d.length === 13 && d.startsWith('521')) d = d.slice(3);
  return d;
}

/** Número en formato internacional para wa.me (México). */
export function telefonoWhatsApp(t) {
  const d = normalizarTelefono(t);
  return d.length === 10 ? `52${d}` : d;
}

export const token = () => crypto.randomBytes(12).toString('base64url');

export function slugify(s) {
  return String(s)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export const dinero = (n) => '$' + Number(n).toLocaleString('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** Envuelve handlers async para que los errores lleguen al middleware de errores. */
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Valida req.body con un esquema de zod; responde 400 con el primer error. */
export function validar(schema, data) {
  const r = schema.safeParse(data);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new HttpError(400, `${i.path.join('.') || 'datos'}: ${i.message}`);
  }
  return r.data;
}
