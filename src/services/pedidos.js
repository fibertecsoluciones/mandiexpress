
import { query, tx } from '../db.js';
import { HttpError, normalizarTelefono, token, telefonoWhatsApp, dinero } from '../util.js';
import { emitir } from '../sockets.js';

const ENVIO = Number(process.env.ENVIO_COSTO || 25);
export const TZ = process.env.TZ_NEGOCIO || 'America/Mexico_City';

/** Condición SQL "creado hoy" en la zona horaria del negocio. Usa el parámetro $n con TZ. */
export const hoySQL = (col, n) => `${col} >= (date_trunc('day', now() AT TIME ZONE $${n}) AT TIME ZONE $${n})`;

/**
 * Transiciones permitidas. `rol` = quién puede hacerla.
 * Vendedor: aceptar, listo, entregado (solo pedidos para recoger), cancelar.
 * Repartidor: recogido, entregado (solo su mandadito).
 */
const TRANSICIONES = {
  aceptar:   { rol: 'vendedor',   de: ['enviado'],             a: 'aceptado' },
  listo:     { rol: 'vendedor',   de: ['aceptado'],            a: 'listo' },
  entregado: { rol: 'vendedor',   de: ['listo'],               a: 'entregado', soloModo: 'recoger' },
  cancelar:  { rol: 'vendedor',   de: ['enviado', 'aceptado'], a: 'cancelado' },
  recogido:  { rol: 'repartidor', de: ['listo'],               a: 'en_camino', soloModo: 'domicilio' },
  entregar:  { rol: 'repartidor', de: ['en_camino'],           a: 'entregado', soloModo: 'domicilio' },
};

