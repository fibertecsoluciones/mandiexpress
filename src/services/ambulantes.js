/**
 * "¿Dónde anda el elotero?": vendedores ambulantes que comparten su ruta, y clientes que los llaman a su calle.
 * No hay repartidor: el vendedor llega. Mandi cobra una cuota chica (AMBULANTE_CUOTA) del saldo del puesto
 * cuando el vendedor acepta ir ("Voy").
 */
import { query, tx } from '../db.js';
import { HttpError, normalizarTelefono, token } from '../util.js';
import { emitir } from '../sockets.js';
import { alcanza } from './saldo.js';

/** Minutos sin señal para dejar de mostrar al vendedor en el mapa. */
export const VIGENCIA_MIN = 5;
export const cuotaAmbulante = () => { const n = Number(process.env.AMBULANTE_CUOTA ?? 2); return Number.isFinite(n) && n >= 0 ? n : 2; };
// Se publica con 4 decimales (~10 m): suficiente para encontrarlo, sin ser exacto al centímetro
const redondo = (v) => Math.round(Number(v) * 1e4) / 1e4;

/** Vendedores en ruta ahora mismo, con lo que traen. */
export async function ambulantesActivos() {
  const { rows } = await query(
    `SELECT p.id, p.nombre, p.slug, p.color, p.categoria, u.lat, u.lng, u.actualizado,
            COALESCE((SELECT json_agg(json_build_object('nombre', x.nombre, 'precio', x.precio, 'unidad', x.unidad) ORDER BY x.orden, x.id)
                      FROM productos x WHERE x.puesto_id = p.id AND x.activo AND x.disponible), '[]') AS productos,
            (SELECT json_build_object('promedio', ROUND(AVG(k.estrellas_puesto)::numeric, 1), 'n', COUNT(k.estrellas_puesto))
               FROM calificaciones k WHERE k.puesto_id = p.id) AS calif
       FROM ubicaciones_puesto u JOIN puestos p ON p.id = u.puesto_id
      WHERE u.activo AND u.actualizado > now() - make_interval(mins => $1) AND p.activo AND p.ambulante
        AND (p.pausado_hasta IS NULL OR p.pausado_hasta <= now())`, [VIGENCIA_MIN]);
  return rows.map((r) => ({ ...r, lat: redondo(r.lat), lng: redondo(r.lng) }));
}

/** El vendedor manda su posición mientras anda vendiendo. */
export async function moverAmbulante(puestoId, lat, lng) {
  await query(
    `INSERT INTO ubicaciones_puesto (puesto_id, lat, lng, activo, actualizado) VALUES ($1,$2,$3,true,now())
     ON CONFLICT (puesto_id) DO UPDATE SET lat = EXCLUDED.lat, lng = EXCLUDED.lng, activo = true, actualizado = now()`, [puestoId, lat, lng]);
  emitir('hoy', 'ambulante:pos', { id: puestoId, lat: redondo(lat), lng: redondo(lng) });
}

export async function terminarRuta(puestoId) {
  await query('UPDATE ubicaciones_puesto SET activo = false WHERE puesto_id = $1', [puestoId]);
  emitir('hoy', 'ambulante:fin', { id: puestoId });
}

/** El cliente pide que el vendedor pase por su calle. */
export async function llamar(slug, d) {
  const r = await tx(async (c) => {
    const p = (await c.query(
      `SELECT p.id, p.nombre FROM puestos p JOIN ubicaciones_puesto u ON u.puesto_id = p.id
        WHERE p.slug = $1 AND p.activo AND p.ambulante AND u.activo AND u.actualizado > now() - make_interval(mins => $2)`,
      [slug, VIGENCIA_MIN])).rows[0];
    if (!p) throw new HttpError(409, 'Este vendedor ya no anda en ruta. Intenta más tarde.');
    const tel = normalizarTelefono(d.cliente.telefono);
    const prev = (await c.query('SELECT id, bloqueado FROM clientes WHERE telefono = $1', [tel])).rows[0];
    if (prev?.bloqueado) throw new HttpError(403, 'Tu número está pausado. Si fue un error, escríbenos por WhatsApp.');
    const cli = (await c.query(
      `INSERT INTO clientes (nombre, telefono, direccion, referencia, lat, lng) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (telefono) DO UPDATE SET nombre = EXCLUDED.nombre, direccion = COALESCE(EXCLUDED.direccion, clientes.direccion),
         lat = COALESCE(EXCLUDED.lat, clientes.lat), lng = COALESCE(EXCLUDED.lng, clientes.lng) RETURNING id`,
      [d.cliente.nombre, tel, d.cliente.direccion, d.cliente.referencia || null, d.cliente.lat ?? null, d.cliente.lng ?? null])).rows[0];
    const ya = await c.query(`SELECT token FROM llamados WHERE puesto_id = $1 AND cliente_id = $2 AND estado IN ('pendiente','voy')`, [p.id, cli.id]);
    if (ya.rowCount) return { token: ya.rows[0].token, puesto: p, repetido: true };
    const l = (await c.query(
      `INSERT INTO llamados (puesto_id, cliente_id, token, direccion, referencia, nota, lat, lng)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING token`,
      [p.id, cli.id, token(), d.cliente.direccion, d.cliente.referencia || null, d.nota || null, d.cliente.lat ?? null, d.cliente.lng ?? null])).rows[0];
    return { token: l.token, puesto: p };
  });
  if (!r.repetido) emitir(`puesto:${r.puesto.id}`, 'llamado:nuevo', { token: r.token });
  return { token: r.token, repetido: !!r.repetido };
}

