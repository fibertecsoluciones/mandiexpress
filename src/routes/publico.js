import { Router } from 'express';
import { FUNCIONES, siFuncion } from '../funciones.js';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, validar, HttpError } from '../util.js';
import { crearPedido, crearPedidoGrupo, crearMandadoLibre, detallePedidos, cancelarPorCliente, aceptaTransferencia, datosTransferencia, entregaPropia,
  ofertaActiva, promoActiva, puestosCercanos, envioGrupo, reglasGrupo } from '../services/pedidos.js';
import { mensajes, enviarMensaje, chatAbierto } from '../services/chat.js';
import { ambulantesActivos, llamar, llamadoDeToken, cancelarLlamado } from '../services/ambulantes.js';
import { emitir } from '../sockets.js';
import { calcularEnvio, cuotaPuesto, envioDelPuesto, RADIO_GRATIS_KM } from '../envio.js';
import { puestosSinSaldo } from '../services/saldo.js';
import { zonas, radioZona, revisarZona } from '../localidades.js';

const r = Router();

/** Qué funciones están encendidas (el frontend esconde lo apagado). */
r.get('/funciones', (req, res) => res.json(FUNCIONES));
r.use('/mandadito', siFuncion('mandaditoLibre'));
r.use(['/ambulantes', '/llamados'], siFuncion('ambulantes'));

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
    zonas: zonas(), radioZona: radioZona(),
    mapsKey: process.env.GOOGLE_MAPS_KEY || null,
    // Modo simulación del repartidor: solo si lo activas en Railway (PERMITIR_SIMULACION=true). Apágalo en producción.
    simulacion: process.env.PERMITIR_SIMULACION === 'true',
  });
}));

/** ¿Qué hay hoy? Puestos activos (abiertos primero) con sus productos disponibles. */
r.get('/hoy', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT p.id, p.nombre, p.slug, p.categoria, p.horario, p.abierto_hoy, p.lleva_domicilio, p.color, p.logo_id, p.portada_id,
            (p.creado > now() - interval '21 days') AS nuevo, (p.pago_cuenta IS NOT NULL AND p.pago_titular IS NOT NULL) AS transferencia,
            (SELECT ROUND(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM e.creado - x.creado) / 60))
               FROM (SELECT id, creado FROM pedidos WHERE puesto_id = p.id AND estado = 'entregado' ORDER BY creado DESC LIMIT 20) x
               JOIN pedido_eventos e ON e.pedido_id = x.id AND e.estado = 'entregado') AS minutos,
            CASE WHEN p.pausado_hasta > now() THEN p.pausado_hasta END AS pausado_hasta,
            (SELECT json_build_object('promedio', ROUND(AVG(k.estrellas_puesto)::numeric, 1), 'n', COUNT(k.estrellas_puesto))
               FROM calificaciones k WHERE k.puesto_id = p.id) AS calif,
            (SELECT x.foto_id FROM productos x WHERE x.puesto_id = p.id AND x.activo AND x.foto_id IS NOT NULL ORDER BY x.orden, x.id LIMIT 1) AS foto_id,
            (SELECT COUNT(*)::int FROM productos x WHERE x.puesto_id = p.id AND x.activo AND x.disponible AND x.promo_precio IS NOT NULL
               AND x.promo_desde <= now() AND x.promo_hasta > now()) AS promos,
            COALESCE((SELECT json_agg(json_build_object('id', x.id, 'nombre', x.nombre, 'precio', x.precio, 'unidad', x.unidad, 'foto_id', x.foto_id) ORDER BY x.orden, x.id)
                      FROM productos x WHERE x.puesto_id = p.id AND x.activo AND x.disponible), '[]') AS productos
       FROM puestos p
      WHERE p.activo AND ($1::text IS NULL OR p.categoria = $1)
      ORDER BY p.abierto_hoy DESC, p.nombre`, [req.query.categoria || null]);
  // Puestos sin saldo para la cuota de Mandi: se ven, pero "no disponible por ahora"
  const sin = await puestosSinSaldo(rows.map((x) => x.id), cuotaPuesto());
  for (const x of rows) { x.sin_saldo = sin.has(x.id); x.eta = eta(x.minutos); delete x.minutos; }
  res.json({ puestos: rows });
}));

/** Promos de hoy: precio especial con fechas, de puestos abiertos (para el inicio). */
r.get('/promos', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT x.id, x.nombre, x.precio, x.promo_precio, x.promo_hasta, x.unidad, x.foto_id, x.seccion,
            p.nombre AS puesto, p.slug, p.color
       FROM productos x JOIN puestos p ON p.id = x.puesto_id
      WHERE x.activo AND x.disponible AND x.promo_precio IS NOT NULL AND x.promo_desde <= now() AND x.promo_hasta > now()
        AND p.activo AND p.abierto_hoy AND (p.pausado_hasta IS NULL OR p.pausado_hasta <= now())
      ORDER BY random() LIMIT 20`);
  res.json({ productos: rows });
}));

