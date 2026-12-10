import { query, tx } from '../db.js';
import { HttpError, normalizarTelefono, token, telefonoWhatsApp, dinero } from '../util.js';
import { emitir } from '../sockets.js';
import { randomInt } from 'node:crypto';
import { calcularEnvio, cuotaServicio } from '../envio.js';
import { cobrarCuota, revisarSaldoParaTomar, alcanza } from './saldo.js';

/** Cuota de Mandi por pedido a domicilio. Va incluida en el envío; se descuenta del saldo de quien entrega. */
export { cuotaServicio };

/** Intentos de código de entrega antes de bloquear (luego solo el admin puede marcarlo entregado). */
const MAX_INTENTOS = 5;
const nuevoCodigo = () => String(randomInt(0, 10000)).padStart(4, '0');
export const aceptaTransferencia = (p) => !!(p.pago_cuenta && p.pago_titular);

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
    if (d.metodo_pago === 'transferencia' && !aceptaTransferencia(puesto)) throw new HttpError(409, 'Este puesto todavía no recibe transferencias. Elige efectivo.');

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
    // Envío por distancia, calculado aquí con la ubicación del puesto y del cliente
    const env = d.modo === 'domicilio' ? calcularEnvio(puesto, d.cliente) : { envio: 0, km: null, repartidor: null };
    // Si el puesto entrega con su propio mandadito y fijó su precio, se usa ese
    const envio = d.modo === 'domicilio' && puesto.envio_propio != null && await entregaPropia(c, puesto.id) ? Number(puesto.envio_propio) : env.envio;
    // La cuota de Mandi va DENTRO del envío: el cliente no la ve aparte ni la paga de más
    const servicio = d.modo === 'domicilio' ? Math.min(cuotaServicio(), envio) : 0;

    const tel = normalizarTelefono(d.cliente.telefono);
    const cli = await c.query(
      `INSERT INTO clientes (nombre, telefono, direccion, referencia, lat, lng, token_acceso) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (telefono) DO UPDATE SET nombre = EXCLUDED.nombre,
         direccion = COALESCE(EXCLUDED.direccion, clientes.direccion),
         referencia = COALESCE(EXCLUDED.referencia, clientes.referencia),
         lat = COALESCE(EXCLUDED.lat, clientes.lat), lng = COALESCE(EXCLUDED.lng, clientes.lng),
         token_acceso = COALESCE(clientes.token_acceso, EXCLUDED.token_acceso)
       RETURNING id, token_acceso`,
      [d.cliente.nombre, tel, d.cliente.direccion || null, d.cliente.referencia || null, d.cliente.lat ?? null, d.cliente.lng ?? null, token()]);

    const ins = await c.query(
      `INSERT INTO pedidos (puesto_id, cliente_id, modo, metodo_pago, subtotal, envio, total,
                            direccion_entrega, referencia, lat, lng, notas, token, envio_km, pago_repartidor, servicio, codigo_entrega)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
      [puesto.id, cli.rows[0].id, d.modo, d.metodo_pago, subtotal, envio, subtotal + envio,
       d.modo === 'domicilio' ? d.cliente.direccion : null, d.cliente.referencia || null,
       d.modo === 'domicilio' ? d.cliente.lat ?? null : null, d.modo === 'domicilio' ? d.cliente.lng ?? null : null,
       d.notas || null, token(), env.km, d.modo === 'domicilio' ? envio - servicio : null, servicio,
       d.modo === 'domicilio' ? nuevoCodigo() : null]);
    const ped = ins.rows[0];
    for (const l of lineas) {
      await c.query(
        `INSERT INTO pedido_items (pedido_id, producto_id, nombre, precio, unidad, cantidad, importe)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`, [ped.id, l.p.id, l.p.nombre, l.p.precio, l.p.unidad, l.cantidad, l.importe]);
    }
    await c.query('INSERT INTO pedido_eventos (pedido_id, estado) VALUES ($1, $2)', [ped.id, 'enviado']);
    return { ped, puesto, lineas, cliente: { nombre: d.cliente.nombre, telefono: tel, acceso: cli.rows[0].token_acceso } };
  });

  const { ped, puesto, lineas, cliente } = pedido;
  const base = (process.env.BASE_URL || '').replace(/\/$/, '');
  const seguimiento = `${base}/p/${ped.token}`;
  const texto = [
    `Hola ${puesto.vendedor_nombre}, quiero hacer un pedido por Mandi Express:`,
    ...lineas.map((l) => `• ${fmtCant(l.cantidad, l.p.unidad)} ${l.p.nombre} — ${dinero(l.importe)}`),
    `*Productos: ${dinero(ped.subtotal)}*${ped.envio ? ` + envío ${dinero(ped.envio)}` : ''}`,
    ped.modo === 'domicilio' ? `Mandadito a: ${ped.direccion_entrega}${ped.referencia ? ` (${ped.referencia})` : ''}` : 'Paso a recoger',
    ped.metodo_pago === 'transferencia' ? `Pago: te transfiero ${dinero(ped.subtotal)} de los productos` : 'Pago: efectivo',
    `A nombre de: ${cliente.nombre}`,
    `Pedido #${ped.id}: ${seguimiento}`,
  ].join('\n');
  const whatsapp = `https://wa.me/${telefonoWhatsApp(puesto.vendedor_tel)}?text=${encodeURIComponent(texto)}`;

  emitir(`puesto:${puesto.id}`, 'pedido:nuevo', { id: ped.id });
  return {
    id: ped.id, token: ped.token, total: ped.total, subtotal: ped.subtotal, envio: ped.envio, codigo: ped.codigo_entrega, seguimiento, whatsapp,
    acceso: cliente.acceso ? `${base}/a/${cliente.acceso}` : null,
    transferencia: ped.metodo_pago === 'transferencia' ? datosTransferencia(puesto) : null,
  };
}

