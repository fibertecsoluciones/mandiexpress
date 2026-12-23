import { query, tx } from '../db.js';
import { FUNCIONES } from '../funciones.js';
import { HttpError, normalizarTelefono, token, telefonoWhatsApp, dinero } from '../util.js';
import { emitir } from '../sockets.js';
import { randomInt } from 'node:crypto';
import { calcularEnvio, cuotaServicio, cuotaPuesto, cuotaLibre, tarifa, metros, envioDelPuesto } from '../envio.js';
import { cobrarCuota, revisarSaldoParaTomar, alcanza, puestosSinSaldo } from './saldo.js';
import { elegirOpciones, textoOpciones } from './opciones.js';
import { avisarPedidoNuevo, avisarEstado, avisarMandadito } from './push.js';

/** Cuota de Mandi por pedido a domicilio. Va incluida en el envío; se descuenta del saldo de quien entrega. */
export { cuotaServicio };

/** Intentos de código de entrega antes de bloquear (luego solo el admin puede marcarlo entregado). */
const MAX_INTENTOS = 5;
/** Minutos que el repartidor espera antes de poder marcar "no está el cliente". */
const ESPERA_NO_ESTA_MIN = 5;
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
  // El puesto confirma que el repartidor le pagó los productos (efectivo) y se lo llevó
  pagado:    { rol: 'vendedor',   de: ['listo'],               a: 'en_camino', soloModo: 'domicilio' },
  no_vino:   { rol: 'vendedor',   de: ['listo'],               a: 'cancelado', soloModo: 'recoger' },
  no_esta:   { rol: 'repartidor', de: ['en_camino'],           a: 'cancelado', soloModo: 'domicilio' },
  recogido:  { rol: 'repartidor', de: ['listo'],               a: 'en_camino', soloModo: 'domicilio' },
  entregar:  { rol: 'repartidor', de: ['en_camino'],           a: 'entregado', soloModo: 'domicilio' },
  // El puesto entrega con su gente ("Yo los entrego"): sale, entrega con el código del cliente o no lo encontró
  en_camino:       { rol: 'vendedor', de: ['aceptado', 'listo'], a: 'en_camino', soloModo: 'domicilio', delPuesto: true },
  entregar_puesto: { rol: 'vendedor', de: ['en_camino'],         a: 'entregado', soloModo: 'domicilio', delPuesto: true },
  no_estaba:       { rol: 'vendedor', de: ['en_camino'],         a: 'cancelado', soloModo: 'domicilio', delPuesto: true },
  // "Hoy no puedo, que lo lleve Mandi": pasa a los repartidores sin cambiar lo que paga el cliente
  pasar_mandi:     { rol: 'vendedor', de: ['aceptado', 'listo'], a: null,        soloModo: 'domicilio', delPuesto: true },
};
/** Si el envío era gratis y lo lleva Mandi, el puesto le paga al repartidor el mínimo de la tarifa. */
const envioRescate = () => tarifa().min;
/** Una vez que el pedido del puesto va en camino, se cierra solo a las 3 h si nadie reportó "no me llegó". */
export const CIERRE_ENTREGA_H = 3;

/**
 * Entrega sin escribir dirección: basta el pin del mapa y una referencia.
 * Si no mandó dirección, la referencia pasa a ser la dirección que ve el repartidor.
 */
function normalizarEntrega(cl) {
  if (cl.direccion) return;
  if (cl.lat == null || cl.lng == null) return;
  cl.direccion = cl.referencia || 'Ubicación marcada en el mapa';
  cl.referencia = undefined;
}

const horaCorta = (t) => new Date(t).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', timeZone: TZ });

/**
 * Antes de cualquier pedido: quien dejó plantado uno no puede pedir hasta que Mandi lo desbloquee,
 * y un cliente nuevo (nunca ha recibido) solo tiene un pedido a la vez. Regresa el teléfono normalizado.
 */
async function revisarCliente(c, telefono) {
  const tel = normalizarTelefono(telefono);
  const prev = (await c.query(
    `SELECT c.bloqueado,
            (SELECT COUNT(*) FROM pedidos p WHERE p.cliente_id = c.id AND p.estado = 'entregado')::int AS entregados,
            (SELECT COUNT(*) FROM pedidos p WHERE p.cliente_id = c.id AND p.estado NOT IN ('entregado','cancelado'))::int AS en_curso
       FROM clientes c WHERE c.telefono = $1`, [tel])).rows[0];
  if (prev?.bloqueado) {
    throw new HttpError(403, 'Tu número está pausado porque un pedido anterior no se recibió. Si fue un error, escríbenos por WhatsApp y lo revisamos.');
  }
  if (prev && !prev.entregados && prev.en_curso) {
    throw new HttpError(409, 'Ya tienes un pedido en curso. Cuando lo recibas podrás hacer otro.');
  }
  return tel;
}

/**
 * Primer pedido de un número: hasta $400 en productos (variable TOPE_PRIMER_PEDIDO). Si era de broma, el repartidor (que le paga al puesto)
 * pierde poco. Al recibir su primer pedido ya no tiene límite.
 */
export const TOPE_PRIMER_PEDIDO = Number(process.env.TOPE_PRIMER_PEDIDO) || 400;   // en Railway se puede cambiar sin subir código
async function revisarTope(c, tel, monto) {
  if (!(Number(monto) > TOPE_PRIMER_PEDIDO)) return;
  const r = await c.query(
    `SELECT COUNT(*)::int AS n FROM pedidos p JOIN clientes cl ON cl.id = p.cliente_id WHERE cl.telefono = $1 AND p.estado = 'entregado'`, [tel]);
  if (r.rows[0].n > 0) return;
  throw new HttpError(409, `Tu primer pedido puede ser de hasta ${dinero(TOPE_PRIMER_PEDIDO)} en productos. Cuando lo recibas, ya puedes pedir lo que quieras.`);
}

/** Crea o actualiza al cliente por su teléfono. Regresa { id, token_acceso }. */
async function guardarCliente(c, cl, tel) {
  return c.query(
    `INSERT INTO clientes (nombre, telefono, direccion, referencia, lat, lng, token_acceso) VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (telefono) DO UPDATE SET nombre = EXCLUDED.nombre,
       direccion = COALESCE(EXCLUDED.direccion, clientes.direccion),
       referencia = COALESCE(EXCLUDED.referencia, clientes.referencia),
       lat = COALESCE(EXCLUDED.lat, clientes.lat), lng = COALESCE(EXCLUDED.lng, clientes.lng),
       token_acceso = COALESCE(clientes.token_acceso, EXCLUDED.token_acceso)
     RETURNING id, token_acceso`,
    [cl.nombre, tel, cl.direccion || null, cl.referencia || null, cl.lat ?? null, cl.lng ?? null, token()]);
}

