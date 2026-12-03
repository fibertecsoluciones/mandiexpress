import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, validar, HttpError } from '../util.js';
import { crearPedido, detallePedidos } from '../services/pedidos.js';

const r = Router();

/** Configuración pública para el navegador. La clave de Google Maps es de navegador:
 *  protégela con restricciones de dominio en Google Cloud, no escondiéndola. */
r.get('/config', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({
    mapsKey: process.env.GOOGLE_MAPS_KEY || null,
    // Modo simulación del repartidor: solo si lo activas en Railway (PERMITIR_SIMULACION=true). Apágalo en producción.
    simulacion: process.env.PERMITIR_SIMULACION === 'true',
  });
});

/** ¿Qué hay hoy? Puestos activos (abiertos primero) con sus productos disponibles. */
r.get('/hoy', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT p.id, p.nombre, p.slug, p.categoria, p.horario, p.abierto_hoy, p.lleva_domicilio, p.color,
            COALESCE((SELECT json_agg(json_build_object('nombre', x.nombre, 'precio', x.precio, 'unidad', x.unidad) ORDER BY x.orden, x.id)
                      FROM productos x WHERE x.puesto_id = p.id AND x.activo AND x.disponible), '[]') AS productos
       FROM puestos p
      WHERE p.activo AND ($1::text IS NULL OR p.categoria = $1)
      ORDER BY p.abierto_hoy DESC, p.nombre`, [req.query.categoria || null]);
  res.json({ puestos: rows });
}));

r.get('/puestos/:slug', ah(async (req, res) => {
  const p = (await query(
    `SELECT id, nombre, slug, categoria, horario, abierto_hoy, lleva_domicilio, color, direccion
       FROM puestos WHERE slug = $1 AND activo`, [req.params.slug])).rows[0];
  if (!p) throw new HttpError(404, 'Ese puesto no existe');
  const productos = (await query(
    `SELECT id, nombre, precio, unidad, foto_url, disponible FROM productos
      WHERE puesto_id = $1 AND activo ORDER BY orden, id`, [p.id])).rows;
  res.json({ puesto: p, productos, envio: Number(process.env.ENVIO_COSTO || 25) });
}));

// Máximo 8 pedidos por IP cada 10 minutos, para frenar bromas.
const limitePedidos = rateLimit({ windowMs: 10 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Hiciste muchos pedidos seguidos. Espera unos minutos.' } });

const esquemaPedido = z.object({
  puesto: z.string().min(1),
  modo: z.enum(['recoger', 'domicilio']),
  metodo_pago: z.enum(['efectivo', 'transferencia']).default('efectivo'),
  notas: z.string().max(300).optional(),
  items: z.array(z.object({
    producto_id: z.number().int().positive(),
    cantidad: z.number().positive().max(100),
  })).min(1).max(30),
  cliente: z.object({
    nombre: z.string().trim().min(2).max(60),
    telefono: z.string().regex(/^[\d\s+()-]{10,16}$/, 'teléfono no válido'),
    direccion: z.string().trim().max(160).optional(),
    referencia: z.string().trim().max(160).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  }),
});

r.post('/pedidos', limitePedidos, ah(async (req, res) => {
  const d = validar(esquemaPedido, req.body);
  res.status(201).json(await crearPedido(d));
}));

/** Seguimiento para el cliente: solo con el token privado del pedido. */
r.get('/seguimiento/:token', ah(async (req, res) => {
  const [p] = await detallePedidos('pe.token = $1', [req.params.token]);
  if (!p) throw new HttpError(404, 'No encontramos ese pedido');
  let ubicacion = null;
  if (p.repartidor_id && ['aceptado', 'listo', 'en_camino'].includes(p.estado)) {
    ubicacion = (await query('SELECT lat, lng, actualizado FROM ubicaciones WHERE repartidor_id = $1', [p.repartidor_id])).rows[0] || null;
  }
  res.json({
    pedido: {
      id: p.id, estado: p.estado, modo: p.modo, metodo_pago: p.metodo_pago, subtotal: p.subtotal, envio: p.envio,
      total: p.total, direccion_entrega: p.direccion_entrega, lat: p.lat, lng: p.lng, creado: p.creado, items: p.items,
      puesto: { nombre: p.puesto_nombre, slug: p.puesto_slug, lat: p.puesto_lat, lng: p.puesto_lng, direccion: p.puesto_direccion },
      repartidor: p.repartidor_nombre ? { nombre: p.repartidor_nombre } : null,
    },
    ubicacion,
    ruta: ubicacion && p.ruta ? { tramo: p.ruta_tramo, path: p.ruta, distancia: p.ruta_distancia, duracion: p.ruta_duracion } : null,
  });
}));

export default r;