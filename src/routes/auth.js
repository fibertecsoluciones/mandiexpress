import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, validar, normalizarTelefono } from '../util.js';

const r = Router();

// Máximo 10 intentos de login por IP cada 15 minutos.
const limite = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera unos minutos.' } });

r.post('/login', limite, ah(async (req, res) => {
  const d = validar(z.object({ telefono: z.string().min(8), pin: z.string().min(4).max(8) }), req.body);
  const { rows } = await query('SELECT * FROM usuarios WHERE telefono = $1 AND activo', [normalizarTelefono(d.telefono)]);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(d.pin, u.pin_hash))) return res.status(401).json({ error: 'Teléfono o PIN incorrectos' });
  req.session.regenerate((err) => {
    if (err) return res.status(500).json({ error: 'No se pudo iniciar sesión' });
    req.session.usuario = { id: u.id, rol: u.rol, nombre: u.nombre };
    res.json({ usuario: req.session.usuario });
  });
}));

r.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

r.get('/yo', (req, res) => res.json({ usuario: req.session?.usuario || null }));

export default r;