/** Lo que el cliente necesita para transferirle al puesto. */
export function datosTransferencia(p) {
  return aceptaTransferencia(p) ? { banco: p.pago_banco || null, cuenta: p.pago_cuenta, titular: p.pago_titular } : null;
}

function fmtCant(c, unidad) {
  const n = Number(c);
  return unidad === 'pieza' ? `${n} ×` : `${n} ${unidad}`;
}

/** Cambia el estado de un pedido validando rol, dueño y transición. */
export async function cambiarEstado(pedidoId, accion, usuario, extra = {}) {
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
    const sale = accion === 'listo' || (accion === 'entregado' && p.modo === 'recoger');
    if (sale && p.metodo_pago === 'transferencia' && !p.pago_confirmado) {
      throw new HttpError(409, 'Primero confirma que te llegó la transferencia');
    }
    if (accion === 'entregar' && p.codigo_entrega) {
      // El cliente da el código al recibir: así nadie marca "entregado" sin haber llegado
      if (p.codigo_intentos >= MAX_INTENTOS) {
        return { error: new HttpError(423, 'Ya no puedes intentar más. Llama al cliente o a Mandi para cerrar este pedido.') };
      }
      const dado = String(extra.codigo ?? '').replace(/\D/g, '');
      if (!dado) return { error: new HttpError(400, 'Pide al cliente su código de entrega') };
      if (dado !== p.codigo_entrega) {
        const n = (await c.query('UPDATE pedidos SET codigo_intentos = codigo_intentos + 1 WHERE id = $1 RETURNING codigo_intentos', [p.id])).rows[0].codigo_intentos;
        const quedan = MAX_INTENTOS - n;
        return { error: new HttpError(400, quedan > 0 ? `Código incorrecto. Te quedan ${quedan} intento${quedan === 1 ? '' : 's'}.`
          : 'Código incorrecto. Ya no puedes intentar más: llama al cliente o a Mandi.') };
      }
    }
    const u = await c.query('UPDATE pedidos SET estado = $2, actualizado = now() WHERE id = $1 RETURNING *', [p.id, t.a]);
    if (accion === 'aceptar' && p.modo === 'domicilio' && await entregaPropia(c, p.puesto_id)) {
      // Primero solo para su mandadito; se suelta a todos al vencer (o nunca, si el puesto no puso tiempo)
      const ex = await c.query(
        `UPDATE pedidos pe SET exclusivo_hasta = CASE WHEN pu.soltar_min IS NULL THEN 'infinity'::timestamptz
                                                   ELSE now() + make_interval(mins => pu.soltar_min) END
           FROM puestos pu WHERE pe.id = $1 AND pu.id = pe.puesto_id RETURNING pe.*`, [p.id]);
      u.rows[0] = ex.rows[0];
    }
    if (accion === 'entregar') await cobrarCuota(c, u.rows[0]);
    await c.query('INSERT INTO pedido_eventos (pedido_id, estado, usuario_id) VALUES ($1,$2,$3)', [p.id, t.a, usuario.id]);
    return u.rows[0];
  });
  if (p.error) throw p.error;   // el intento fallido ya quedó guardado
  avisarCambio(p);
  return p;
}

