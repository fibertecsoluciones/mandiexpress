import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, validar, HttpError, normalizarTelefono, token } from '../util.js';

/**
 * Integraciones externas (n8n para WhatsApp).
 * Se protege con la variable INTEGRACION_KEY: n8n manda "Authorization: Bearer <clave>".
 * Si la variable no existe, estas rutas no funcionan.
 */
const r = Router();

r.use((req, res, next) => {
  const clave = process.env.INTEGRACION_KEY;
  if (!clave) return res.status(503).json({ error: 'Integración apagada: falta INTEGRACION_KEY' });
  const dada = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(dada), b = Buffer.from(clave);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'Clave no válida' });
  next();
});

const base = () => (process.env.BASE_URL || '').replace(/\/$/, '');

/**
 * Un cliente escribió por WhatsApp: devuelve su link personal y, si tiene, su pedido en curso.
 * Si es nuevo, lo da de alta solo con su teléfono (y su nombre de perfil de WhatsApp si viene).
 */
r.post('/cliente', ah(async (req, res) => {
  const d = validar(z.object({
    telefono: z.string().min(10).max(20),
    nombre: z.string().trim().max(60).optional(),
  }), req.body);
  const tel = normalizarTelefono(d.telefono);
  if (tel.length !== 10) throw new HttpError(400, 'Teléfono no válido');
  const c = (await query(
    `INSERT INTO clientes (nombre, telefono, token_acceso) VALUES ($1,$2,$3)
     ON CONFLICT (telefono) DO UPDATE SET token_acceso = COALESCE(clientes.token_acceso, EXCLUDED.token_acceso)
     RETURNING id, nombre, token_acceso, (xmax = 0) AS nuevo`,
    [d.nombre || 'Cliente', tel, token()])).rows[0];
  const p = (await query(
    `SELECT pe.id, pe.token, pe.estado, pu.nombre AS puesto FROM pedidos pe JOIN puestos pu ON pu.id = pe.puesto_id
      WHERE pe.cliente_id = $1 AND pe.estado IN ('enviado','aceptado','listo','en_camino') ORDER BY pe.id DESC LIMIT 1`, [c.id])).rows[0];
  res.json({
    nuevo: c.nuevo,
    nombre: c.nombre,
    link: `${base()}/a/${c.token_acceso}`,
    pedido_en_curso: p ? { id: p.id, estado: p.estado, puesto: p.puesto, link: `${base()}/p/${p.token}` } : null,
  });
}));

export default r;