/** Rescate de cierre: lo que sobró hoy, más barato, de puestos abiertos. */
r.get('/rescate', ah(async (req, res) => {
  const { rows } = await query(
    `SELECT x.id, x.nombre, x.precio, x.oferta_precio, x.oferta_hasta, x.existencias, x.unidad, x.foto_id,
            p.nombre AS puesto, p.slug, p.color
       FROM productos x JOIN puestos p ON p.id = x.puesto_id
      WHERE x.activo AND x.disponible AND x.oferta_precio IS NOT NULL AND x.oferta_hasta > now()
        AND p.activo AND p.abierto_hoy AND (p.pausado_hasta IS NULL OR p.pausado_hasta <= now())
      ORDER BY x.oferta_hasta LIMIT 30`);
  res.json({ productos: rows });
}));

/** Tiempo estimado "25–35 min": mediana de sus últimas entregas; sin historial, 25–35. */
function eta(min) {
  const m = Math.min(60, Math.max(15, Math.round((Number(min) || 25) / 5) * 5));
  return `${m}–${m + 10} min`;
}

r.get('/puestos/:slug', ah(async (req, res) => {
  const p = (await query(
    `SELECT id, nombre, slug, categoria, horario, abierto_hoy, lleva_domicilio, color, logo_id, portada_id, direccion, lat, lng,
            pago_cuenta, pago_titular, envio_propio, entrega_propia AS entrega_gratis, CASE WHEN pausado_hasta > now() THEN pausado_hasta END AS pausado_hasta,
            (SELECT json_build_object('promedio', ROUND(AVG(k.estrellas_puesto)::numeric, 1), 'n', COUNT(k.estrellas_puesto))
               FROM calificaciones k WHERE k.puesto_id = p.id) AS calif,
            (SELECT ROUND(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM e.creado - x.creado) / 60))
               FROM (SELECT id, creado FROM pedidos WHERE puesto_id = p.id AND estado = 'entregado' ORDER BY creado DESC LIMIT 20) x
               JOIN pedido_eventos e ON e.pedido_id = x.id AND e.estado = 'entregado') AS minutos
       FROM puestos p WHERE slug = $1 AND activo`, [req.params.slug])).rows[0];
  if (!p) throw new HttpError(404, 'Ese puesto no existe');
  const productos = (await query(
    `SELECT x.id, x.nombre, x.descripcion, x.seccion, x.precio, x.unidad, x.foto_id, x.disponible, x.opciones, x.existencias, x.oferta_precio, x.oferta_hasta, x.promo_precio, x.promo_desde, x.promo_hasta,
            (SELECT COUNT(DISTINCT i.pedido_id)::int FROM pedido_items i JOIN pedidos pe ON pe.id = i.pedido_id
              WHERE i.producto_id = x.id AND pe.estado = 'entregado' AND pe.creado > now() - interval '60 days') AS pedidos
       FROM productos x WHERE x.puesto_id = $1 AND x.activo ORDER BY x.orden, x.id`, [p.id])).rows;
  // Rescate de cierre: solo se manda si sigue vigente
  for (const x of productos) {
    if (!ofertaActiva(x)) { x.oferta_precio = null; x.oferta_hasta = null; }
    if (!promoActiva(x)) x.promo_precio = x.promo_desde = x.promo_hasta = null;
  }
  const { lat, lng, pago_cuenta, pago_titular, envio_propio, entrega_gratis, minutos, ...puesto } = p;
  puesto.eta = eta(minutos);
  puesto.acepta_transferencia = aceptaTransferencia(p);   // los datos de la cuenta se muestran hasta que se hace el pedido
  // Con mandadito propio (y saldo para la cuota), el puesto entrega y puede fijar su envío.
  // Si no, tarifa de Mandi hasta que el cliente comparta su ubicación.
  puesto.entrega_propia = p.lleva_domicilio && await entregaPropia({ query }, p.id);
  // Puesto con quien entregue: gratis hasta 1 km; el precio depende de la ubicación del cliente
  puesto.gratis_km = p.lleva_domicilio && entrega_gratis ? RADIO_GRATIS_KM : null;
  puesto.envio_cerca = puesto.gratis_km ? Number(envio_propio) || 0 : null;   // lo que cobra el puesto cerca (0 = gratis)
  const propio = puesto.entrega_propia && !puesto.gratis_km && envio_propio != null ? Number(envio_propio) : null;
  puesto.envio_fijo = propio != null;
  puesto.sin_saldo = (await puestosSinSaldo([p.id], cuotaPuesto())).has(p.id);
  res.json({ puesto, productos, envio: propio ?? calcularEnvio(null, null).envio });
}));

