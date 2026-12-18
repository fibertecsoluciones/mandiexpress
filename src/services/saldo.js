import { query, tx } from '../db.js';
import { HttpError } from '../util.js';
import { emitir } from '../sockets.js';
import { FUNCIONES } from '../funciones.js';
import { guardarDataUrl, borrarImagen } from './imagenes.js';

/**
 * Saldo Mandi (prepago). Hay dos tipos de cuenta:
 * - Repartidor de Mandi: paga la cuota de servicio de cada pedido que entrega.
 * - Puesto: paga la cuota de los pedidos que entrega su propio mandadito (el efectivo es del puesto).
 * Regla: la cuota se le cobra a quien se queda con el efectivo del cliente.
 *
 * Cada cuenta recibe un bono de bienvenida, recarga por transferencia (el admin la confirma con un toque)
 * y puede trabajar mientras su saldo, después de la cuota, no baje de SALDO_MINIMO.
 */
/**
 * Reglas fijas (en el código, no en variables):
 *  - Bono de bienvenida al aprobar el registro: $50.
 *  - Bono por meta: $100 al completar 10 pedidos entregados (solo cuentas que recibieron el de bienvenida).
 *  - Saldo mínimo $0: sin saldo no se trabaja.
 */
export const BONO_BIENVENIDA = 50;
export const BONO_META = 100;
export const META_ENTREGAS = 10;
export const reglasSaldo = () => ({
  bono: BONO_BIENVENIDA,
  minimo: 0,
  datosRecarga: (process.env.RECARGA_DATOS || '').replace(/\\n/g, '\n'),   // en Railway se escribe \n para saltar de línea
});

/** Cuenta: { repartidor_id } o { puesto_id }. Devuelve la columna y el id. */
function col(cuenta) {
  if (cuenta?.puesto_id) return ['puesto_id', cuenta.puesto_id];
  if (cuenta?.repartidor_id) return ['repartidor_id', cuenta.repartidor_id];
  throw new Error('Cuenta de saldo no válida');
}
const sala = (cuenta) => (cuenta.puesto_id ? `puesto:${cuenta.puesto_id}` : `usuario:${cuenta.repartidor_id}`);
export const conceptoDe = (cuenta) => (cuenta.puesto_id ? `MANDI-P${cuenta.puesto_id}` : `MANDI-${cuenta.repartidor_id}`);

export async function saldoDe(cuenta, c = { query }) {
  const [k, id] = col(cuenta);
  const r = await c.query(
    `SELECT COALESCE(SUM(monto) FILTER (WHERE estado = 'aplicado'), 0) AS saldo,
            COALESCE(SUM(monto) FILTER (WHERE estado = 'pendiente'), 0) AS pendiente
       FROM movimientos_saldo WHERE ${k} = $1`, [id]);
  return { saldo: Number(r.rows[0].saldo), pendiente: Number(r.rows[0].pendiente) };
}

/** ¿Le alcanza para pagar una cuota más sin bajar del mínimo? */
export async function alcanza(cuenta, cuota, c = { query }) {
  const { saldo } = await saldoDe(cuenta, c);
  return saldo - cuota >= reglasSaldo().minimo;
}

export async function darBono(cuenta, c = { query }) {
  const { bono } = reglasSaldo();
  if (bono <= 0) return;
  const [k, id] = col(cuenta);
  await c.query(`INSERT INTO movimientos_saldo (${k}, tipo, monto, nota) VALUES ($1,'bono',$2,'Bono de bienvenida')`, [id, bono]);
}

/**
 * Qué cuenta paga la cuota de un pedido que entrega este repartidor:
 * si es el mandadito del mismo puesto, paga el puesto; si no, el repartidor.
 */
export async function cuentaQuePaga(repartidorId, puestoDelPedido, c = { query }) {
  const r = await c.query('SELECT puesto_id FROM usuarios WHERE id = $1', [repartidorId]);
  const suPuesto = r.rows[0]?.puesto_id;
  return suPuesto && suPuesto === puestoDelPedido ? { puesto_id: suPuesto } : { repartidor_id: repartidorId };
}

/** Lanza un error si con este mandadito el saldo del repartidor bajaría del mínimo. */
export async function revisarSaldoParaTomar(repartidorId, pedido, c = { query }) {
  const cuenta = await cuentaQuePaga(repartidorId, pedido.puesto_id, c);
  if (cuenta.puesto_id) return;   // mandadito del propio puesto: él no paga cuota (el puesto paga la suya al recibir el pedido)
  if (await alcanza(cuenta, Number(pedido.servicio || 0), c)) return;
  const { saldo } = await saldoDe(cuenta, c);
  throw new HttpError(402, cuenta.puesto_id
    ? `El saldo Mandi del puesto es de $${saldo.toFixed(0)}. Pídele al puesto que recargue.`
    : `Tu saldo Mandi es de $${saldo.toFixed(0)}. Recarga para seguir tomando mandaditos.`);
}

