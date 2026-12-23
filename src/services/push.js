/* Notificaciones push: llegan aunque Mandi esté cerrada o el celular bloqueado.
   Las llaves (VAPID) se toman de VAPID_PUBLIC / VAPID_PRIVATE; si no existen, el servidor las crea
   una sola vez y las guarda en la tabla `ajustes` (no hay que configurar nada en Railway). */
import webpush from 'web-push';
import { query } from '../db.js';
import { dinero } from '../util.js';

let listo = null;
async function iniciar() {
  if (listo) return listo;
  listo = (async () => {
    let pub = process.env.VAPID_PUBLIC, priv = process.env.VAPID_PRIVATE;
    if (!pub || !priv) {
      const r = (await query(`SELECT clave, valor FROM ajustes WHERE clave IN ('vapid_public', 'vapid_private')`)).rows;
      pub = r.find((x) => x.clave === 'vapid_public')?.valor; priv = r.find((x) => x.clave === 'vapid_private')?.valor;
      if (!pub || !priv) {
        const k = webpush.generateVAPIDKeys();
        await query(`INSERT INTO ajustes (clave, valor) VALUES ('vapid_public', $1), ('vapid_private', $2) ON CONFLICT (clave) DO NOTHING`, [k.publicKey, k.privateKey]);
        const r2 = (await query(`SELECT clave, valor FROM ajustes WHERE clave IN ('vapid_public', 'vapid_private')`)).rows;
        pub = r2.find((x) => x.clave === 'vapid_public').valor; priv = r2.find((x) => x.clave === 'vapid_private').valor;
      }
    }
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || process.env.BASE_URL || 'https://mandiexpress-production.up.railway.app', pub, priv);
    return pub;
  })().catch((e) => { listo = null; throw e; });
  return listo;
}

export const clavePublica = () => iniciar();

/** Guarda (o actualiza) la suscripción de este celular, ligada al usuario o al pedido. */
export async function guardarSuscripcion(sub, { usuarioId = null, token = null } = {}) {
  await query(
    `INSERT INTO push_subs (endpoint, p256dh, auth, usuario_id, pedido_token) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (endpoint) DO UPDATE SET p256dh = $2, auth = $3,
       usuario_id = COALESCE($4, push_subs.usuario_id), pedido_token = COALESCE($5, push_subs.pedido_token), actualizado = now()`,
    [sub.endpoint, sub.keys.p256dh, sub.keys.auth, usuarioId, token]);
}

/** Manda a todas las suscripciones que regrese la consulta. Nunca truena: un aviso que falla no detiene nada. */
async function enviar(sql, params, aviso) {
  try {
    await iniciar();
    const { rows } = await query(sql, params);
    const cuerpo = JSON.stringify(aviso);
    await Promise.all(rows.map((s) => webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, cuerpo, { TTL: 600, urgency: 'high' })
      .catch((e) => {
        if (e.statusCode === 404 || e.statusCode === 410) return query('DELETE FROM push_subs WHERE id = $1', [s.id]);   // ya no existe
        console.error('[push] no se pudo enviar:', e.statusCode || e.message);
      })));
  } catch (e) { console.error('[push]', e.message); }
}

/** Manda un aviso a todos los celulares de un usuario y cuenta cuántos lo aceptaron (para los avisos del admin). */
export async function aUsuarioContando(usuarioId, aviso) {
  const { rows } = await query('SELECT * FROM push_subs WHERE usuario_id = $1', [usuarioId]);
  if (!rows.length) return { subs: 0, ok: 0 };
  await iniciar();
  const cuerpo = JSON.stringify(aviso);
  const r = await Promise.all(rows.map((s) => webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, cuerpo, { TTL: 86400, urgency: 'high' })
    .then(() => 1, (e) => {
      if (e.statusCode === 404 || e.statusCode === 410) query('DELETE FROM push_subs WHERE id = $1', [s.id]).catch(() => {});
      return 0;
    })));
  return { subs: rows.length, ok: r.reduce((a, b) => a + b, 0) };
}

export const aUsuario = (usuarioId, aviso) => enviar('SELECT * FROM push_subs WHERE usuario_id = $1', [usuarioId], aviso);
export const aPedido = (token, aviso) => enviar('SELECT * FROM push_subs WHERE pedido_token = $1', [token], aviso);
export const aPuesto = (puestoId, aviso) => enviar(
  'SELECT s.* FROM push_subs s JOIN puestos p ON p.usuario_id = s.usuario_id WHERE p.id = $1', [puestoId], aviso);
/** Repartidores de Mandi activos (no los de un puesto). */
export const aRepartidores = (aviso) => enviar(
  `SELECT s.* FROM push_subs s JOIN usuarios u ON u.id = s.usuario_id
    WHERE u.rol = 'repartidor' AND u.activo AND u.puesto_id IS NULL`, [], aviso);

/* Evita mandar el mismo aviso dos veces (avisarCambio se llama varias veces por pedido). */
const yaAvisado = new Map();
function unaVez(clave) {
  const ahora = Date.now();
  if (yaAvisado.size > 5000) for (const [k, t] of yaAvisado) if (ahora - t > 864e5) yaAvisado.delete(k);
  if (yaAvisado.has(clave)) return false;
  yaAvisado.set(clave, ahora); return true;
}
const nombrePuesto = async (id) => (await query('SELECT nombre FROM puestos WHERE id = $1', [id])).rows[0]?.nombre || 'El negocio';