/** Puesto interno de los mandaditos libres (no sale en listados). Se crea la primera vez. */
async function puestoLibre(c) {
  const r = await c.query('SELECT id FROM puestos WHERE es_libre LIMIT 1');
  if (r.rowCount) return r.rows[0].id;
  const admin = (await c.query(`SELECT id FROM usuarios WHERE rol = 'admin' ORDER BY id LIMIT 1`)).rows[0];
  if (!admin) throw new HttpError(503, 'Mandi todavía no está listo para mandaditos libres');
  return (await c.query(
    `INSERT INTO puestos (usuario_id, nombre, slug, categoria, abierto_hoy, lleva_domicilio, activo, es_libre, color)
     VALUES ($1, 'Mandadito', 'mandadito-libre', 'mandadito', false, true, false, true, '#e4126b')
     ON CONFLICT (slug) DO UPDATE SET es_libre = true RETURNING id`, [admin.id])).rows[0].id;
}

/**
 * Mandadito libre: "tráeme / llévame / cómprame". No pasa por un puesto: sale directo a los repartidores.
 * d = { mandado, recoger: { direccion, lat?, lng? }, compra_max (0 si no hay que comprar), cliente }
 */
export async function crearMandadoLibre(d) {
  normalizarEntrega(d.cliente);
  if (!d.cliente.direccion) throw new HttpError(400, 'Marca en el mapa a dónde te lo llevamos');
  const r = await tx(async (c) => {
    const tel = await revisarCliente(c, d.cliente.telefono);
    if (Number(d.compra_max) > TOPE_PRIMER_PEDIDO) {
      try { await revisarTope(c, tel, d.compra_max); }
      catch { throw new HttpError(409, `En tu primer mandadito el repartidor puede comprar hasta ${dinero(TOPE_PRIMER_PEDIDO)}. Cuando lo recibas, ya puedes pedir más.`); }
    }
    const recoger = d.recoger.lat != null ? { lat: d.recoger.lat, lng: d.recoger.lng } : null;
    const env = calcularEnvio(recoger, d.cliente, { ...tarifa(), cuota: cuotaLibre() });
    if (env.fuera) throw new HttpError(409, `Son unos ${env.km.toLocaleString('es-MX')} km y los mandaditos llegan hasta ${env.radio} km.`);
    const servicio = Math.min(cuotaLibre(), env.envio);
    const cli = await guardarCliente(c, d.cliente, tel);
    const ped = (await c.query(
      `INSERT INTO pedidos (puesto_id, cliente_id, tipo, estado, modo, metodo_pago, subtotal, envio, total,
                            direccion_entrega, referencia, lat, lng, token, envio_km, pago_repartidor, servicio, codigo_entrega,
                            mandado, recoger_dir, recoger_lat, recoger_lng, compra_max)
       VALUES ($1,$2,'libre','listo','domicilio','efectivo',0,$3,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
      [await puestoLibre(c), cli.rows[0].id, env.envio, d.cliente.direccion, d.cliente.referencia || null, d.cliente.lat ?? null, d.cliente.lng ?? null,
       token(), env.km, env.envio - servicio, servicio, nuevoCodigo(),
       d.mandado, d.recoger.direccion, recoger?.lat ?? null, recoger?.lng ?? null, d.compra_max || null])).rows[0];
    await c.query('INSERT INTO pedido_eventos (pedido_id, estado) VALUES ($1, $2)', [ped.id, 'listo']);
    return { ped, acceso: cli.rows[0].token_acceso };
  });
  const { ped, acceso } = r;
  const base = (process.env.BASE_URL || '').replace(/\/$/, '');
  avisarCambio(ped);
  emitir('admin', 'pedido:nuevo', { id: ped.id });
  return { id: ped.id, token: ped.token, envio: ped.envio, total: ped.total, codigo: ped.codigo_entrega,
    seguimiento: `${base}/p/${ped.token}`, acceso: acceso ? `${base}/a/${acceso}` : null };
}

/** ¿El producto tiene rescate de cierre vigente? */
export const ofertaActiva = (p) => p.oferta_precio != null && !!p.oferta_hasta && new Date(p.oferta_hasta) > new Date();
/** Promoción con fechas vigente ahora. */
export const promoActiva = (p) => p.promo_precio != null && !!p.promo_desde && !!p.promo_hasta
  && new Date(p.promo_desde) <= new Date() && new Date(p.promo_hasta) > new Date();
/** El precio que se cobra hoy: el más bajo entre normal, rescate y promo. */
export const precioVigente = (p) => Math.min(Number(p.precio),
  ofertaActiva(p) ? Number(p.oferta_precio) : Infinity, promoActiva(p) ? Number(p.promo_precio) : Infinity);

/** Puesto listo para recibir un pedido (existe, abierto, sin pausa, y lleva a domicilio si se pide así). */
async function puestoParaPedido(c, slug, modo) {
  const puesto = (await c.query(
    `SELECT p.*, u.telefono AS vendedor_tel, u.nombre AS vendedor_nombre
       FROM puestos p JOIN usuarios u ON u.id = p.usuario_id
      WHERE p.slug = $1 AND p.activo AND NOT p.es_libre`, [slug])).rows[0];
  if (!puesto) throw new HttpError(404, 'Ese puesto no existe');
  if (!puesto.abierto_hoy) throw new HttpError(409, `${puesto.nombre} está cerrado hoy`);
  if (puesto.pausado_hasta && new Date(puesto.pausado_hasta) > new Date()) {
    throw new HttpError(409, `${puesto.nombre} está en pausa un momento. Vuelve a las ${horaCorta(puesto.pausado_hasta)}.`);
  }
  if (modo === 'domicilio' && !puesto.lleva_domicilio) throw new HttpError(409, `${puesto.nombre} solo entrega para recoger`);
  // El puesto paga su cuota de cada pedido desde su saldo: sin saldo no recibe pedidos hasta recargar
  if (!(await alcanza({ puesto_id: puesto.id }, cuotaPuesto(), c))) {
    throw new HttpError(409, `${puesto.nombre} no está recibiendo pedidos por ahora. Intenta más tarde.`);
  }
  return puesto;
}

/**
 * Renglones del pedido con el precio de hoy (rescate de cierre si aplica) y opciones.
 * Si el producto tiene porciones contadas, las aparta aquí (y lo cierra solo al llegar a 0).
 */
async function armarLineas(c, puesto, items) {
  const ids = [...new Set(items.map((i) => i.producto_id))];
  const prods = (await c.query(
    'SELECT * FROM productos WHERE puesto_id = $1 AND id = ANY($2::int[]) AND activo ORDER BY id FOR UPDATE', [puesto.id, ids])).rows;
  const porId = new Map(prods.map((p) => [p.id, p]));
  const lineas = [], pedidas = new Map();
  for (const it of items) {
    const p = porId.get(it.producto_id);
    if (!p) throw new HttpError(400, 'Un producto ya no está disponible');
    if (!p.disponible) throw new HttpError(409, `Se acabó: ${p.nombre}`);
    const { elegidas, extra } = elegirOpciones(p, it.opciones);
    const precio = precioVigente(p) + extra;
    lineas.push({ p, cantidad: it.cantidad, precio, opciones: elegidas, nota: it.nota || null, importe: Math.round(precio * it.cantidad * 100) / 100 });
    pedidas.set(p.id, (pedidas.get(p.id) || 0) + Number(it.cantidad));
  }
  for (const [id, n] of pedidas) {
    const p = porId.get(id);
    if (p.existencias == null) continue;
    if (n > Number(p.existencias)) {
      throw new HttpError(409, Number(p.existencias) > 0 ? `Solo quedan ${fmtCant(Number(p.existencias), p.unidad)} de ${p.nombre}` : `Se acabó: ${p.nombre}`);
    }
    await c.query('UPDATE productos SET existencias = existencias - $2, disponible = (existencias - $2) > 0 WHERE id = $1', [id, n]);
  }
  return lineas;
}

/** Si se cancela, las porciones vuelven al puesto (y se reabre si se había cerrado por llegar a 0). */
export async function devolverExistencias(c, pedidoIds) {
  await c.query(
    `UPDATE productos p SET existencias = p.existencias + x.n, disponible = CASE WHEN p.existencias = 0 THEN true ELSE p.disponible END
       FROM (SELECT producto_id, SUM(cantidad) AS n FROM pedido_items WHERE pedido_id = ANY($1::int[]) AND producto_id IS NOT NULL GROUP BY producto_id) x
      WHERE p.id = x.producto_id AND p.existencias IS NOT NULL AND p.activo`, [pedidoIds]);
}

async function guardarItems(c, pedidoId, lineas) {
  for (const l of lineas) {
    await c.query(
      `INSERT INTO pedido_items (pedido_id, producto_id, nombre, precio, unidad, cantidad, importe, opciones, nota)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [pedidoId, l.p.id, l.p.nombre, l.precio, l.p.unidad, l.cantidad, l.importe, JSON.stringify(l.opciones), l.nota]);
  }
}

/* ---------- Varios puestos en un solo envío ---------- */
const numEnv = (v, def) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? def : Number(v));
export const reglasGrupo = () => ({
  metros: numEnv(process.env.GRUPO_DISTANCIA_M, 300),   // qué tan cerca deben estar los puestos entre sí
  extra: numEnv(process.env.GRUPO_EXTRA, 5),            // cuánto más cuesta cada puesto extra (es para el repartidor)
  max: 3,
});

/** Puestos que pueden ir en el mismo envío que `base` (cerca, abiertos, sin pausa, con domicilio). */
export async function puestosCercanos(base) {
  if (base.lat == null) return [];
  const { metros: m } = reglasGrupo();
  const { rows } = await query(
    `SELECT id, nombre, slug, categoria, color, lat, lng FROM puestos
      WHERE activo AND NOT es_libre AND NOT ambulante AND NOT entrega_propia AND abierto_hoy AND lleva_domicilio AND id <> $1 AND lat IS NOT NULL
        AND (pausado_hasta IS NULL OR pausado_hasta <= now())`, [base.id]);
  const sin = await puestosSinSaldo(rows.map((p) => p.id), cuotaPuesto());
  return rows.filter((p) => !sin.has(p.id)).map((p) => ({ ...p, metros: Math.round(metros(base, { lat: Number(p.lat), lng: Number(p.lng) })) }))
    .filter((p) => p.metros <= m).sort((a, b) => a.metros - b.metros).slice(0, 6);
}

/** Envío de un grupo: el de siempre desde el primer puesto, más el extra por cada puesto adicional. */
export function envioGrupo(puestos, cliente) {
  const { extra } = reglasGrupo();
  const env = calcularEnvio(puestos[0], cliente);
  return { ...env, base: env.envio, extra, total: env.envio + extra * (puestos.length - 1) };
}

/**
 * Pedido con varios puestos cercanos y un solo envío.
 * Cada puesto recibe su propio pedido (su flujo no cambia); el primero es el principal y lleva el envío.
 * d = { partes: [{ puesto, items, notas }], cliente }. Solo a domicilio y en efectivo.
 */
export async function crearPedidoGrupo(d) {
  const { metros: maxM, max } = reglasGrupo();
  const slugs = d.partes.map((x) => x.puesto);
  if (new Set(slugs).size !== slugs.length) throw new HttpError(400, 'Un puesto está repetido');
  if (slugs.length < 2 || slugs.length > max) throw new HttpError(400, `Se pueden juntar de 2 a ${max} puestos`);
  normalizarEntrega(d.cliente);
  if (!d.cliente.direccion) throw new HttpError(400, 'Marca en el mapa dónde te lo llevamos');
  const r = await tx(async (c) => {
    const puestos = [];
    for (const slug of slugs) puestos.push(await puestoParaPedido(c, slug, 'domicilio'));
    const propio = puestos.find((x) => x.entrega_propia);
    if (propio) throw new HttpError(409, `${propio.nombre} entrega con su propia gente: pídele por separado.`);
    const base = puestos[0];
    for (const p of puestos.slice(1)) {
      if (base.lat == null || p.lat == null || metros(base, p) > maxM) {
        throw new HttpError(409, `${p.nombre} está muy lejos de ${base.nombre} para ir en el mismo envío`);
      }
    }
    const tel = await revisarCliente(c, d.cliente.telefono);
    const lineasDe = [];
    for (const [i, p] of puestos.entries()) lineasDe.push(await armarLineas(c, p, d.partes[i].items));
    await revisarTope(c, tel, lineasDe.flat().reduce((s, l) => s + l.importe, 0));
    const env = envioGrupo(puestos, d.cliente);
    if (env.fuera) throw new HttpError(409, `Estás a unos ${env.km.toLocaleString('es-MX')} km y estos puestos entregan hasta ${env.radio} km.`);
    const servicio = Math.min(cuotaServicio(), env.base);
    const cli = await guardarCliente(c, d.cliente, tel);
    const codigo = nuevoCodigo();
    const peds = [];
    for (const [i, p] of puestos.entries()) {
      const subtotal = lineasDe[i].reduce((s, l) => s + l.importe, 0);
      const principal = i === 0;
      const envio = principal ? env.base : env.extra;
      const ped = (await c.query(
        `INSERT INTO pedidos (puesto_id, cliente_id, modo, metodo_pago, subtotal, envio, total, direccion_entrega, referencia, lat, lng,
                              notas, token, envio_km, pago_repartidor, servicio, codigo_entrega, grupo_id, cuota_puesto)
         VALUES ($1,$2,'domicilio','efectivo',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
        [p.id, cli.rows[0].id, subtotal, envio, subtotal + envio, d.cliente.direccion, d.cliente.referencia || null,
         d.cliente.lat ?? null, d.cliente.lng ?? null, d.partes[i].notas || null, token(), env.km,
         envio - (principal ? servicio : 0), principal ? servicio : 0, codigo, peds[0]?.id ?? null, cuotaPuesto()])).rows[0];
      if (principal) await c.query('UPDATE pedidos SET grupo_id = id WHERE id = $1', [ped.id]);
      ped.grupo_id = peds[0]?.id ?? ped.id;
      await guardarItems(c, ped.id, lineasDe[i]);
      await c.query('INSERT INTO pedido_eventos (pedido_id, estado) VALUES ($1, $2)', [ped.id, 'enviado']);
      peds.push(ped);
    }
    return { peds, puestos, acceso: cli.rows[0].token_acceso };
  });
  const base = (process.env.BASE_URL || '').replace(/\/$/, '');
  for (const [i, ped] of r.peds.entries()) { emitir(`puesto:${r.puestos[i].id}`, 'pedido:nuevo', { id: ped.id }); avisarPedidoNuevo(ped, d.cliente?.nombre); }
  const principal = r.peds[0];
  return {
    id: principal.id, token: principal.token, grupo: true, codigo: principal.codigo_entrega,
    total: r.peds.reduce((s, x) => s + Number(x.total), 0), envio: r.peds.reduce((s, x) => s + Number(x.envio), 0),
    subtotal: r.peds.reduce((s, x) => s + Number(x.subtotal), 0),
    partes: r.peds.map((x, i) => ({ id: x.id, puesto: r.puestos[i].nombre, subtotal: x.subtotal })),
    seguimiento: `${base}/p/${principal.token}`, acceso: r.acceso ? `${base}/a/${r.acceso}` : null,
  };
}

/** Crea un pedido. Precios y totales se calculan aquí, nunca se confía en el navegador. */
export async function crearPedido(d) {
  const pedido = await tx(async (c) => {
    const puesto = await puestoParaPedido(c, d.puesto, d.modo);
    if (d.modo === 'domicilio') normalizarEntrega(d.cliente);
    if (d.modo === 'domicilio' && !d.cliente.direccion) throw new HttpError(400, 'Marca en el mapa dónde te lo llevamos');

    const telCli = await revisarCliente(c, d.cliente.telefono);
    if (d.metodo_pago === 'transferencia' && !aceptaTransferencia(puesto)) throw new HttpError(409, 'Este puesto todavía no recibe transferencias. Elige efectivo.');

    const lineas = await armarLineas(c, puesto, d.items);
    const subtotal = lineas.reduce((s, l) => s + l.importe, 0);
    await revisarTope(c, telCli, subtotal);
    // Envío por distancia, calculado aquí con la ubicación del puesto y del cliente
    const env = d.modo === 'domicilio' ? calcularEnvio(puesto, d.cliente) : { envio: 0, km: null, repartidor: null };
    if (env.fuera) {
      throw new HttpError(409, `Estás a unos ${env.km.toLocaleString('es-MX')} km y este puesto entrega hasta ${env.radio} km. Puedes pedir para recoger.`);
    }
    // Si el puesto entrega con su propio mandadito y fijó su precio, se usa ese
    const delPuesto = d.modo === 'domicilio' && await entregaDelPuesto(c, puesto.id);
    // Puesto con quien entregue: gratis hasta 1 km; más lejos, la tarifa de Mandi (y paga las dos cuotas)
    const envPuesto = delPuesto ? envioDelPuesto(puesto, d.cliente) : null;
    const envio = delPuesto ? envPuesto.envio
      : d.modo === 'domicilio' && puesto.envio_propio != null && await repartidorPropioActivo(c, puesto.id) ? Number(puesto.envio_propio) : env.envio;
    // La cuota de Mandi va DENTRO del envío: el cliente no la ve aparte ni la paga de más.
    const servicio = d.modo === 'domicilio' && !delPuesto ? Math.min(cuotaServicio(), envio) : 0;
    // Lejos (tarifa de Mandi) el puesto paga también la cuota del repartidor: $3 + $3
    const cuotaP = cuotaPuesto() + (delPuesto && !envPuesto.cerca ? cuotaServicio() : 0);

    const tel = telCli;
    const cli = await guardarCliente(c, d.cliente, tel);

    const ins = await c.query(
      `INSERT INTO pedidos (puesto_id, cliente_id, modo, metodo_pago, subtotal, envio, total,
                            direccion_entrega, referencia, lat, lng, notas, token, envio_km, pago_repartidor, servicio, codigo_entrega, cuota_puesto, entrega_puesto)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
      [puesto.id, cli.rows[0].id, d.modo, d.metodo_pago, subtotal, envio, subtotal + envio,
       d.modo === 'domicilio' ? d.cliente.direccion : null, d.cliente.referencia || null,
       d.modo === 'domicilio' ? d.cliente.lat ?? null : null, d.modo === 'domicilio' ? d.cliente.lng ?? null : null,
       d.notas || null, token(), env.km, d.modo === 'domicilio' ? envio - servicio : null, servicio,
       d.modo === 'domicilio' ? nuevoCodigo() : null, cuotaP, delPuesto]);
    const ped = ins.rows[0];
    await guardarItems(c, ped.id, lineas);
    await c.query('INSERT INTO pedido_eventos (pedido_id, estado) VALUES ($1, $2)', [ped.id, 'enviado']);
    return { ped, puesto, lineas, cliente: { nombre: d.cliente.nombre, telefono: tel, acceso: cli.rows[0].token_acceso } };
  });

  const { ped, puesto, lineas, cliente } = pedido;
  const base = (process.env.BASE_URL || '').replace(/\/$/, '');
  const seguimiento = `${base}/p/${ped.token}`;
  const texto = [
    `Hola ${puesto.vendedor_nombre}, quiero hacer un pedido por Mandi Express:`,
    ...lineas.map((l) => `• ${fmtCant(l.cantidad, l.p.unidad)} ${l.p.nombre}${l.opciones.length ? ` (${textoOpciones(l.opciones)})` : ''}${l.nota ? ` [${l.nota}]` : ''} — ${dinero(l.importe)}`),
    `*Productos: ${dinero(ped.subtotal)}*${ped.envio ? ` + envío ${dinero(ped.envio)}` : ''}`,
    ped.modo === 'domicilio' ? `Mandadito a: ${ped.direccion_entrega}${ped.referencia ? ` (${ped.referencia})` : ''}` : 'Paso a recoger',
    ped.metodo_pago === 'transferencia' ? `Pago: te transfiero ${dinero(ped.subtotal)} de los productos` : 'Pago: efectivo',
    `A nombre de: ${cliente.nombre}`,
    `Pedido #${ped.id}: ${seguimiento}`,
  ].join('\n');
  const whatsapp = `https://wa.me/${telefonoWhatsApp(puesto.vendedor_tel)}?text=${encodeURIComponent(texto)}`;

  emitir(`puesto:${puesto.id}`, 'pedido:nuevo', { id: ped.id });
  avisarPedidoNuevo(ped, cliente.nombre);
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

const NOMBRE_U = { kg: ['kilo', 'kilos'], litro: ['litro', 'litros'], orden: ['orden', 'órdenes'], paquete: ['paquete', 'paquetes'] };
const FRAC = { 25: '¼', 50: '½', 75: '¾' };
/** Igual que en la app: ½ kilo, 1 ¼ kilos… (nada de 0.5). */
function fmtCant(c, unidad) {
  const n = Number(c);
  if (unidad === 'pieza') return `${n} ×`;
  const [uno, varios] = NOMBRE_U[unidad] || [unidad, unidad];
  const ent = Math.floor(n + 1e-9), resto = Math.round((n - ent) * 100);
  if (resto && !FRAC[resto]) return unidad === 'kg' && n < 1 ? `${Math.round(n * 1000)} gramos` : `${String(n).replace('.', ',')} ${varios}`;
  return `${ent || ''}${ent && resto ? ' ' : ''}${resto ? FRAC[resto] : ''} ${n > 1 ? varios : uno}`;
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
    if (t.delPuesto && !p.entrega_puesto) throw new HttpError(409, 'Este pedido lo entrega un repartidor de Mandi');
    if (accion === 'pagado' && p.entrega_puesto) throw new HttpError(409, 'Este pedido lo entregas tú');
    if (accion === 'pasar_mandi') {
      // El cliente paga lo mismo. Si su envío era menor al mínimo de Mandi, el puesto completa lo que falta
      // (se lo descuenta al repartidor de lo que le paga por los productos).
      const envioRep = Math.max(Number(p.envio), envioRescate());
      const falta = envioRep - Number(p.envio);
      const serv = Math.min(cuotaServicio(), envioRep);
      const r2 = await c.query(
        `UPDATE pedidos SET entrega_puesto = false, entrega_token = NULL, envio_puesto = $2, servicio = $3,
                pago_repartidor = $4, cuota_puesto = $5, actualizado = now() WHERE id = $1 RETURNING *`,
        [p.id, falta, serv, envioRep - serv, cuotaPuesto()]);
      await c.query('INSERT INTO pedido_eventos (pedido_id, estado, usuario_id) VALUES ($1,$2,$3)', [p.id, p.estado, usuario.id]);
      return Object.assign(r2.rows[0], { arrastrados: [] });
    }
    const sale = accion === 'listo' || accion === 'en_camino' || (accion === 'entregado' && p.modo === 'recoger');
    if (sale && p.metodo_pago === 'transferencia' && !p.pago_confirmado) {
      throw new HttpError(409, 'Primero confirma que te llegó la transferencia');
    }
    if (accion === 'pagado' && !p.repartidor_id) throw new HttpError(409, 'Todavía no hay repartidor para este pedido');
    if (accion === 'recogido' && p.tipo === 'libre' && Number(p.compra_max) > 0) {
      // Mandadito con compra: el repartidor captura lo que gastó (con ticket); no puede pasar del máximo
      const g = Number(extra.gastado);
      if (!Number.isFinite(g) || g < 0) throw new HttpError(400, 'Escribe cuánto gastaste (lo que dice el ticket)');
      if (g > Number(p.compra_max)) throw new HttpError(409, `El cliente autorizó hasta ${dinero(p.compra_max)}. Llámale antes de gastar más.`);
      await c.query('UPDATE pedidos SET compra_real = $2, subtotal = $2, total = $2 + envio WHERE id = $1', [p.id, g]);
    }
    if (accion === 'recogido' && await debePagarAlPuesto(c, p)) {
      const neto = Number(p.subtotal) - Number(p.envio_puesto || 0);
      throw new HttpError(409, neto >= 0 ? `Paga ${dinero(neto)} al puesto; el puesto lo confirma en su app y te sale el camino.`
        : `El puesto te da ${dinero(-neto)}; cuando lo confirme en su app te sale el camino.`);
    }
    const enGrupo = p.grupo_id != null && p.grupo_id === p.id;
    if (accion === 'entregar' && enGrupo) {
      // Un solo envío con varios puestos: se entrega todo junto, cuando ya se recogió en todos
      const falta = (await c.query(
        `SELECT pu.nombre FROM pedidos g JOIN puestos pu ON pu.id = g.puesto_id
          WHERE g.grupo_id = $1 AND g.id <> $1 AND g.estado NOT IN ('en_camino', 'cancelado')`, [p.id])).rows;
      if (falta.length) throw new HttpError(409, `Aún falta recoger en ${falta.map((x) => x.nombre).join(', ')}`);
    }
    if (accion === 'no_esta' || accion === 'no_estaba') {
      // Antes de marcarlo, que espere y llame: así no se bloquea a un cliente por un descuido
      const sal = (await c.query(`SELECT MAX(creado) AS t FROM pedido_eventos WHERE pedido_id = $1 AND estado = 'en_camino'`, [p.id])).rows[0].t;
      if (sal && Date.now() - new Date(sal).getTime() < ESPERA_NO_ESTA_MIN * 60000) {
        throw new HttpError(409, `Llama al cliente y espera un poco. Podrás marcarlo a los ${ESPERA_NO_ESTA_MIN} minutos de salir del puesto.`);
      }
    }
    if ((accion === 'entregar' || accion === 'entregar_puesto') && p.codigo_entrega) {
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
    const motivo = { cancelar: 'rechazado', no_vino: 'no_se_presento', no_esta: 'no_se_presento', no_estaba: 'no_se_presento' }[accion] || null;
    const u = await c.query(
      `UPDATE pedidos SET estado = $2, actualizado = now(),
              motivo_cancelacion = COALESCE($3, motivo_cancelacion),
              pagado_al_puesto = CASE WHEN $4 THEN now() ELSE pagado_al_puesto END
        WHERE id = $1 RETURNING *`, [p.id, t.a, motivo, accion === 'pagado']);
    if (motivo === 'no_se_presento') {
      await c.query(`UPDATE clientes SET bloqueado = now(), bloqueo_motivo = $2 WHERE id = $1`,
        [p.cliente_id, `Pedido #${p.id}: ${accion === 'no_vino' ? 'no pasó a recoger' : 'no estaba al llegar la entrega'}`]);
    }
    if (t.a === 'cancelado') await devolverExistencias(c, [p.id]);
    if (t.a === 'cancelado' && enGrupo) await cambiarPrincipal(c, p);
    // Al entregar o no encontrar al cliente, el resto del grupo sigue la misma suerte
    const arrastrados = [];
    if (enGrupo && (accion === 'entregar' || accion === 'no_esta')) {
      const otros = (await c.query(
        `UPDATE pedidos SET estado = $2, actualizado = now(), motivo_cancelacion = COALESCE($3, motivo_cancelacion)
          WHERE grupo_id = $1 AND id <> $1 AND estado = 'en_camino' RETURNING *`, [p.id, t.a, motivo])).rows;
      for (const o of otros) {
        if (accion === 'entregar') await cobrarCuota(c, o);
        await c.query('INSERT INTO pedido_eventos (pedido_id, estado, usuario_id) VALUES ($1,$2,$3)', [o.id, t.a, usuario.id]);
        arrastrados.push(o);
      }
      if (accion === 'no_esta') await devolverExistencias(c, otros.map((o) => o.id));
    }
    if (accion === 'aceptar') {
      // ¿En cuánto estará listo? (5, 10, 20, 30 min…). Con eso se decide cuándo avisar a los repartidores
      const min = Math.min(120, Math.max(1, Math.round(Number(extra.minutos) || 10)));
      const r2 = await c.query('UPDATE pedidos SET listo_estimado = now() + make_interval(mins => $2) WHERE id = $1 RETURNING *', [p.id, min]);
      u.rows[0] = r2.rows[0];
    }
    if (accion === 'en_camino') {
      // Link de entrega para quien lleva el pedido (sirve solo mientras va en camino)
      const r2 = await c.query('UPDATE pedidos SET en_camino_at = now(), entrega_token = COALESCE(entrega_token, $2) WHERE id = $1 RETURNING *', [p.id, token()]);
      u.rows[0] = r2.rows[0];
    }
    if (accion === 'aceptar' && p.modo === 'domicilio' && p.grupo_id == null && !p.entrega_puesto && await repartidorPropioActivo(c, p.puesto_id)) {
      // Primero solo para su mandadito; se suelta a todos al vencer (o nunca, si el puesto no puso tiempo)
      const ex = await c.query(
        `UPDATE pedidos pe SET exclusivo_hasta = CASE WHEN pu.soltar_min IS NULL THEN 'infinity'::timestamptz
                                                   ELSE now() + make_interval(mins => pu.soltar_min) END
           FROM puestos pu WHERE pe.id = $1 AND pu.id = pe.puesto_id RETURNING pe.*`, [p.id]);
      u.rows[0] = ex.rows[0];
    }
    if (t.a === 'entregado') await cobrarCuota(c, u.rows[0]);   // a domicilio o para recoger
    await c.query('INSERT INTO pedido_eventos (pedido_id, estado, usuario_id) VALUES ($1,$2,$3)', [p.id, t.a, usuario.id]);
    return Object.assign(u.rows[0], { arrastrados });
  });
  if (p.error) throw p.error;   // el intento fallido ya quedó guardado
  avisarCambio(p);
  for (const o of p.arrastrados || []) avisarCambio(o);
  return p;
}

/**
 * Se canceló el pedido principal de un grupo (el que lleva el envío): el siguiente puesto
 * del grupo se vuelve principal y se queda con el envío completo (su extra ya no aplica).
 */
async function cambiarPrincipal(c, p) {
  const sig = (await c.query(
    `SELECT * FROM pedidos WHERE grupo_id = $1 AND id <> $1 AND estado <> 'cancelado' ORDER BY id LIMIT 1 FOR UPDATE`, [p.id])).rows[0];
  if (!sig) return;
  await c.query(
    `UPDATE pedidos SET envio = $2, servicio = $3, envio_km = $4, total = subtotal + $2,
            pago_repartidor = $2 - $3 WHERE id = $1`, [sig.id, p.envio, p.servicio, p.envio_km]);
  await c.query('UPDATE pedidos SET grupo_id = $1 WHERE grupo_id = $2', [sig.id, p.id]);
}

/**
 * En efectivo, el repartidor de Mandi paga los productos al recoger y el puesto lo confirma.
 * No aplica con transferencia (ya se pagó) ni con el mandadito del propio puesto.
 */
async function debePagarAlPuesto(c, p) {
  if (p.tipo === 'libre' || p.metodo_pago !== 'efectivo' || p.pagado_al_puesto) return false;
  const r = (await c.query('SELECT puesto_id FROM usuarios WHERE id = $1', [p.repartidor_id])).rows[0];
  return !(r && r.puesto_id === p.puesto_id);
}

/** El cliente cancela desde su link, solo mientras el puesto no lo acepta. */
export async function cancelarPorCliente(tokenPedido) {
  const g = (await query('SELECT grupo_id FROM pedidos WHERE token = $1', [tokenPedido])).rows[0];
  if (g?.grupo_id) return cancelarGrupoPorCliente(g.grupo_id);
  const p = await tx(async (c) => {
    const r = await c.query(
      `UPDATE pedidos SET estado = 'cancelado', motivo_cancelacion = 'cliente', actualizado = now()
        WHERE token = $1 AND (estado = 'enviado' OR (tipo = 'libre' AND estado = 'listo' AND repartidor_id IS NULL)) RETURNING *`, [tokenPedido]);
    if (!r.rowCount) {
      const ex = (await c.query('SELECT estado FROM pedidos WHERE token = $1', [tokenPedido])).rows[0];
      if (!ex) throw new HttpError(404, 'No encontramos ese pedido');
      throw new HttpError(409, 'El puesto ya lo está preparando, ya no se puede cancelar. Si necesitas algo, llama al puesto.');
    }
    await c.query('INSERT INTO pedido_eventos (pedido_id, estado, usuario_id) VALUES ($1,$2,NULL)', [r.rows[0].id, 'cancelado']);
    await devolverExistencias(c, [r.rows[0].id]);
    return r.rows[0];
  });
  avisarCambio(p);
  return p;
}

/** Grupo: el cliente cancela todo, solo si ningún puesto lo ha aceptado todavía. */
async function cancelarGrupoPorCliente(grupoId) {
  const ps = await tx(async (c) => {
    const vivos = (await c.query(`SELECT id, estado FROM pedidos WHERE grupo_id = $1 AND estado <> 'cancelado' FOR UPDATE`, [grupoId])).rows;
    if (!vivos.length) throw new HttpError(409, 'Este pedido ya está cancelado');
    if (vivos.some((x) => x.estado !== 'enviado')) {
      throw new HttpError(409, 'Un puesto ya lo está preparando, ya no se puede cancelar. Si necesitas algo, llama al puesto.');
    }
    const r = (await c.query(
      `UPDATE pedidos SET estado = 'cancelado', motivo_cancelacion = 'cliente', actualizado = now()
        WHERE grupo_id = $1 AND estado = 'enviado' RETURNING *`, [grupoId])).rows;
    for (const x of r) await c.query('INSERT INTO pedido_eventos (pedido_id, estado, usuario_id) VALUES ($1,$2,NULL)', [x.id, 'cancelado']);
    await devolverExistencias(c, r.map((x) => x.id));
    return r;
  });
  ps.forEach(avisarCambio);
  return ps.find((x) => x.id === grupoId) || ps[0];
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
    const otros = r.rows[0].grupo_id === pedidoId ? (await c.query(
      `UPDATE pedidos SET estado = 'entregado', actualizado = now() WHERE grupo_id = $1 AND id <> $1 AND estado = 'en_camino' RETURNING *`, [pedidoId])).rows : [];
    for (const o of otros) {
      await cobrarCuota(c, o);
      await c.query('INSERT INTO pedido_eventos (pedido_id, estado, usuario_id) VALUES ($1,$2,$3)', [o.id, 'entregado', admin.id]);
    }
    return Object.assign(r.rows[0], { otros });
  });
  avisarCambio(p);
  (p.otros || []).forEach(avisarCambio);
  return p;
}

/** El admin cancela un pedido atorado (por ejemplo, listo y sin repartidor). No toca los que ya van en camino o terminaron. */
export async function cancelarAdmin(pedidoId, admin) {
  const p = await tx(async (c) => {
    const r = await c.query(
      `UPDATE pedidos SET estado = 'cancelado', actualizado = now(),
              motivo_cancelacion = CASE WHEN repartidor_id IS NULL AND modo = 'domicilio' THEN 'sin_repartidor' ELSE 'admin' END
        WHERE id = $1 AND estado IN ('enviado', 'aceptado', 'listo') RETURNING *`, [pedidoId]);
    if (!r.rowCount) throw new HttpError(409, 'Solo se puede cancelar un pedido que todavía no va en camino');
    const otros = r.rows[0].grupo_id === pedidoId ? (await c.query(
      `UPDATE pedidos SET estado = 'cancelado', actualizado = now(), motivo_cancelacion = $2
        WHERE grupo_id = $1 AND id <> $1 AND estado IN ('enviado', 'aceptado', 'listo') RETURNING *`, [pedidoId, r.rows[0].motivo_cancelacion])).rows : [];
    await devolverExistencias(c, [pedidoId, ...otros.map((o) => o.id)]);
    for (const x of [r.rows[0], ...otros]) await c.query('INSERT INTO pedido_eventos (pedido_id, estado, usuario_id) VALUES ($1,$2,$3)', [x.id, 'cancelado', admin.id]);
    return Object.assign(r.rows[0], { otros });
  });
  avisarCambio(p);
  (p.otros || []).forEach(avisarCambio);
  return p;
}

/** Asigna un mandadito al repartidor. Una sola consulta: si otro lo tomó antes, no regresa fila. */
export async function tomarMandadito(pedidoId, usuario) {
  const activo = await query(
    `SELECT 1 FROM pedidos WHERE repartidor_id = $1 AND estado IN ('aceptado','listo','en_camino') LIMIT 1`, [usuario.id]);
  if (activo.rowCount) throw new HttpError(409, 'Primero termina tu mandadito actual');
  const pe = (await query('SELECT servicio, puesto_id, grupo_id FROM pedidos WHERE id = $1', [pedidoId])).rows[0];
  if (!pe) throw new HttpError(404, 'Ese mandadito ya no existe');
  if (pe.grupo_id != null) {
    if (pe.grupo_id !== pedidoId) throw new HttpError(409, 'Toma el mandadito completo desde su primer puesto');
    const sin = await query(`SELECT 1 FROM pedidos WHERE grupo_id = $1 AND estado = 'enviado' LIMIT 1`, [pedidoId]);
    if (sin.rowCount) throw new HttpError(409, 'Un puesto del pedido todavía no lo acepta');
  }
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
  if (pe.grupo_id != null) {
    // El resto del grupo va con el mismo repartidor (el extra de cada puesto es para él)
    const otros = await query(
      `UPDATE pedidos SET repartidor_id = $1, actualizado = now(), pago_repartidor = envio
        WHERE grupo_id = $2 AND id <> $2 AND estado <> 'cancelado' RETURNING *`, [usuario.id, pedidoId]);
    otros.rows.forEach(avisarCambio);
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
/** El puesto eligió "Yo los entrego": entrega con su gente y su precio (sin repartidores de Mandi). */
export async function entregaDelPuesto(c, puestoId) {
  const r = await c.query('SELECT 1 FROM puestos WHERE id = $1 AND entrega_propia AND lleva_domicilio', [puestoId]);
  return r.rowCount > 0;
}
/** Esquema viejo (apagado en el piloto): su repartidor registrado con el código del puesto. */
export async function repartidorPropioActivo(c, puestoId) {
  if (!FUNCIONES.repartidorPropio) return false;
  return (await tieneMandaditoPropio(c, puestoId)) && alcanza({ puesto_id: puestoId }, cuotaPuesto(), c);
}
/** El envío lo pone el puesto (por cualquiera de los dos esquemas). */
export async function entregaPropia(c, puestoId) {
  return (await entregaDelPuesto(c, puestoId)) || repartidorPropioActivo(c, puestoId);
}

/**
 * Condición SQL (sobre "pe") para que un repartidor vea o tome un mandadito:
 * - el mandadito de un puesto solo ve los pedidos de su puesto;
 * - un repartidor de Mandi ve los que no están reservados para el mandadito del puesto.
 */
export const visibleParaRepartidor = (param) =>
  `(CASE WHEN (SELECT puesto_id FROM usuarios WHERE id = ${param}) IS NOT NULL
        THEN pe.puesto_id = (SELECT puesto_id FROM usuarios WHERE id = ${param})
        ELSE pe.exclusivo_hasta IS NULL OR pe.exclusivo_hasta <= now() END) AND NOT pe.entrega_puesto AND ${casiListo('pe')}`;

/**
 * Minutos antes de que esté listo en que el pedido les aparece a los repartidores
 * (lo que tarda uno en llegar al puesto). Así ni la comida espera ni el repartidor espera.
 */
export const anticipoMin = () => { const n = Math.round(Number(process.env.ANTICIPO_REPARTIDOR_MIN ?? 7)); return Number.isFinite(n) && n >= 0 && n <= 60 ? n : 7; };
/** SQL: el pedido ya está listo o le faltan pocos minutos (pedidos viejos, sin tiempo, se ven como antes). */
export const casiListo = (a) =>
  `(${a}.estado = 'listo' OR ${a}.listo_estimado IS NULL OR ${a}.listo_estimado <= now() + make_interval(mins => ${anticipoMin()}))`;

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
        `SELECT id, puesto_id, tipo FROM pedidos
          WHERE repartidor_id IS NULL AND estado IN ('aceptado','listo')
            AND exclusivo_hasta <= now() AND exclusivo_hasta > now() - interval '31 seconds'`);
      for (const p of rows) { emitir('repartidores', 'mandaditos:cambio', { id: p.id }); emitir(`puesto:${p.puesto_id}`, 'pedido:estado', { id: p.id }); avisarMandadito(p); }
      // Pedidos que acaban de entrar a "casi listo": ahora sí se les avisa a los repartidores
      const casi = await query(
        `SELECT id, puesto_id, tipo FROM pedidos WHERE repartidor_id IS NULL AND modo = 'domicilio' AND estado = 'aceptado'
            AND NOT COALESCE(entrega_puesto, false)
            AND listo_estimado - make_interval(mins => $1) <= now()
            AND listo_estimado - make_interval(mins => $1) > now() - interval '31 seconds'`, [anticipoMin()]);
      for (const p of casi.rows) { emitir('repartidores', 'mandaditos:cambio', { id: p.id }); avisarMandadito(p); }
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
  avisarEstado(p);   // notificación push (celular bloqueado o Mandi cerrada)
  emitir(`puesto:${p.puesto_id}`, 'pedido:estado', data);
  emitir(`pedido:${p.token}`, 'pedido:estado', data);
  // En un grupo, el cliente sigue todo desde un solo link: se avisa a todos los links del grupo
  if (p.grupo_id != null) {
    query('SELECT token FROM pedidos WHERE grupo_id = $1 AND id <> $2', [p.grupo_id, p.id])
      .then((r) => r.rows.forEach((x) => emitir(`pedido:${x.token}`, 'pedido:estado', data))).catch(() => {});
  }
  if (p.modo === 'domicilio') emitir('repartidores', 'mandaditos:cambio', data);
}

/** Pedido con sus renglones, cliente y repartidor (para paneles). */
export async function detallePedidos(where, params) {
  const { rows } = await query(
    `SELECT pe.*, (pe.repartidor_id IS NULL AND pe.exclusivo_hasta > now()) AS exclusivo,
            CASE WHEN pe.exclusivo_hasta > now() AND pe.exclusivo_hasta < 'infinity' THEN pe.exclusivo_hasta END AS se_suelta,
            c.nombre AS cliente_nombre, c.telefono AS cliente_tel,
            pu.nombre AS puesto_nombre, pu.slug AS puesto_slug,
            -- En un mandadito libre, "el puesto" es donde se recoge o se compra
            CASE WHEN pe.tipo = 'libre' THEN pe.recoger_lat ELSE pu.lat END AS puesto_lat,
            CASE WHEN pe.tipo = 'libre' THEN pe.recoger_lng ELSE pu.lng END AS puesto_lng,
            CASE WHEN pe.tipo = 'libre' THEN pe.recoger_dir ELSE pu.direccion END AS puesto_direccion, r.nombre AS repartidor_nombre, r.foto_id AS repartidor_foto, r.vehiculo AS repartidor_vehiculo,
            (r.puesto_id IS NOT NULL AND r.puesto_id = pe.puesto_id) AS repartidor_propio,
            -- Varios puestos en un solo envío: el principal trae a los demás; todos saben con quién comparten
            CASE WHEN pe.grupo_id = pe.id THEN COALESCE((SELECT json_agg(json_build_object(
                 'id', g.id, 'estado', g.estado, 'puesto_nombre', gp.nombre, 'puesto_direccion', gp.direccion,
                 'puesto_lat', gp.lat, 'puesto_lng', gp.lng, 'subtotal', g.subtotal, 'envio', g.envio, 'total', g.total,
                 'pago_repartidor', g.pago_repartidor, 'pagado_al_puesto', g.pagado_al_puesto, 'metodo_pago', g.metodo_pago,
                 'items', COALESCE((SELECT json_agg(json_build_object('nota', i.nota, 'nombre', i.nombre, 'cantidad', i.cantidad, 'unidad', i.unidad,
                           'precio', i.precio, 'importe', i.importe, 'opciones', i.opciones) ORDER BY i.id)
                           FROM pedido_items i WHERE i.pedido_id = g.id), '[]')) ORDER BY g.id)
               FROM pedidos g JOIN puestos gp ON gp.id = g.puesto_id
              WHERE g.grupo_id = pe.id AND g.id <> pe.id AND g.estado <> 'cancelado'), '[]') END AS grupo,
            CASE WHEN pe.grupo_id IS NOT NULL THEN (SELECT string_agg(gp.nombre, ', ') FROM pedidos g JOIN puestos gp ON gp.id = g.puesto_id
              WHERE g.grupo_id = pe.grupo_id AND g.id <> pe.id AND g.estado <> 'cancelado') END AS compartido_con,
            pu.pago_banco, pu.pago_cuenta, pu.pago_titular,
            COALESCE((SELECT json_agg(json_build_object('nota', i.nota, 'nombre', i.nombre, 'cantidad', i.cantidad,
                       'unidad', i.unidad, 'precio', i.precio, 'importe', i.importe, 'opciones', i.opciones) ORDER BY i.id)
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

/** Pedidos que entrega el puesto y llevan más de 3 h "en camino" sin reporte del cliente: se dan por entregados. */
export async function cerrarEntregasViejas() {
  const viejos = (await query(
    `SELECT id FROM pedidos WHERE entrega_puesto AND estado = 'en_camino' AND no_llego_at IS NULL
        AND en_camino_at < now() - make_interval(hours => $1)`, [CIERRE_ENTREGA_H])).rows;
  for (const { id } of viejos) {
    const p = await tx(async (c) => {
      const u = (await c.query(
        `UPDATE pedidos SET estado = 'entregado', actualizado = now() WHERE id = $1 AND estado = 'en_camino' RETURNING *`, [id])).rows[0];
      if (!u) return null;
      await cobrarCuota(c, u);
      await c.query('INSERT INTO pedido_eventos (pedido_id, estado) VALUES ($1, $2)', [id, 'entregado']);
      return u;
    }).catch(() => null);
    if (p) avisarCambio(p);
  }
}

/** Link de entrega: datos del pedido que lleva quien entrega (sin cuenta). Solo mientras va en camino. */
export async function pedidoDeEntrega(tok) {
  const t = String(tok || '');
  if (t.length < 10 || t.length > 40) throw new HttpError(404, 'Este link de entrega no existe');
  const p = (await query(
    `SELECT pe.id, pe.estado, pe.token, pe.puesto_id, pe.metodo_pago, pe.subtotal, pe.envio, pe.total, pe.pago_confirmado,
            pe.direccion_entrega, pe.referencia, pe.lat, pe.lng, pe.notas, pe.codigo_intentos,
            c.nombre AS cliente_nombre, c.telefono AS cliente_tel, pu.nombre AS puesto_nombre, pu.usuario_id AS dueno_id
       FROM pedidos pe JOIN clientes c ON c.id = pe.cliente_id JOIN puestos pu ON pu.id = pe.puesto_id
      WHERE pe.entrega_token = $1`, [t])).rows[0];
  if (!p) throw new HttpError(404, 'Este link de entrega no existe');
  return p;
}