/**
 * Al entregar un pedido se descuentan las cuotas de Mandi (una vez por cuenta y pedido):
 *  - la del repartidor (pedidos.servicio), si es repartidor de Mandi; el mandadito propio del puesto no paga;
 *  - la del puesto (pedidos.cuota_puesto), siempre, también en pedidos para recoger.
 * Va dentro de la transacción del cambio de estado.
 */
export async function cobrarCuota(c, pedido) {
  const rep = Number(pedido.servicio || 0);
  if (pedido.repartidor_id && rep > 0) {
    const cuenta = await cuentaQuePaga(pedido.repartidor_id, pedido.puesto_id, c);
    if (cuenta.repartidor_id) {
      await c.query(
        `INSERT INTO movimientos_saldo (repartidor_id, tipo, monto, pedido_id, nota)
         VALUES ($1,'cuota',$2,$3,$4) ON CONFLICT DO NOTHING`,
        [cuenta.repartidor_id, -rep, pedido.id, `Cuota del pedido #${pedido.id}`]);
    }
  }
  const pu = Number(pedido.cuota_puesto || 0);
  if (pu > 0 && pedido.puesto_id) {
    await c.query(
      `INSERT INTO movimientos_saldo (puesto_id, tipo, monto, pedido_id, nota)
       VALUES ($1,'cuota',$2,$3,$4) ON CONFLICT DO NOTHING`,
      [pedido.puesto_id, -pu, pedido.id, `Cuota del pedido #${pedido.id}`]);
  }
  await revisarMeta(c, pedido);
}

/** Pedidos entregados que cuentan para la meta (un viaje de varios puestos cuenta como uno para el repartidor). */
export async function entregasDe(cuenta, c = { query }) {
  const r = cuenta.puesto_id
    ? await c.query(`SELECT COUNT(*)::int AS n FROM pedidos WHERE puesto_id = $1 AND estado = 'entregado'`, [cuenta.puesto_id])
    : await c.query(`SELECT COUNT(DISTINCT COALESCE(grupo_id, id))::int AS n FROM pedidos WHERE repartidor_id = $1 AND estado = 'entregado'`, [cuenta.repartidor_id]);
  return r.rows[0].n;
}
/** La INE se pide al penúltimo viaje del bono: la tarjeta aparece con 8 entregas y,
 *  para el repartidor, el viaje 10 (el del bono de $100) ya requiere estar verificado. */
export const INE_AVISO = META_ENTREGAS - 2, INE_BLOQUEO = META_ENTREGAS - 1;
/** La meta aplica a quien recibió el bono de bienvenida (puestos y repartidores de Mandi aprobados). */
async function aplicaMeta(cuenta, c = { query }) {
  const [k, id] = col(cuenta);
  const r = await c.query(
    `SELECT EXISTS (SELECT 1 FROM movimientos_saldo WHERE ${k} = $1 AND tipo = 'bono') AS bono,
            EXISTS (SELECT 1 FROM movimientos_saldo WHERE ${k} = $1 AND tipo = 'meta') AS cobrado`, [id]);
  return r.rows[0];
}
/** Al entregar: si el puesto o el repartidor llegó a la meta, recibe el bono una sola vez. */
async function revisarMeta(c, pedido) {
  const cuentas = [];
  if (pedido.puesto_id) cuentas.push({ puesto_id: pedido.puesto_id });
  if (pedido.repartidor_id) {
    const u = (await c.query('SELECT puesto_id FROM usuarios WHERE id = $1', [pedido.repartidor_id])).rows[0];
    if (u && !u.puesto_id) cuentas.push({ repartidor_id: pedido.repartidor_id });
  }
  for (const cuenta of cuentas) {
    const a = await aplicaMeta(cuenta, c);
    if (!a.bono || a.cobrado) continue;
    if (await entregasDe(cuenta, c) < META_ENTREGAS) continue;
    const [k, id] = col(cuenta);
    const r = await c.query(
      `INSERT INTO movimientos_saldo (${k}, tipo, monto, nota) VALUES ($1,'meta',$2,$3) ON CONFLICT DO NOTHING RETURNING id`,
      [id, BONO_META, `Bono por completar ${META_ENTREGAS} pedidos`]);
    // Se avisa cuando ya se guardó el cambio de estado
    if (r.rowCount) setTimeout(() => emitir(sala(cuenta), 'saldo:cambio', { meta: BONO_META }), 400);
  }
}

/** Puestos cuyo saldo ya no alcanza para la cuota de un pedido más (no pueden recibir pedidos hasta recargar). */
export async function puestosSinSaldo(ids, cuota) {
  if (!ids.length) return new Set();
  const { minimo } = reglasSaldo();
  const { rows } = await query(
    `SELECT p.id FROM unnest($1::int[]) AS p(id)
      WHERE COALESCE((SELECT SUM(monto) FROM movimientos_saldo m WHERE m.puesto_id = p.id AND m.estado = 'aplicado'), 0) - $2 < $3`,
    [ids, cuota, minimo]);
  return new Set(rows.map((r) => r.id));
}