/** El admin cierra un pedido a domicilio sin código (el cliente no contestó, se le olvidó, se bloqueó). */
export async function entregarSinCodigo(pedidoId, admin) {
  const p = await tx(async (c) => {
    const r = await c.query(
      `UPDATE pedidos SET estado = 'entregado', actualizado = now()
        WHERE id = $1 AND modo = 'domicilio' AND estado = 'en_camino' RETURNING *`, [pedidoId]);
    if (!r.rowCount) throw new HttpError(409, 'Solo se puede cerrar un mandadito que va en camino');
    await cobrarCuota(c, r.rows[0]);
    await c.query('INSERT INTO pedido_eventos (pedido_id, estado, usuario_id) VALUES ($1,$2,$3)', [pedidoId, 'entregado', admin.id]);
    return r.rows[0];
  });
  avisarCambio(p);
  return p;
}

/** Asigna un mandadito al repartidor. Una sola consulta: si otro lo tomó antes, no regresa fila. */
export async function tomarMandadito(pedidoId, usuario) {
  const activo = await query(
    `SELECT 1 FROM pedidos WHERE repartidor_id = $1 AND estado IN ('aceptado','listo','en_camino') LIMIT 1`, [usuario.id]);
  if (activo.rowCount) throw new HttpError(409, 'Primero termina tu mandadito actual');
  const pe = (await query('SELECT servicio, puesto_id FROM pedidos WHERE id = $1', [pedidoId])).rows[0];
  if (!pe) throw new HttpError(404, 'Ese mandadito ya no existe');
  await revisarSaldoParaTomar(usuario.id, pe);
  const r = await query(
    `UPDATE pedidos pe SET repartidor_id = $1, actualizado = now(),
            -- El mandadito del puesto se queda con todo el envío (la cuota la paga el puesto); el de Mandi, envío − cuota
            pago_repartidor = pe.envio - CASE WHEN (SELECT puesto_id FROM usuarios WHERE id = $1) IS NOT NULL THEN 0 ELSE pe.servicio END
      WHERE pe.id = $2 AND pe.repartidor_id IS NULL AND pe.modo = 'domicilio' AND pe.estado IN ('aceptado','listo')
        AND (${visibleParaRepartidor('$1')})
      RETURNING pe.*`, [usuario.id, pedidoId]);
  if (!r.rowCount) {
    const ex = await query(`SELECT 1 FROM pedidos WHERE id = $1 AND repartidor_id IS NULL AND exclusivo_hasta > now()`, [pedidoId]);
    const mio = await query(`SELECT 1 FROM usuarios WHERE id = $1 AND puesto_id IS NOT NULL`, [usuario.id]);
    throw new HttpError(409, ex.rowCount ? 'Ese mandadito es para el repartidor del puesto'
      : mio.rowCount ? 'Solo puedes tomar los pedidos de tu puesto' : 'Otro repartidor ya lo tomó');
  }
  avisarCambio(r.rows[0]);
  return r.rows[0];
}

/** ¿El puesto tiene al menos un mandadito propio activo y aprobado? */
export async function tieneMandaditoPropio(c, puestoId) {
  const r = await c.query(`SELECT 1 FROM usuarios WHERE puesto_id = $1 AND rol = 'repartidor' AND activo AND estado = 'aprobado' LIMIT 1`, [puestoId]);
  return r.rowCount > 0;
}

/**
 * ¿Este puesto entrega con su propio mandadito? Necesita tener uno y saldo para pagar la cuota.
 * Sin saldo, sus pedidos se van con los repartidores de Mandi (el cliente siempre recibe su pedido).
 */
export async function entregaPropia(c, puestoId) {
  return (await tieneMandaditoPropio(c, puestoId)) && alcanza({ puesto_id: puestoId }, cuotaServicio(), c);
}

/**
 * Condición SQL (sobre "pe") para que un repartidor vea o tome un mandadito:
 * - el mandadito de un puesto solo ve los pedidos de su puesto;
 * - un repartidor de Mandi ve los que no están reservados para el mandadito del puesto.
 */