/** Pedido nuevo: al negocio. */
export async function avisarPedidoNuevo(ped, clienteNombre) {
  if (!unaVez(`nuevo:${ped.id}`)) return;
  aPuesto(ped.puesto_id, {
    title: `🔔 ¡Nuevo pedido #${ped.id}!`,
    body: `${clienteNombre || 'Un cliente'} · ${dinero(ped.subtotal ?? ped.total)} · ${ped.modo === 'domicilio' ? 'A domicilio' : 'Pasa a recoger'}`,
    url: '/vendedor', tag: `pedido-${ped.id}`, sonar: true,
  });
}

/** Mandadito disponible: a los repartidores. */
export async function avisarMandadito(p, recordatorio = false) {
  if (!unaVez(`${recordatorio ? 'rec' : 'mand'}:${p.id}`)) return;
  const puesto = p.tipo === 'libre' ? 'Mandadito libre' : p.puesto_nombre || await nombrePuesto(p.puesto_id);
  aRepartidores(recordatorio
    ? { title: '🔥 Pedido esperando repartidor', body: `${puesto} ya lo tiene listo. Abre Mandi y tómalo antes que otro.`, url: '/repartidor', tag: `mand-${p.id}`, sonar: true }
    : { title: '🛵 ¡Mandadito para recoger!', body: `${puesto} · el primero que lo toma, se lo lleva`, url: '/repartidor', tag: `mand-${p.id}`, sonar: true });
}

/** Cambios de estado: al cliente (por su pedido) y, si toca, a los repartidores. */
export async function avisarEstado(p) {
  if (!p?.token || !unaVez(`${p.id}:${p.estado}`)) return;
  const puesto = p.tipo === 'libre' ? 'Tu repartidor' : await nombrePuesto(p.puesto_id);
  const url = `/p/${p.token}`, tag = `ped-${p.id}`;
  const msg = {
    aceptado: { title: `✅ ${puesto} aceptó tu pedido`, body: 'Ya lo están preparando.' },
    listo: p.modo === 'domicilio'
      ? { title: '👨‍🍳 Tu pedido ya está listo', body: 'En cuanto un repartidor lo recoja, te avisamos.' }
      : { title: '🛍️ ¡Tu pedido está listo!', body: `Ya puedes pasar a recogerlo a ${puesto}.` },
    en_camino: { title: '🛵 ¡Tu pedido va en camino!', body: 'Ten a la mano tu código de entrega.' },
    entregado: { title: '🎉 ¡Pedido entregado!', body: `¿Qué tal estuvo? Califica a ${puesto} ⭐` },
    cancelado: { title: 'Tu pedido fue cancelado', body: 'Abre Mandi para ver los detalles.' },
  }[p.estado];
  // Al cliente, 1 minuto después y solo el estado más reciente (si cambió dos veces seguidas, le llega solo el último):
  // así no le llegan avisos encimados y Chrome no los toma por spam.
  if (msg) setTimeout(async () => {
    try {
      const ahora = (await query('SELECT estado FROM pedidos WHERE id = $1', [p.id])).rows[0]?.estado;
      if (ahora === p.estado) aPedido(p.token, { ...msg, url, tag, sonar: true });
    } catch { /* sin aviso */ }
  }, Number(process.env.AVISO_CLIENTE_SEG || 60) * 1000).unref?.();
  if (p.estado === 'listo' && p.modo === 'domicilio' && !p.repartidor_id && !p.entrega_puesto) avisarMandadito(p);
}

/** Cada minuto: recordatorios para lo que se está atorando. */
export function vigilarRecordatorios() {
  const t = setInterval(async () => {
    try {
      // Pedido nuevo sin aceptar desde hace 3 min → recordatorio al negocio
      const sin = await query(`SELECT id, puesto_id FROM pedidos WHERE estado = 'enviado'
        AND creado <= now() - interval '3 minutes' AND creado > now() - interval '4 minutes'`);
      for (const p of sin.rows) if (unaVez(`recnuevo:${p.id}`)) {
        aPuesto(p.puesto_id, { title: '⏰ Tienes un pedido sin aceptar', body: `El pedido #${p.id} lleva 3 minutos esperando.`, url: '/vendedor', tag: `pedido-${p.id}`, sonar: true });
      }
      // Listo y sin repartidor desde hace 5 min → recordatorio a repartidores
      const sinRep = await query(`SELECT pe.id, pe.puesto_id, pu.nombre AS puesto_nombre FROM pedidos pe JOIN puestos pu ON pu.id = pe.puesto_id
        WHERE pe.estado = 'listo' AND pe.modo = 'domicilio' AND pe.repartidor_id IS NULL AND NOT COALESCE(pe.entrega_puesto, false)
          AND pe.actualizado <= now() - interval '5 minutes' AND pe.actualizado > now() - interval '30 minutes'`);
      for (const p of sinRep.rows) avisarMandadito(p, true);
    } catch { /* siguiente vuelta */ }
  }, 60000);
  t.unref();
}