export async function movimientos(cuenta, limite = 20) {
  const [k, id] = col(cuenta);
  const { rows } = await query(
    `SELECT id, tipo, monto, estado, pedido_id, referencia, nota, creado
       FROM movimientos_saldo WHERE ${k} = $1 ORDER BY id DESC LIMIT $2`, [id, limite]);
  return rows;
}

/** Todo lo que necesita una pantalla de saldo: saldo, movimientos y cómo recargar. */
export async function estadoDeCuenta(cuenta) {
  const { saldo, pendiente } = await saldoDe(cuenta);
  const { minimo, datosRecarga } = reglasSaldo();
  const a = await aplicaMeta(cuenta);
  const meta = a.bono ? { monto: BONO_META, entregas: META_ENTREGAS, llevas: Math.min(META_ENTREGAS, await entregasDe(cuenta)), cobrado: a.cobrado } : null;
  return { saldo, pendiente, minimo, datosRecarga, concepto: conceptoDe(cuenta), meta, piloto: await enBono(cuenta), movimientos: await movimientos(cuenta) };
}

/** Avisa que ya transfirió. Queda pendiente hasta que el admin la confirme. */
export async function solicitarRecarga(cuenta, monto, referencia, comprobante) {
  const [k, id] = col(cuenta);
  const ya = await query(`SELECT COUNT(*)::int AS n FROM movimientos_saldo WHERE ${k} = $1 AND tipo = 'recarga' AND estado = 'pendiente'`, [id]);
  if (ya.rows[0].n >= 3) throw new HttpError(409, 'Ya tienes recargas esperando confirmación. Espera a que las revisen.');
  const fotoId = await guardarDataUrl(comprobante);   // foto del comprobante: obligatoria
  const m = (await query(
    `INSERT INTO movimientos_saldo (${k}, tipo, monto, estado, referencia, nota, comprobante_id)
     VALUES ($1,'recarga',$2,'pendiente',$3,'Recarga por transferencia',$4) RETURNING *`,
    [id, monto, referencia || null, fotoId]).catch(async (e) => { await borrarImagen(fotoId); throw e; })).rows[0];
  emitir('admin', 'saldo:recarga', { id: m.id });
  return m;
}

/** El admin confirma o rechaza una recarga pendiente. */
export async function resolverRecarga(id, aprobar, adminId) {
  const m = await tx(async (c) => {
    const r = await c.query(
      `UPDATE movimientos_saldo SET estado = $2, resuelto_por = $3, resuelto = now()
        WHERE id = $1 AND tipo = 'recarga' AND estado = 'pendiente' RETURNING *`,
      [id, aprobar ? 'aplicado' : 'rechazado', adminId]);
    if (!r.rowCount) throw new HttpError(409, 'Esa recarga ya fue revisada');
    return r.rows[0];
  });
  emitir(sala(m), 'saldo:cambio', { id: m.id, estado: m.estado });
  return m;
}

/** Ajuste manual del admin (devolución, corrección). */
export async function ajustarSaldo(cuenta, monto, nota, adminId) {
  const [k, id] = col(cuenta);
  const m = (await query(
    `INSERT INTO movimientos_saldo (${k}, tipo, monto, nota, resuelto_por, resuelto)
     VALUES ($1,'ajuste',$2,$3,$4,now()) RETURNING *`, [id, monto, nota, adminId])).rows[0];
  emitir(sala(cuenta), 'saldo:cambio', { id: m.id });
  return m;
}

/**
 * Etapa del bono (piloto): mientras la cuenta nunca ha recargado, no ve su saldo ni la cuota;
 * cuando se le acaba le aparece "recarga" (el frontend lo decide con el saldo). Desde su primera
 * recarga confirmada ve su saldo siempre.
 */
export async function enBono(cuenta, c = { query }) {
  if (!FUNCIONES.piloto) return false;
  const [k, id] = col(cuenta);
  const r = await c.query(`SELECT 1 FROM movimientos_saldo WHERE ${k} = $1 AND tipo = 'recarga' AND estado = 'aplicado' LIMIT 1`, [id]);
  return r.rowCount === 0;
}

/** Comprobantes de recargas ya revisadas hace más de 30 días: se borran (la recarga queda registrada). */
export async function limpiarComprobantes() {
  await query(
    `DELETE FROM imagenes WHERE id IN (SELECT comprobante_id FROM movimientos_saldo
       WHERE comprobante_id IS NOT NULL AND estado <> 'pendiente' AND resuelto < now() - interval '30 days')`).catch(() => {});
}