/** Crea un pedido. Precios y totales se calculan aquí, nunca se confía en el navegador. */
export async function crearPedido(d) {
  const ids = [...new Set(d.items.map((i) => i.producto_id))];
  const pedido = await tx(async (c) => {
    const pr = await c.query(
      `SELECT p.*, u.telefono AS vendedor_tel, u.nombre AS vendedor_nombre
         FROM puestos p JOIN usuarios u ON u.id = p.usuario_id
        WHERE p.slug = $1 AND p.activo`, [d.puesto]);
    const puesto = pr.rows[0];
    if (!puesto) throw new HttpError(404, 'Ese puesto no existe');
    if (!puesto.abierto_hoy) throw new HttpError(409, 'Ese puesto está cerrado hoy');
    if (d.modo === 'domicilio' && !puesto.lleva_domicilio) throw new HttpError(409, 'Este puesto solo entrega para recoger');
    if (d.modo === 'domicilio' && !d.cliente.direccion) throw new HttpError(400, 'Falta la dirección de entrega');

    const prods = (await c.query(
      'SELECT * FROM productos WHERE puesto_id = $1 AND id = ANY($2::int[]) AND activo', [puesto.id, ids])).rows;
    const porId = new Map(prods.map((p) => [p.id, p]));
    const lineas = [];
    for (const it of d.items) {
      const p = porId.get(it.producto_id);
      if (!p) throw new HttpError(400, 'Un producto ya no está disponible');
      if (!p.disponible) throw new HttpError(409, `Se acabó: ${p.nombre}`);
      lineas.push({ p, cantidad: it.cantidad, importe: Math.round(p.precio * it.cantidad * 100) / 100 });
    }
    const subtotal = lineas.reduce((s, l) => s + l.importe, 0);
    const envio = d.modo === 'domicilio' ? ENVIO : 0;

    const tel = normalizarTelefono(d.cliente.telefono);
    const cli = await c.query(
      `INSERT INTO clientes (nombre, telefono, direccion, referencia, lat, lng) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (telefono) DO UPDATE SET nombre = EXCLUDED.nombre,
         direccion = COALESCE(EXCLUDED.direccion, clientes.direccion),
         referencia = COALESCE(EXCLUDED.referencia, clientes.referencia),
         lat = COALESCE(EXCLUDED.lat, clientes.lat), lng = COALESCE(EXCLUDED.lng, clientes.lng)
       RETURNING id`,
      [d.cliente.nombre, tel, d.cliente.direccion || null, d.cliente.referencia || null, d.cliente.lat ?? null, d.cliente.lng ?? null]);

    const ins = await c.query(
      `INSERT INTO pedidos (puesto_id, cliente_id, modo, metodo_pago, subtotal, envio, total,
                            direccion_entrega, referencia, lat, lng, notas, token)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [puesto.id, cli.rows[0].id, d.modo, d.metodo_pago, subtotal, envio, subtotal + envio,
       d.modo === 'domicilio' ? d.cliente.direccion : null, d.cliente.referencia || null,
       d.modo === 'domicilio' ? d.cliente.lat ?? null : null, d.modo === 'domicilio' ? d.cliente.lng ?? null : null,
       d.notas || null, token()]);
    const ped = ins.rows[0];
    for (const l of lineas) {
      await c.query(
        `INSERT INTO pedido_items (pedido_id, producto_id, nombre, precio, unidad, cantidad, importe)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`, [ped.id, l.p.id, l.p.nombre, l.p.precio, l.p.unidad, l.cantidad, l.importe]);
    }
    await c.query('INSERT INTO pedido_eventos (pedido_id, estado) VALUES ($1, $2)', [ped.id, 'enviado']);
    return { ped, puesto, lineas, cliente: { nombre: d.cliente.nombre, telefono: tel } };
  });

  const { ped, puesto, lineas, cliente } = pedido;
  const base = (process.env.BASE_URL || '').replace(/\/$/, '');
  const seguimiento = `${base}/p/${ped.token}`;
  const texto = [
    `Hola ${puesto.vendedor_nombre}, quiero hacer un pedido por Mandi Express:`,
    ...lineas.map((l) => `• ${fmtCant(l.cantidad, l.p.unidad)} ${l.p.nombre} — ${dinero(l.importe)}`),
    `*Total: ${dinero(ped.subtotal)}*${ped.envio ? ` + envío ${dinero(ped.envio)}` : ''}`,
    ped.modo === 'domicilio' ? `Mandadito a: ${ped.direccion_entrega}${ped.referencia ? ` (${ped.referencia})` : ''}` : 'Paso a recoger',
    `Pago: ${ped.metodo_pago}`,
    `A nombre de: ${cliente.nombre}`,
    `Pedido #${ped.id}: ${seguimiento}`,
  ].join('\n');
  const whatsapp = `https://wa.me/${telefonoWhatsApp(puesto.vendedor_tel)}?text=${encodeURIComponent(texto)}`;

  emitir(`puesto:${puesto.id}`, 'pedido:nuevo', { id: ped.id });
  return { id: ped.id, token: ped.token, total: ped.total, seguimiento, whatsapp };
}

function fmtCant(c, unidad) {
  const n = Number(c);
  return unidad === 'pieza' ? `${n} ×` : `${n} ${unidad}`;
}

/** Cambia el estado de un pedido validando rol, dueño y transición. */
export async function cambiarEstado(pedidoId, accion, usuario) {
  const t = TRANSICIONES[accion];
  if (!t) throw new HttpError(400, 'Acción no válida');
  if (t.rol !== usuario.rol) throw new HttpError(403, 'No puedes hacer esto');

  const p = await tx(async (c) => {
    const r = await c.query(
      `SELECT pe.*, pu.usuario_id AS dueno_id FROM pedidos pe JOIN puestos pu ON pu.id = pe.puesto_id
        WHERE pe.id = $1 FOR UPDATE OF pe`, [pedidoId]);
    const p = r.rows[0];
    if (!p) throw new HttpError(404, 'Pedido no encontrado');
    if (t.rol === 'vendedor' && p.dueno_id !== usuario.id) throw new HttpError(403, 'Este pedido no es de tu puesto');
    if (t.rol === 'repartidor' && p.repartidor_id !== usuario.id) throw new HttpError(403, 'Este mandadito no es tuyo');
    if (t.soloModo && p.modo !== t.soloModo) throw new HttpError(409, 'No aplica para este tipo de entrega');
    if (!t.de.includes(p.estado)) throw new HttpError(409, `El pedido está "${p.estado}"`);
    const u = await c.query('UPDATE pedidos SET estado = $2, actualizado = now() WHERE id = $1 RETURNING *', [p.id, t.a]);
    await c.query('INSERT INTO pedido_eventos (pedido_id, estado, usuario_id) VALUES ($1,$2,$3)', [p.id, t.a, usuario.id]);
    return u.rows[0];
  });
  avisarCambio(p);
  return p;
}

/** Asigna un mandadito al repartidor. Una sola consulta: si otro lo tomó antes, no regresa fila. */
export async function tomarMandadito(pedidoId, usuario) {
  const activo = await query(
    `SELECT 1 FROM pedidos WHERE repartidor_id = $1 AND estado IN ('aceptado','listo','en_camino') LIMIT 1`, [usuario.id]);
  if (activo.rowCount) throw new HttpError(409, 'Primero termina tu mandadito actual');
  const r = await query(
    `UPDATE pedidos SET repartidor_id = $1, actualizado = now()
      WHERE id = $2 AND repartidor_id IS NULL AND modo = 'domicilio' AND estado IN ('aceptado','listo')
      RETURNING *`, [usuario.id, pedidoId]);
  if (!r.rowCount) throw new HttpError(409, 'Otro repartidor ya lo tomó');
  avisarCambio(r.rows[0]);
  return r.rows[0];
}

export function avisarCambio(p) {
  const data = { id: p.id, estado: p.estado };
  emitir(`puesto:${p.puesto_id}`, 'pedido:estado', data);
  emitir(`pedido:${p.token}`, 'pedido:estado', data);
  if (p.modo === 'domicilio') emitir('repartidores', 'mandaditos:cambio', data);
}

/** Pedido con sus renglones, cliente y repartidor (para paneles). */
export async function detallePedidos(where, params) {
  const { rows } = await query(
    `SELECT pe.*, c.nombre AS cliente_nombre, c.telefono AS cliente_tel,
            pu.nombre AS puesto_nombre, pu.slug AS puesto_slug, pu.lat AS puesto_lat, pu.lng AS puesto_lng,
            pu.direccion AS puesto_direccion, r.nombre AS repartidor_nombre,
            COALESCE((SELECT json_agg(json_build_object('nombre', i.nombre, 'cantidad', i.cantidad,
                       'unidad', i.unidad, 'precio', i.precio, 'importe', i.importe) ORDER BY i.id)
                      FROM pedido_items i WHERE i.pedido_id = pe.id), '[]') AS items
       FROM pedidos pe
       JOIN clientes c ON c.id = pe.cliente_id
       JOIN puestos pu ON pu.id = pe.puesto_id
       LEFT JOIN usuarios r ON r.id = pe.repartidor_id
      WHERE ${where}
      ORDER BY pe.id DESC`, params);
  return rows;
}