/** Cotiza el envío desde un puesto a una ubicación. El mismo cálculo que se cobra al crear el pedido. */
r.get('/puestos/:slug/envio', ah(async (req, res) => {
  const p = (await query('SELECT id, lat, lng, envio_propio, entrega_propia, lleva_domicilio FROM puestos WHERE slug = $1 AND activo', [req.params.slug])).rows[0];
  if (!p) throw new HttpError(404, 'Ese puesto no existe');
  const lat = Number(req.query.lat), lng = Number(req.query.lng);
  const cliente = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  if (p.entrega_propia && p.lleva_domicilio) {
    const e = envioDelPuesto(p, cliente);
    return res.json({ envio: e.envio, km: e.km, exacto: e.exacto, fuera: e.fuera, radio: e.radio, cerca: e.cerca, gratis: e.gratis, gratis_km: RADIO_GRATIS_KM });
  }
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
    opciones: z.array(z.object({ grupo: z.string().max(40), opcion: z.string().max(40) })).max(30).default([]),
    nota: z.string().trim().max(120).optional(),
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

/* ---------- Varios puestos en un solo envío ---------- */
/** Puestos cerca de este que pueden ir en el mismo envío (+$5 por puesto). */
r.get('/puestos/:slug/cercanos', ah(async (req, res) => {
  const p = (await query('SELECT id, lat, lng, entrega_propia FROM puestos WHERE slug = $1 AND activo', [req.params.slug])).rows[0];
  if (!p) throw new HttpError(404, 'Ese puesto no existe');
  // Si el puesto entrega con su gente, no se junta con otros en un solo envío
  res.json({ puestos: p.entrega_propia ? [] : await puestosCercanos(p), ...reglasGrupo() });
}));
r.post('/grupo/cotizar', ah(async (req, res) => {
  const d = validar(z.object({ puestos: z.array(z.string()).min(1).max(3), lat: z.number().optional(), lng: z.number().optional() }), req.body);
  const ps = (await query('SELECT slug, lat, lng FROM puestos WHERE slug = ANY($1) AND activo', [d.puestos])).rows;
  const orden = d.puestos.map((s2) => ps.find((x) => x.slug === s2)).filter(Boolean);
  if (!orden.length) throw new HttpError(404, 'No encontramos esos puestos');
  const e = envioGrupo(orden, d.lat != null ? { lat: d.lat, lng: d.lng } : null);
  res.json({ envio: e.total, base: e.base, extra: e.extra, km: e.km, fuera: e.fuera, radio: e.radio });
}));
const esquemaGrupo = z.object({
  partes: z.array(z.object({
    puesto: z.string().min(1),
    notas: z.string().max(300).optional(),
    items: z.array(z.object({
      producto_id: z.number().int().positive(),
      cantidad: z.number().positive().max(100),
      opciones: z.array(z.object({ grupo: z.string().max(40), opcion: z.string().max(40) })).max(30).default([]),
      nota: z.string().trim().max(120).optional(),
    })).min(1).max(30),
  })).min(2).max(3),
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
  revisarZona(d.cliente, 'Tu ubicación');
  res.status(201).json(await crearPedido(d));
}));
r.post('/pedidos/grupo', limitePedidos, ah(async (req, res) => {
  const d = validar(esquemaGrupo, req.body);
  revisarZona(d.cliente, 'Tu ubicación');
  res.status(201).json(await crearPedidoGrupo(d));
}));

/** Seguimiento para el cliente: solo con el token privado del pedido. */
const ORDEN_EST = ['enviado', 'aceptado', 'listo', 'en_camino', 'entregado'];
r.get('/seguimiento/:token', ah(async (req, res) => {
  let [p] = await detallePedidos('pe.token = $1', [req.params.token]);
  if (!p) throw new HttpError(404, 'No encontramos ese pedido');
  // Varios puestos en un solo envío: el cliente ve todo junto, con el estado del puesto más atrasado
  let partes = null;
  if (p.grupo_id != null) {
    if (p.grupo_id !== p.id) [p] = await detallePedidos('pe.id = $1', [p.grupo_id]);
    const todos = (await detallePedidos('pe.grupo_id = $1', [p.id])).sort((a, b) => a.id - b.id);
    const vivos = todos.filter((x) => x.estado !== 'cancelado');
    partes = todos.map((x) => ({ puesto: { nombre: x.puesto_nombre, slug: x.puesto_slug }, items: x.items, subtotal: x.subtotal, estado: x.estado }));
    if (vivos.length) {
      p.estado = ORDEN_EST[Math.min(...vivos.map((x) => ORDEN_EST.indexOf(x.estado)))];
      p.subtotal = vivos.reduce((s2, x) => s2 + Number(x.subtotal), 0);
      p.envio = vivos.reduce((s2, x) => s2 + Number(x.envio), 0);
      p.total = vivos.reduce((s2, x) => s2 + Number(x.total), 0);
    }
  }
  // El código de entrega solo se muestra aquí, al dueño del link, mientras el pedido no se entrega
  const codigo = ['entregado', 'cancelado'].includes(p.estado) ? null
    : (await query('SELECT codigo_entrega FROM pedidos WHERE id = $1', [p.id])).rows[0]?.codigo_entrega || null;
  let ubicacion = null;
  if (p.entrega_puesto && p.estado === 'en_camino' && p.entrega_lat != null) {
    ubicacion = { lat: p.entrega_lat, lng: p.entrega_lng, actualizado: p.entrega_ubic_at };
  } else if (p.repartidor_id && ['aceptado', 'listo', 'en_camino'].includes(p.estado)) {
    ubicacion = (await query('SELECT lat, lng, actualizado FROM ubicaciones WHERE repartidor_id = $1', [p.repartidor_id])).rows[0] || null;
  }
  res.json({
    pedido: {
      id: p.id, estado: p.estado, modo: p.modo, metodo_pago: p.metodo_pago, subtotal: p.subtotal, envio: p.envio, codigo, motivo: p.motivo_cancelacion,
      pago_confirmado: p.pago_confirmado, transferencia: p.metodo_pago === 'transferencia' ? datosTransferencia(p) : null,
      total: p.total, direccion_entrega: p.direccion_entrega, lat: p.lat, lng: p.lng, creado: p.creado, items: p.items,
      puesto: { nombre: p.puesto_nombre, slug: p.puesto_slug, lat: p.puesto_lat, lng: p.puesto_lng, direccion: p.puesto_direccion },
      repartidor: p.repartidor_nombre ? { nombre: p.repartidor_nombre, foto: !!p.repartidor_foto } : null,
      listo_estimado: p.listo_estimado, tipo: p.tipo, mandado: p.mandado, compra_max: p.compra_max, compra_real: p.compra_real, partes,
      chat: chatAbierto({ ...p, puesto_id: p.puesto_id ?? p.puesto?.id }), entrega_puesto: p.entrega_puesto, no_llego: !!p.no_llego_at,
      calificado: p.estado === 'entregado' ? (await query('SELECT 1 FROM calificaciones WHERE pedido_id = $1', [p.id])).rowCount > 0 : null,
    },
    ubicacion,
    ruta: ubicacion && p.ruta ? { tramo: p.ruta_tramo, path: p.ruta, distancia: p.ruta_distancia, duracion: p.ruta_duracion } : null,
  });
}));

/** "No me llegó": el pedido que entrega el puesto no se cierra solo y Mandi lo revisa. */
r.post('/seguimiento/:token/no-llego', ah(async (req, res) => {
  const p = (await query(
    `UPDATE pedidos SET no_llego_at = COALESCE(no_llego_at, now()) WHERE token = $1 AND entrega_puesto
        AND (estado = 'en_camino' OR (estado = 'entregado' AND actualizado > now() - interval '24 hours'))
      RETURNING id, puesto_id, token`, [req.params.token])).rows[0];
  if (!p) throw new HttpError(409, 'Este pedido ya no se puede reportar');
  emitir('admin', 'pedido:reporte', { id: p.id });
  emitir(`puesto:${p.puesto_id}`, 'pedido:no_llego', { id: p.id });
  res.json({ ok: true });
}));

/** El cliente cancela desde su link, solo mientras el puesto no lo ha aceptado. */
r.post('/seguimiento/:token/cancelar', ah(async (req, res) => {
  const p = await cancelarPorCliente(req.params.token);
  res.json({ pedido: { id: p.id, estado: p.estado } });
}));

/* ---------- calificar (una vez, al recibir) ---------- */
const esquemaCalif = z.object({
  puesto: z.number().int().min(1).max(5).optional(),
  repartidor: z.number().int().min(1).max(5).optional(),
  comentario: z.string().trim().max(300).optional(),
}).refine((d) => d.puesto || d.repartidor, 'Elige al menos una calificación');

r.post('/seguimiento/:token/calificar', ah(async (req, res) => {
  const d = validar(esquemaCalif, req.body);
  const p = await pedidoDeToken(req.params.token);
  if (p.estado !== 'entregado') throw new HttpError(409, 'Podrás calificar cuando recibas tu pedido');
  const ins = await query(
    `INSERT INTO calificaciones (pedido_id, puesto_id, repartidor_id, estrellas_puesto, estrellas_repartidor, comentario)
     VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (pedido_id) DO NOTHING RETURNING pedido_id`,
    [p.id, p.tipo === 'libre' ? null : p.puesto_id, p.repartidor_id, p.tipo === 'libre' ? null : d.puesto ?? null,
     p.repartidor_id ? d.repartidor ?? null : null, d.comentario || null]);
  if (!ins.rowCount) throw new HttpError(409, 'Ya calificaste este pedido. ¡Gracias!');
  // Calificación baja: el admin se entera al momento
  if (Math.min(d.puesto ?? 5, d.repartidor ?? 5) <= 3) emitir('admin', 'calificacion:baja', { pedido_id: p.id });
  res.status(201).json({ ok: true });
}));

/* ---------- chat con el repartidor ---------- */
async function pedidoDeToken(t) {
  let p = (await query('SELECT id, token, estado, repartidor_id, grupo_id, tipo, puesto_id, entrega_puesto FROM pedidos WHERE token = $1', [t])).rows[0];
  if (!p) throw new HttpError(404, 'No encontramos ese pedido');
  // En un grupo todo (chat, calificación) va con el pedido principal
  if (p.grupo_id != null && p.grupo_id !== p.id) {
    p = (await query('SELECT id, token, estado, repartidor_id, grupo_id, tipo, puesto_id, entrega_puesto FROM pedidos WHERE id = $1', [p.grupo_id])).rows[0];
  }
  return p;
}
/* Foto de perfil del repartidor: el cliente la ve solo mientras su pedido está en curso (con el token de su pedido). */
r.get('/seguimiento/:token/foto-repartidor', ah(async (req, res) => {
  const x = (await query(
    `SELECT i.datos, i.tipo FROM pedidos pe JOIN usuarios u ON u.id = pe.repartidor_id JOIN imagenes i ON i.id = u.foto_id
      WHERE pe.token = $1 AND pe.estado IN ('aceptado', 'listo', 'en_camino')`, [req.params.token])).rows[0];
  if (!x) return res.status(404).end();
  res.set({ 'Content-Type': x.tipo, 'Cache-Control': 'private, max-age=3600' });
  res.send(x.datos);
}));

r.get('/seguimiento/:token/chat', ah(async (req, res) => {
  const p = await pedidoDeToken(req.params.token);
  res.json({ abierto: chatAbierto(p), mensajes: await mensajes(p.id, 'cliente') });
}));
const limiteChat = rateLimit({ windowMs: 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Vas muy rápido. Espera un momento.' } });
r.post('/seguimiento/:token/chat', limiteChat, ah(async (req, res) => {
  const p = await pedidoDeToken(req.params.token);
  res.status(201).json({ mensaje: await enviarMensaje(p, 'cliente', req.body?.texto) });
}));

/* ---------- mandadito libre: tráeme / llévame / cómprame ---------- */
const punto = { lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional() };
r.post('/mandadito/cotizar', ah(async (req, res) => {
  const d = validar(z.object({ recoger: z.object(punto).optional(), cliente: z.object(punto).optional() }), req.body);
  const rec = d.recoger?.lat != null ? d.recoger : null;
  const { envio, km, exacto, fuera, radio } = calcularEnvio(rec, d.cliente?.lat != null ? d.cliente : null);
  res.json({ envio, km, exacto, fuera, radio });
}));
const esquemaLibre = z.object({
  mandado: z.string().trim().min(5, 'Cuéntale al repartidor qué necesitas').max(500),
  recoger: z.object({ direccion: z.string().trim().min(3, 'Escribe dónde se recoge o se compra').max(200), ...punto }),
  compra_max: z.number().min(0).max(Number(process.env.MANDADO_COMPRA_MAX || 500), `Lo máximo que puede pagar el repartidor es $${process.env.MANDADO_COMPRA_MAX || 500}`).default(0),
  cliente: z.object({
    nombre: z.string().trim().min(2).max(80),
    telefono: z.string().regex(/^[\d\s+()-]{10,16}$/, 'teléfono no válido'),
    direccion: z.string().trim().max(200).optional(),
    referencia: z.string().trim().max(200).optional(),
    ...punto,
  }),
});
r.post('/mandadito', limitePedidos, ah(async (req, res) => {
  const d = validar(esquemaLibre, req.body);
  revisarZona(d.cliente, 'Tu ubicación');
  res.status(201).json(await crearMandadoLibre(d));
}));

/* ---------- ¿Dónde anda el elotero? ---------- */
r.get('/ambulantes', ah(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ ambulantes: await ambulantesActivos() });
}));
const limiteLlamados = rateLimit({ windowMs: 10 * 60 * 1000, limit: 6, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Hiciste muchos llamados seguidos. Espera unos minutos.' } });
r.post('/ambulantes/:slug/llamar', limiteLlamados, ah(async (req, res) => {
  const d = validar(z.object({
    nota: z.string().trim().max(200).optional(),
    cliente: z.object({
      nombre: z.string().trim().min(2, 'Escribe tu nombre').max(60),
      telefono: z.string().regex(/^[\d\s+()-]{10,16}$/, 'teléfono no válido'),
      direccion: z.string().trim().min(3, 'Escribe tu calle y número').max(160),
      referencia: z.string().trim().max(160).optional(),
      lat: z.number().min(-90).max(90).optional(),
      lng: z.number().min(-180).max(180).optional(),
    }),
  }), req.body);
  res.status(201).json(await llamar(req.params.slug, d));
}));
r.get('/llamados/:token', ah(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ llamado: await llamadoDeToken(req.params.token) });
}));
r.post('/llamados/:token/cancelar', ah(async (req, res) => {
  const l = await cancelarLlamado(req.params.token);
  res.json({ estado: l.estado });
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
