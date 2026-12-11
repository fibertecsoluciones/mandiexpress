import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, validar, HttpError } from '../util.js';
import { crearPedido, detallePedidos, cancelarPorCliente, aceptaTransferencia, datosTransferencia, entregaPropia } from '../services/pedidos.js';
import { calcularEnvio } from '../envio.js';

const r = Router();

/**
 * Dónde se abre el mapa al marcar una ubicación: MAPA_CENTRO="lat,lng" en Railway,
 * o el promedio de los puestos que ya tienen ubicación, o el centro de la CDMX.
 */
async function centroMapa() {
  const [lat, lng] = String(process.env.MAPA_CENTRO || '').split(',').map(Number);
  if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  const r = await query('SELECT AVG(lat)::float AS lat, AVG(lng)::float AS lng FROM puestos WHERE lat IS NOT NULL AND activo');
  return r.rows[0]?.lat != null ? r.rows[0] : { lat: 19.4326, lng: -99.1332 };
}

/** Configuración pública para el navegador. La clave de Google Maps es de navegador:
 *  protégela con restricciones de dominio en Google Cloud, no escondiéndola. */
r.get('/config', ah(async (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({
    centro: await centroMapa(),
    mapsKey: process.env.GOOGLE_MAPS_KEY || null,
    // Modo simulación del repartidor: solo si lo activas en Railway (PERMITIR_SIMULACION=true). Apágalo en producción.
    simulacion: process.env.PERMITIR_SIMULACION === 'true',
  });
}));

/** ¿Qué hay hoy? Puestos activos (abiertos primero) con sus productos disponibles. */
r.get('/hoy', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT p.id, p.nombre, p.slug, p.categoria, p.horario, p.abierto_hoy, p.lleva_domicilio, p.color,
            (SELECT x.foto_id FROM productos x WHERE x.puesto_id = p.id AND x.activo AND x.foto_id IS NOT NULL ORDER BY x.orden, x.id LIMIT 1) AS foto_id,
            COALESCE((SELECT json_agg(json_build_object('nombre', x.nombre, 'precio', x.precio, 'unidad', x.unidad) ORDER BY x.orden, x.id)
                      FROM productos x WHERE x.puesto_id = p.id AND x.activo AND x.disponible), '[]') AS productos
       FROM puestos p
      WHERE p.activo AND ($1::text IS NULL OR p.categoria = $1)
      ORDER BY p.abierto_hoy DESC, p.nombre`, [req.query.categoria || null]);
  res.json({ puestos: rows });
}));

r.get('/puestos/:slug', ah(async (req, res) => {
  const p = (await query(
    `SELECT id, nombre, slug, categoria, horario, abierto_hoy, lleva_domicilio, color, direccion, lat, lng,
            pago_cuenta, pago_titular, envio_propio
       FROM puestos WHERE slug = $1 AND activo`, [req.params.slug])).rows[0];
  if (!p) throw new HttpError(404, 'Ese puesto no existe');
  const productos = (await query(
    `SELECT id, nombre, precio, unidad, foto_id, disponible FROM productos
      WHERE puesto_id = $1 AND activo ORDER BY orden, id`, [p.id])).rows;
  const { lat, lng, pago_cuenta, pago_titular, envio_propio, ...puesto } = p;
  puesto.acepta_transferencia = aceptaTransferencia(p);   // los datos de la cuenta se muestran hasta que se hace el pedido
  // Con mandadito propio (y saldo para la cuota), el puesto entrega y puede fijar su envío.
  // Si no, tarifa de Mandi hasta que el cliente comparta su ubicación.
  puesto.entrega_propia = p.lleva_domicilio && await entregaPropia({ query }, p.id);
  const propio = puesto.entrega_propia && envio_propio != null ? Number(envio_propio) : null;
  puesto.envio_fijo = propio != null;
  res.json({ puesto, productos, envio: propio ?? calcularEnvio(null, null).envio });
}));

/** Cotiza el envío desde un puesto a una ubicación. El mismo cálculo que se cobra al crear el pedido. */
r.get('/puestos/:slug/envio', ah(async (req, res) => {
  const p = (await query('SELECT id, lat, lng, envio_propio FROM puestos WHERE slug = $1 AND activo', [req.params.slug])).rows[0];
  if (!p) throw new HttpError(404, 'Ese puesto no existe');
  const lat = Number(req.query.lat), lng = Number(req.query.lng);
  const cliente = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  const { envio, km, exacto, fuera, radio } = calcularEnvio(p, cliente);
  const propio = p.envio_propio != null && await entregaPropia({ query }, p.id);
  res.json({ envio: propio ? Number(p.envio_propio) : envio, km, exacto, fuera, radio });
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
  // El código de entrega solo se muestra aquí, al dueño del link, mientras el pedido no se entrega
  const codigo = ['entregado', 'cancelado'].includes(p.estado) ? null
    : (await query('SELECT codigo_entrega FROM pedidos WHERE id = $1', [p.id])).rows[0]?.codigo_entrega || null;
  let ubicacion = null;
  if (p.repartidor_id && ['aceptado', 'listo', 'en_camino'].includes(p.estado)) {
    ubicacion = (await query('SELECT lat, lng, actualizado FROM ubicaciones WHERE repartidor_id = $1', [p.repartidor_id])).rows[0] || null;
  }
  res.json({
    pedido: {
      id: p.id, estado: p.estado, modo: p.modo, metodo_pago: p.metodo_pago, subtotal: p.subtotal, envio: p.envio, codigo, motivo: p.motivo_cancelacion,
      pago_confirmado: p.pago_confirmado, transferencia: p.metodo_pago === 'transferencia' ? datosTransferencia(p) : null,
      total: p.total, direccion_entrega: p.direccion_entrega, lat: p.lat, lng: p.lng, creado: p.creado, items: p.items,
      puesto: { nombre: p.puesto_nombre, slug: p.puesto_slug, lat: p.puesto_lat, lng: p.puesto_lng, direccion: p.puesto_direccion },
      repartidor: p.repartidor_nombre ? { nombre: p.repartidor_nombre } : null,
    },
    ubicacion,
    ruta: ubicacion && p.ruta ? { tramo: p.ruta_tramo, path: p.ruta, distancia: p.ruta_distancia, duracion: p.ruta_duracion } : null,
  });
}));

/** Link personal del cliente (/a/<token>): devuelve sus datos para no volver a escribirlos, y sus pedidos recientes. */
/** El cliente cancela desde su link, solo mientras el puesto no lo ha aceptado. */
r.post('/seguimiento/:token/cancelar', ah(async (req, res) => {
  const p = await cancelarPorCliente(req.params.token);
  res.json({ pedido: { id: p.id, estado: p.estado } });
}));

r.get('/acceso/:token', ah(async (req, res) => {
  if (!/^[\w-]{16,64}$/.test(req.params.token)) throw new HttpError(404, 'Link no válido');
  const c = (await query(
    'SELECT id, nombre, telefono, direccion, referencia, lat, lng FROM clientes WHERE token_acceso = $1', [req.params.token])).rows[0];
  if (!c) throw new HttpError(404, 'Este link ya no es válido');
  const { rows: pedidos } = await query(
    `SELECT pe.id, pe.token, pe.total, pe.estado, pe.creado, pu.nombre AS puesto, pu.color
       FROM pedidos pe JOIN puestos pu ON pu.id = pe.puesto_id
      WHERE pe.cliente_id = $1 ORDER BY pe.id DESC LIMIT 10`, [c.id]);
  const { id, ...cliente } = c;
  res.set('Cache-Control', 'no-store');
  res.json({ cliente, pedidos });
}));

export default r;