/** El vendedor responde: "voy" (se cobra la cuota), "atendido" o "no_puedo". */
export async function responderLlamado(puestoId, id, accion) {
  const DE = { voy: ['pendiente'], atendido: ['pendiente', 'voy'], no_puedo: ['pendiente', 'voy'] };
  const l = await tx(async (c) => {
    const x = (await c.query('SELECT * FROM llamados WHERE id = $1 AND puesto_id = $2 FOR UPDATE', [id, puestoId])).rows[0];
    if (!x) throw new HttpError(404, 'Ese llamado no es tuyo');
    if (!DE[accion].includes(x.estado)) throw new HttpError(409, 'Ese llamado ya se atendió o se canceló');
    if (accion === 'voy') {
      const cuota = cuotaAmbulante();
      if (cuota > 0) {
        if (!(await alcanza({ puesto_id: puestoId }, cuota, c))) throw new HttpError(402, 'Recarga tu saldo Mandi para atender llamados');
        await c.query(`INSERT INTO movimientos_saldo (puesto_id, tipo, monto, nota) VALUES ($1,'cuota',$2,$3)`,
          [puestoId, -cuota, `Llamado a domicilio #${x.id}`]);
      }
    }
    return (await c.query('UPDATE llamados SET estado = $2, actualizado = now() WHERE id = $1 RETURNING *', [id, accion])).rows[0];
  });
  emitir(`llamado:${l.token}`, 'llamado:estado', { estado: l.estado });
  return l;
}

export async function llamadosDelPuesto(puestoId) {
  return (await query(
    `SELECT l.id, l.estado, l.direccion, l.referencia, l.nota, l.lat, l.lng, l.creado, c.nombre AS cliente, c.telefono
       FROM llamados l JOIN clientes c ON c.id = l.cliente_id
      WHERE l.puesto_id = $1 AND (l.estado IN ('pendiente','voy') OR l.actualizado > now() - interval '3 hours')
      ORDER BY (l.estado IN ('pendiente','voy')) DESC, l.id DESC LIMIT 40`, [puestoId])).rows;
}

/** Lo que ve el cliente en su link /l/<token>. */
export async function llamadoDeToken(t) {
  const l = (await query(
    `SELECT l.id, l.estado, l.direccion, l.lat, l.lng, l.creado, p.id AS puesto_id, p.nombre AS puesto, p.slug, p.color,
            CASE WHEN u.activo AND u.actualizado > now() - make_interval(mins => $2) THEN json_build_object('lat', u.lat, 'lng', u.lng, 'actualizado', u.actualizado) END AS vendedor
       FROM llamados l JOIN puestos p ON p.id = l.puesto_id LEFT JOIN ubicaciones_puesto u ON u.puesto_id = p.id
      WHERE l.token = $1`, [t, VIGENCIA_MIN])).rows[0];
  if (!l) throw new HttpError(404, 'No encontramos ese llamado');
  if (l.vendedor) l.vendedor = { ...l.vendedor, lat: redondo(l.vendedor.lat), lng: redondo(l.vendedor.lng) };
  return l;
}

export async function cancelarLlamado(t) {
  const l = (await query(
    `UPDATE llamados SET estado = 'cancelado', actualizado = now() WHERE token = $1 AND estado IN ('pendiente','voy') RETURNING *`, [t])).rows[0];
  if (!l) throw new HttpError(409, 'Ese llamado ya no se puede cancelar');
  emitir(`puesto:${l.puesto_id}`, 'llamado:nuevo', { token: l.token });
  emitir(`llamado:${l.token}`, 'llamado:estado', { estado: l.estado });
  return l;
}
