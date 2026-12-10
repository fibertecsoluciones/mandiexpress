import { query, tx } from '../db.js';
import { HttpError } from '../util.js';
import { emitir } from '../sockets.js';

/**
 * Saldo Mandi del repartidor (prepago).
 * - Recibe un bono de bienvenida al darlo de alta.
 * - Recarga por transferencia a la cuenta de Mandi; el admin la confirma con un toque.
 * - Al entregar un pedido se descuenta la cuota de servicio de ese pedido.
 * - Puede tomar mandaditos mientras su saldo, después de la cuota, no baje de SALDO_MINIMO.
 */
const num = (v, def) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? def : Number(v));
export const reglasSaldo = () => ({
  bono: num(process.env.BONO_BIENVENIDA, 100),
  minimo: num(process.env.SALDO_MINIMO, -20),
  datosRecarga: (process.env.RECARGA_DATOS || '').replace(/\\n/g, '\n'),   // en Railway se escribe \n para saltar de línea
});

export async function saldoDe(repartidorId, c = { query }) {
  const r = await c.query(
    `SELECT COALESCE(SUM(monto) FILTER (WHERE estado = 'aplicado'), 0) AS saldo,
            COALESCE(SUM(monto) FILTER (WHERE estado = 'pendiente'), 0) AS pendiente
       FROM movimientos_saldo WHERE repartidor_id = $1`, [repartidorId]);
  return { saldo: Number(r.rows[0].saldo), pendiente: Number(r.rows[0].pendiente) };
}

export async function darBono(repartidorId, c = { query }) {
  const { bono } = reglasSaldo();
  if (bono <= 0) return;
  await c.query(`INSERT INTO movimientos_saldo (repartidor_id, tipo, monto, nota) VALUES ($1,'bono',$2,'Bono de bienvenida')`, [repartidorId, bono]);
}

/** Lanza un error si con este mandadito el saldo bajaría del mínimo. */
export async function revisarSaldoParaTomar(repartidorId, cuota, c = { query }) {
  const { minimo } = reglasSaldo();
  const { saldo } = await saldoDe(repartidorId, c);
  if (saldo - cuota < minimo) {
    throw new HttpError(402, `Tu saldo Mandi es de $${saldo.toFixed(0)}. Recarga para seguir tomando mandaditos.`);
  }
}

/** Descuenta la cuota del pedido al entregarlo (una sola vez por pedido). Va dentro de la transacción del cambio de estado. */
export async function cobrarCuota(c, pedido) {
  const cuota = Number(pedido.servicio || 0);
  if (!pedido.repartidor_id || cuota <= 0) return;
  await c.query(
    `INSERT INTO movimientos_saldo (repartidor_id, tipo, monto, pedido_id, nota)
     VALUES ($1,'cuota',$2,$3,$4) ON CONFLICT DO NOTHING`,
    [pedido.repartidor_id, -cuota, pedido.id, `Cuota del pedido #${pedido.id}`]);
}

export async function movimientos(repartidorId, limite = 20) {
  const { rows } = await query(
    `SELECT id, tipo, monto, estado, pedido_id, referencia, nota, creado
       FROM movimientos_saldo WHERE repartidor_id = $1 ORDER BY id DESC LIMIT $2`, [repartidorId, limite]);
  return rows;
}

/** El repartidor avisa que ya transfirió. Queda pendiente hasta que el admin la confirme. */
export async function solicitarRecarga(repartidorId, monto, referencia) {
  const ya = await query(`SELECT COUNT(*)::int AS n FROM movimientos_saldo WHERE repartidor_id = $1 AND tipo = 'recarga' AND estado = 'pendiente'`, [repartidorId]);
  if (ya.rows[0].n >= 3) throw new HttpError(409, 'Ya tienes recargas esperando confirmación. Espera a que las revisen.');
  const m = (await query(
    `INSERT INTO movimientos_saldo (repartidor_id, tipo, monto, estado, referencia, nota)
     VALUES ($1,'recarga',$2,'pendiente',$3,'Recarga por transferencia') RETURNING *`,
    [repartidorId, monto, referencia || null])).rows[0];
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
  emitir(`usuario:${m.repartidor_id}`, 'saldo:cambio', { id: m.id, estado: m.estado });
  return m;
}

/** Ajuste manual del admin (devolución, corrección). */
export async function ajustarSaldo(repartidorId, monto, nota, adminId) {
  const m = (await query(
    `INSERT INTO movimientos_saldo (repartidor_id, tipo, monto, nota, resuelto_por, resuelto)
     VALUES ($1,'ajuste',$2,$3,$4,now()) RETURNING *`, [repartidorId, monto, nota, adminId])).rows[0];
  emitir(`usuario:${repartidorId}`, 'saldo:cambio', { id: m.id });
  return m;
}