export const visibleParaRepartidor = (param) =>
  `CASE WHEN (SELECT puesto_id FROM usuarios WHERE id = ${param}) IS NOT NULL
        THEN pe.puesto_id = (SELECT puesto_id FROM usuarios WHERE id = ${param})
        ELSE pe.exclusivo_hasta IS NULL OR pe.exclusivo_hasta <= now() END`;

/** El puesto suelta el pedido a todos los repartidores de Mandi (su mandadito no puede). */
export async function soltarPedido(pedidoId, usuario) {
  const r = await query(
    `UPDATE pedidos pe SET exclusivo_hasta = now(), actualizado = now()
       FROM puestos pu
      WHERE pe.id = $1 AND pu.id = pe.puesto_id AND pu.usuario_id = $2
        AND pe.repartidor_id IS NULL AND pe.exclusivo_hasta > now() AND pe.estado IN ('aceptado','listo')
      RETURNING pe.*`, [pedidoId, usuario.id]);
  if (!r.rowCount) throw new HttpError(409, 'Ese pedido ya no se puede soltar');
  const p = r.rows[0];
  emitir('repartidores', 'mandaditos:cambio', { id: p.id });
  emitir(`puesto:${p.puesto_id}`, 'pedido:estado', { id: p.id, estado: p.estado });
  return p;
}

/** Cada 30 s avisa a los repartidores de los pedidos cuya exclusividad acaba de vencer. */
export function vigilarExclusivos() {
  const t = setInterval(async () => {
    try {
      const { rows } = await query(
        `SELECT id, puesto_id FROM pedidos
          WHERE repartidor_id IS NULL AND estado IN ('aceptado','listo')
            AND exclusivo_hasta <= now() AND exclusivo_hasta > now() - interval '31 seconds'`);
      for (const p of rows) { emitir('repartidores', 'mandaditos:cambio', { id: p.id }); emitir(`puesto:${p.puesto_id}`, 'pedido:estado', { id: p.id }); }
    } catch { /* se reintenta en la siguiente vuelta */ }
  }, 30000);
  t.unref();
}

/** El puesto confirma que le llegó la transferencia del cliente. */
export async function confirmarPago(pedidoId, usuario) {
  const r = await query(
    `UPDATE pedidos pe SET pago_confirmado = true, actualizado = now()
       FROM puestos pu
      WHERE pe.id = $1 AND pu.id = pe.puesto_id AND pu.usuario_id = $2
        AND pe.metodo_pago = 'transferencia' AND pe.estado NOT IN ('cancelado','entregado')
      RETURNING pe.*`, [pedidoId, usuario.id]);
  if (!r.rowCount) throw new HttpError(409, 'No se pudo confirmar el pago de ese pedido');
  const p = r.rows[0];
  emitir(`puesto:${p.puesto_id}`, 'pedido:estado', { id: p.id, estado: p.estado });
  emitir(`pedido:${p.token}`, 'pedido:pago', { id: p.id });
  if (p.modo === 'domicilio') emitir('repartidores', 'mandaditos:cambio', { id: p.id });
  return p;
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
    `SELECT pe.*, (pe.repartidor_id IS NULL AND pe.exclusivo_hasta > now()) AS exclusivo,
            CASE WHEN pe.exclusivo_hasta > now() AND pe.exclusivo_hasta < 'infinity' THEN pe.exclusivo_hasta END AS se_suelta,
            c.nombre AS cliente_nombre, c.telefono AS cliente_tel,
            pu.nombre AS puesto_nombre, pu.slug AS puesto_slug, pu.lat AS puesto_lat, pu.lng AS puesto_lng,
            pu.direccion AS puesto_direccion, r.nombre AS repartidor_nombre,
            pu.pago_banco, pu.pago_cuenta, pu.pago_titular,
            COALESCE((SELECT json_agg(json_build_object('nombre', i.nombre, 'cantidad', i.cantidad,
                       'unidad', i.unidad, 'precio', i.precio, 'importe', i.importe) ORDER BY i.id)
                      FROM pedido_items i WHERE i.pedido_id = pe.id), '[]') AS items
       FROM pedidos pe
       JOIN clientes c ON c.id = pe.cliente_id
       JOIN puestos pu ON pu.id = pe.puesto_id
       LEFT JOIN usuarios r ON r.id = pe.repartidor_id
      WHERE ${where}
      ORDER BY pe.id DESC`, params);
  // El código de entrega solo lo ve el cliente
  for (const r of rows) { r.pide_codigo = !!r.codigo_entrega; delete r.codigo_entrega; delete r.codigo_intentos; }
  return rows;
}
