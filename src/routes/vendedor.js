import { revisarZona } from '../localidades.js';
import express, { Router } from 'express';
import { RADIO_GRATIS_KM, TOPE_ENVIO_CERCA, tarifa } from '../envio.js';
import { FUNCIONES, siFuncion } from '../funciones.js';
import { z } from 'zod';
import { query } from '../db.js';
import { ah, validar, HttpError } from '../util.js';
import { requiere } from '../middleware/auth.js';
import { cambiarEstado, detallePedidos, hoySQL, TZ, confirmarPago, soltarPedido, cuotaServicio } from '../services/pedidos.js';
import { estadoDeCuenta, solicitarRecarga, saldoDe, reglasSaldo } from '../services/saldo.js';
import { cuotaPuesto } from '../envio.js';
import { guardarImagen, borrarImagen, ponerImagenPuesto } from '../services/imagenes.js';
import { emitir } from '../sockets.js';
import { mensajes, enviarMensaje, chatAbierto } from '../services/chat.js';
import { limpiarGrupos } from '../services/opciones.js';
import { moverAmbulante, terminarRuta, llamadosDelPuesto, responderLlamado, cuotaAmbulante, VIGENCIA_MIN } from '../services/ambulantes.js';

const r = Router();
r.use(['/ruta', '/llamados'], siFuncion('ambulantes'));
r.use(requiere('vendedor'));

async function miPuesto(req) {
  const p = (await query('SELECT * FROM puestos WHERE usuario_id = $1 AND activo ORDER BY id LIMIT 1', [req.usuario.id])).rows[0];
  if (!p) throw new HttpError(404, 'Aún no tienes un puesto. Pídele al administrador que lo dé de alta.');
  return p;
}

r.get('/', ah(async (req, res) => {
  const p = await miPuesto(req);
  const [productos, propios] = await Promise.all([
    query('SELECT * FROM productos WHERE puesto_id = $1 AND activo ORDER BY orden, id', [p.id]),
    query(`SELECT id, nombre, telefono, vehiculo FROM usuarios WHERE puesto_id = $1 AND rol = 'repartidor' AND activo AND estado = 'aprobado' ORDER BY nombre`, [p.id]),
  ]);
  // Calificación del puesto (lo que dicen sus clientes)
  const calif = (await query(
    `SELECT ROUND(AVG(estrellas_puesto)::numeric, 1) AS promedio, COUNT(estrellas_puesto)::int AS n FROM calificaciones WHERE puesto_id = $1`, [p.id])).rows[0];
  if (p.pausado_hasta && new Date(p.pausado_hasta) <= new Date()) p.pausado_hasta = null;
  // Ambulante: ¿está compartiendo su ruta ahora?
  const ruta = p.ambulante ? (await query(
    `SELECT (activo AND actualizado > now() - make_interval(mins => $2)) AS activa FROM ubicaciones_puesto WHERE puesto_id = $1`, [p.id, VIGENCIA_MIN])).rows[0]?.activa === true : false;
  // Si el saldo ya no alcanza para un pedido más, sus clientes no pueden pedirle: se le avisa arriba
  const { saldo } = await saldoDe({ puesto_id: p.id });
  const sinSaldo = saldo - cuotaPuesto() < reglasSaldo().minimo;
  if (!FUNCIONES.ambulantes) p.ambulante = false;   // rutas del elotero apagadas
  p.gratis_km = RADIO_GRATIS_KM; p.factor_calles = tarifa().factorCalles; p.tope_cerca = TOPE_ENVIO_CERCA;
  res.json({ puesto: p, productos: productos.rows, propios: propios.rows, calif, ruta, cuota_llamado: cuotaAmbulante(), saldo, sin_saldo: sinSaldo, cuota_pedido: cuotaPuesto() });
}));

/** Pausar el puesto unos minutos (se reactiva solo). 0 = reanudar ya. */
r.post('/pausa', ah(async (req, res) => {
  const p = await miPuesto(req);
  const { minutos } = validar(z.object({ minutos: z.number().int().min(0).max(240) }), req.body);
  const u = (await query(
    `UPDATE puestos SET pausado_hasta = CASE WHEN $2 > 0 THEN now() + make_interval(mins => $2) END WHERE id = $1 RETURNING pausado_hasta`,
    [p.id, minutos])).rows[0];
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.json({ pausado_hasta: u.pausado_hasta });
}));

/** Promoción con fechas: precio especial del día "desde" al día "hasta" (días completos, hora del negocio). */
r.put('/productos/:id/promo', ah(async (req, res) => {
  const p = await miPuesto(req);
  const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Elige el día');
  const d = validar(z.object({ precio: z.number().min(0).max(100000), desde: dia, hasta: dia }), req.body);
  if (d.hasta < d.desde) throw new HttpError(400, 'El último día no puede ser antes del primero');
  const x = (await query(
    `UPDATE productos SET promo_precio = $3, promo_desde = ($4::date)::timestamp AT TIME ZONE $6, promo_hasta = ($5::date + 1)::timestamp AT TIME ZONE $6
      WHERE id = $1 AND puesto_id = $2 AND activo AND $3 < precio
        AND ($5::date + 1)::timestamp AT TIME ZONE $6 > now() AND $5::date - $4::date <= 31 RETURNING *`,
    [Number(req.params.id), p.id, d.precio, d.desde, d.hasta, TZ])).rows[0];
  if (!x) throw new HttpError(409, 'Revisa: el precio de promo debe ser menor al normal, los días no pueden ser pasados y dura máximo un mes');
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.json({ producto: x });
}));
r.delete('/productos/:id/promo', ah(async (req, res) => {
  const p = await miPuesto(req);
  const x = (await query('UPDATE productos SET promo_precio = NULL, promo_desde = NULL, promo_hasta = NULL WHERE id = $1 AND puesto_id = $2 RETURNING *',
    [Number(req.params.id), p.id])).rows[0];
  if (!x) throw new HttpError(404, 'Producto no encontrado');
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.json({ producto: x });
}));

/** Rescate de cierre: lo que sobró, más barato, por un rato. */
r.put('/productos/:id/rescate', ah(async (req, res) => {
  const p = await miPuesto(req);
  const d = validar(z.object({
    precio: z.number().min(0).max(100000),
    existencias: z.number().min(1, 'pon cuántos te quedan').max(10000),
    minutos: z.number().int().min(15).max(360).default(120),
  }), req.body);
  const x = (await query(
    `UPDATE productos SET oferta_precio = $3, existencias = $4, disponible = true, oferta_hasta = now() + make_interval(mins => $5)
      WHERE id = $1 AND puesto_id = $2 AND activo AND $3 < precio RETURNING *`,
    [Number(req.params.id), p.id, d.precio, d.existencias, d.minutos])).rows[0];
  if (!x) throw new HttpError(409, 'El precio de rescate debe ser menor al normal');
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.json({ producto: x });
}));
r.delete('/productos/:id/rescate', ah(async (req, res) => {
  const p = await miPuesto(req);
  const x = (await query('UPDATE productos SET oferta_precio = NULL, oferta_hasta = NULL WHERE id = $1 AND puesto_id = $2 RETURNING *',
    [Number(req.params.id), p.id])).rows[0];
  if (!x) throw new HttpError(404, 'Producto no encontrado');
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.json({ producto: x });
}));

/* ---------- ambulante: compartir ruta y atender llamados ---------- */
r.post('/ruta', ah(async (req, res) => {
  const p = await miPuesto(req);
  if (!p.ambulante) throw new HttpError(409, 'Activa "Vendo en ruta" en Mi puesto');
  const d = validar(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }), req.body);
  await moverAmbulante(p.id, d.lat, d.lng);
  res.json({ ok: true });
}));
r.delete('/ruta', ah(async (req, res) => {
  const p = await miPuesto(req);
  await terminarRuta(p.id);
  res.json({ ok: true });
}));
r.get('/llamados', ah(async (req, res) => {
  const p = await miPuesto(req);
  res.json({ llamados: await llamadosDelPuesto(p.id) });
}));
r.post('/llamados/:id/:accion(voy|atendido|no_puedo)', ah(async (req, res) => {
  const p = await miPuesto(req);
  const l = await responderLlamado(p.id, Number(req.params.id), req.params.accion);
  res.json({ estado: l.estado });
}));

/** Opciones de un producto (salsa, extras…). */
r.put('/productos/:id/opciones', ah(async (req, res) => {
  const p = await miPuesto(req);
  const grupos = limpiarGrupos(req.body?.grupos ?? []);
  const u = await query('UPDATE productos SET opciones = $3 WHERE id = $1 AND puesto_id = $2 RETURNING id, opciones',
    [Number(req.params.id), p.id, JSON.stringify(grupos)]);
  if (!u.rowCount) throw new HttpError(404, 'Ese producto no es de tu puesto');
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.json(u.rows[0]);
}));

/* "Se acabó el mamey": prende o apaga una opción sin tocar las demás. */
r.patch('/productos/:id/opcion', ah(async (req, res) => {
  const p = await miPuesto(req);
  const d = validar(z.object({ grupo: z.string(), opcion: z.string(), agotado: z.boolean() }), req.body);
  const x = (await query('SELECT opciones, seccion FROM productos WHERE id = $1 AND puesto_id = $2', [Number(req.params.id), p.id])).rows[0];
  if (!x) throw new HttpError(404, 'Ese producto no es de tu puesto');
  if (!(x.opciones || []).find((g) => g.nombre === d.grupo)?.opciones.some((y) => y.nombre === d.opcion)) throw new HttpError(404, 'Esa opción ya no existe');
  // Mismo sabor en toda la sección (la nieve de mamey es el mismo bote en 1, 2 o 3 bolitas). Sin sección: solo este producto.
  const hermanos = (await query(
    `SELECT id, opciones FROM productos WHERE puesto_id = $1 AND activo AND (id = $2 OR ($3::text IS NOT NULL AND seccion = $3))`,
    [p.id, Number(req.params.id), x.seccion])).rows;
  const cambiados = [];
  for (const h of hermanos) {
    let toca = false;
    for (const g of h.opciones || []) for (const o of g.opciones) {
      if (o.nombre.toLowerCase() !== d.opcion.toLowerCase()) continue;
      if (d.agotado) o.agotado = true; else delete o.agotado;
      toca = true;
    }
    if (!toca) continue;
    await query('UPDATE productos SET opciones = $2 WHERE id = $1', [h.id, JSON.stringify(h.opciones)]);
    cambiados.push({ id: h.id, opciones: h.opciones });
  }
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.json({ ...cambiados.find((c) => c.id === Number(req.params.id)), cambiados });
}));

r.patch('/', ah(async (req, res) => {
  const p = await miPuesto(req);
  const d = validar(z.object({
    abierto_hoy: z.boolean().optional(),
    lleva_domicilio: z.boolean().optional(),
    horario: z.string().max(60).optional(),
    // Datos para recibir transferencias (vacío = no recibe transferencias)
    pago_banco: z.string().trim().max(40).optional(),
    pago_cuenta: z.string().trim().max(30).regex(/^[\d\s-]*$/, 'la cuenta solo lleva números').optional(),
    pago_titular: z.string().trim().max(80).optional(),
    // Mandadito propio: precio de su envío y minutos para soltar el pedido a todos (null = nunca solo)
    envio_propio: z.number().min(0).max(500).nullable().optional(),
    soltar_min: z.number().int().min(1).max(120).nullable().optional(),
    // Ubicación del puesto (dirección escrita + punto en el mapa)
    direccion: z.string().trim().min(5, 'escribe la dirección').max(160).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    ambulante: z.boolean().optional(),
    // "Yo los entrego": el puesto entrega con su gente, con su precio (0 = gratis)
    entrega_propia: z.boolean().optional(),
  }), req.body);
  if (d.entrega_propia === true && d.envio_propio == null) d.envio_propio = 0;
  if (d.envio_propio != null && d.envio_propio > TOPE_ENVIO_CERCA) throw new HttpError(400, `Cerca de tu puesto puedes cobrar hasta ${TOPE_ENVIO_CERCA} pesos de envío`);
  if ((d.lat == null) !== (d.lng == null)) throw new HttpError(400, 'Falta la ubicación completa');
  revisarZona(d, 'Tu local');
  const vacio = (v) => (v === undefined ? null : v.replace(/\s+/g, ' ').trim());
  const u = (await query(
    `UPDATE puestos SET abierto_hoy = COALESCE($2, abierto_hoy), lleva_domicilio = COALESCE($3, lleva_domicilio),
            horario = COALESCE($4, horario),
            pago_banco   = CASE WHEN $5::text IS NULL THEN pago_banco   ELSE NULLIF($5, '') END,
            pago_cuenta  = CASE WHEN $6::text IS NULL THEN pago_cuenta  ELSE NULLIF($6, '') END,
            pago_titular = CASE WHEN $7::text IS NULL THEN pago_titular ELSE NULLIF($7, '') END,
            envio_propio = CASE WHEN $8 THEN $9::numeric ELSE envio_propio END,
            soltar_min   = CASE WHEN $10 THEN $11::int ELSE soltar_min END,
            direccion = COALESCE($12, direccion), lat = COALESCE($13, lat), lng = COALESCE($14, lng),
            ambulante = COALESCE($15, ambulante), entrega_propia = COALESCE($16, entrega_propia)
      WHERE id = $1 RETURNING *`,
    [p.id, d.abierto_hoy ?? null, d.lleva_domicilio ?? null, d.horario ?? null, vacio(d.pago_banco), vacio(d.pago_cuenta), vacio(d.pago_titular),
      d.envio_propio !== undefined, d.envio_propio ?? null, d.soltar_min !== undefined, d.soltar_min ?? null,
      d.direccion ?? null, d.lat ?? null, d.lng ?? null, d.ambulante ?? null, d.entrega_propia ?? null])).rows[0];
  if (d.ambulante === false) await terminarRuta(p.id);
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.json({ puesto: u });
}));

const esquemaProducto = z.object({
  nombre: z.string().trim().min(2).max(80),
  precio: z.number().min(0).max(100000),
  unidad: z.string().max(20).default('pieza'),
  descripcion: z.string().trim().max(200).nullable().optional(),
  seccion: z.string().trim().max(40).nullable().optional(),
});

r.post('/productos', ah(async (req, res) => {
  const p = await miPuesto(req);
  const d = validar(esquemaProducto, req.body);
  const x = (await query(
    `INSERT INTO productos (puesto_id, nombre, precio, unidad, descripcion, seccion, orden)
     VALUES ($1,$2,$3,$4,$5,$6,(SELECT COALESCE(MAX(orden),0)+1 FROM productos WHERE puesto_id = $1)) RETURNING *`,
    [p.id, d.nombre, d.precio, d.unidad, d.descripcion || null, d.seccion || null])).rows[0];
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.status(201).json({ producto: x });
}));

r.patch('/productos/:id', ah(async (req, res) => {
  const p = await miPuesto(req);
  const d = validar(esquemaProducto.partial().extend({
    disponible: z.boolean().optional(),
    activo: z.boolean().optional(),
    // Porciones que quedan (cocina de casa, lo del día). null = sin límite
    existencias: z.number().min(0).max(100000).nullable().optional(),
  }), req.body);
  const x = (await query(
    `UPDATE productos SET nombre = COALESCE($3, nombre), precio = COALESCE($4, precio), unidad = COALESCE($5, unidad),
            activo = COALESCE($7, activo),
            descripcion = CASE WHEN $10 THEN NULLIF($11, '') ELSE descripcion END,
            seccion = CASE WHEN $12 THEN NULLIF($13, '') ELSE seccion END,
            existencias = CASE WHEN $8 THEN $9::numeric ELSE existencias END,
            -- Con porciones: 0 = se acabó; más de 0 = hay
            disponible = CASE WHEN $8 AND $9::numeric IS NOT NULL THEN $9::numeric > 0 ELSE COALESCE($6, disponible) END
      WHERE id = $1 AND puesto_id = $2 RETURNING *`,
    [Number(req.params.id), p.id, d.nombre ?? null, d.precio ?? null, d.unidad ?? null, d.disponible ?? null, d.activo ?? null,
     d.existencias !== undefined, d.existencias ?? null, d.descripcion !== undefined, d.descripcion ?? '', d.seccion !== undefined, d.seccion ?? ''])).rows[0];
  if (!x) throw new HttpError(404, 'Producto no encontrado');
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.json({ producto: x });
}));

/* ---------- logo y portada del puesto ---------- */
r.put('/imagen/:tipo(logo|portada)', express.raw({ type: ['image/jpeg', 'image/webp', 'image/png'], limit: '900kb' }), ah(async (req, res) => {
  const p = await miPuesto(req);
  const id = await ponerImagenPuesto(p.id, req.params.tipo, req.body, req.get('content-type'));
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.json({ [req.params.tipo + '_id']: id });
}));
r.delete('/imagen/:tipo(logo|portada)', ah(async (req, res) => {
  const p = await miPuesto(req);
  await ponerImagenPuesto(p.id, req.params.tipo, null);
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.json({ [req.params.tipo + '_id']: null });
}));

/* ---------- fotos de productos ---------- */
// La foto llega ya reducida desde el celular (JPEG/WebP de ~100 KB)
r.put('/productos/:id/foto', express.raw({ type: ['image/jpeg', 'image/webp', 'image/png'], limit: '700kb' }), ah(async (req, res) => {
  const p = await miPuesto(req);
  const prod = (await query('SELECT id, foto_id FROM productos WHERE id = $1 AND puesto_id = $2', [Number(req.params.id), p.id])).rows[0];
  if (!prod) throw new HttpError(404, 'Producto no encontrado');
  const foto = await guardarImagen(req.body, req.get('content-type'));
  await query('UPDATE productos SET foto_id = $2 WHERE id = $1', [prod.id, foto]);
  if (prod.foto_id) await borrarImagen(prod.foto_id);
  emitir('hoy', 'puesto:cambio', { id: p.id });
  res.json({ producto: { id: prod.id, foto_id: foto } });
}));

r.delete('/productos/:id/foto', ah(async (req, res) => {
  const p = await miPuesto(req);
  const prod = (await query('SELECT id, foto_id FROM productos WHERE id = $1 AND puesto_id = $2', [Number(req.params.id), p.id])).rows[0];
  if (!prod) throw new HttpError(404, 'Producto no encontrado');
  await query('UPDATE productos SET foto_id = NULL WHERE id = $1', [prod.id]);
  if (prod.foto_id) await borrarImagen(prod.foto_id);
  res.json({ producto: { id: prod.id, foto_id: null } });
}));

/* ---------- saldo del puesto (paga la cuota de las entregas de su mandadito) ---------- */
r.get('/saldo', ah(async (req, res) => {
  const p = await miPuesto(req);
  res.json({ ...(await estadoDeCuenta({ puesto_id: p.id })), cuota: cuotaPuesto() });
}));

r.post('/recargas', ah(async (req, res) => {
  const p = await miPuesto(req);
  const d = validar(z.object({
    monto: z.number().int().min(20, 'la recarga mínima es de $20').max(5000),
    referencia: z.string().trim().max(60).optional(),
    comprobante: z.string({ required_error: 'sube la foto de tu comprobante' }).min(100, 'sube la foto de tu comprobante').max(600000, 'la foto es muy pesada'),
  }), req.body);
  res.status(201).json({ recarga: await solicitarRecarga({ puesto_id: p.id }, d.monto, d.referencia, d.comprobante) });
}));

/** Ya no trabaja para el puesto: deja de recibir sus pedidos. */
r.delete('/mandaditos/:id', ah(async (req, res) => {
  const p = await miPuesto(req);
  const u = await query(`UPDATE usuarios SET puesto_id = NULL, activo = false WHERE id = $1 AND puesto_id = $2 RETURNING id`, [Number(req.params.id), p.id]);
  if (!u.rowCount) throw new HttpError(404, 'Ese mandadito no es de tu puesto');
  res.json({ ok: true });
}));

/** Pedidos de hoy del puesto (y los de días anteriores que sigan abiertos). */
r.get('/pedidos', ah(async (req, res) => {
  const p = await miPuesto(req);
  const pedidos = await detallePedidos(
    `pe.puesto_id = $1 AND (${hoySQL('pe.creado', 2)} OR pe.estado IN ('enviado','aceptado','listo','en_camino'))`,
    [p.id, TZ]);
  for (const x of pedidos) { delete x.cliente_tel; x.chat = chatAbierto({ ...x, puesto_id: p.id }); }  // el teléfono del cliente no se enseña: se habla por el chat
  res.json({ pedidos });
}));

/* ---------- chat con el cliente (sin enseñar su teléfono) ---------- */
async function pedidoChat(req) {
  const pu = await miPuesto(req);
  let p = (await query('SELECT id, token, estado, repartidor_id, grupo_id, puesto_id, entrega_puesto FROM pedidos WHERE id = $1 AND puesto_id = $2', [Number(req.params.id), pu.id])).rows[0];
  if (!p) throw new HttpError(404, 'Ese pedido no es de tu puesto');
  if (p.grupo_id != null && p.grupo_id !== p.id) {   // en un grupo el chat va con el pedido principal
    p = (await query('SELECT id, token, estado, repartidor_id, grupo_id, puesto_id, entrega_puesto FROM pedidos WHERE id = $1', [p.grupo_id])).rows[0];
  }
  return p;
}
r.get('/pedidos/:id/chat', ah(async (req, res) => {
  const p = await pedidoChat(req);
  res.json({ abierto: chatAbierto(p), mensajes: await mensajes(p.id, 'puesto') });
}));
r.post('/pedidos/:id/chat', ah(async (req, res) => {
  const p = await pedidoChat(req);
  res.status(201).json({ mensaje: await enviarMensaje(p, 'puesto', req.body?.texto) });
}));

/** Su mandadito no puede: el pedido pasa a todos los repartidores de Mandi. */
r.post('/pedidos/:id/soltar', ah(async (req, res) => {
  const p = await soltarPedido(Number(req.params.id), req.usuario);
  res.json({ pedido: { id: p.id } });
}));

/** Ya me llegó la transferencia del cliente. */
r.post('/pedidos/:id/pago', ah(async (req, res) => {
  const p = await confirmarPago(Number(req.params.id), req.usuario);
  res.json({ pedido: { id: p.id, pago_confirmado: p.pago_confirmado } });
}));

r.post('/pedidos/:id/:accion', ah(async (req, res) => {
  const accion = req.params.accion;
  if (!['aceptar', 'listo', 'entregado', 'cancelar', 'pagado', 'no_vino', 'en_camino', 'entregar_puesto', 'no_estaba', 'pasar_mandi'].includes(accion)) throw new HttpError(400, 'Acción no válida');
  const p = await cambiarEstado(Number(req.params.id), accion, req.usuario, { minutos: req.body?.minutos, codigo: req.body?.codigo });
  res.json({ pedido: { id: p.id, estado: p.estado, listo_estimado: p.listo_estimado, entrega_token: p.entrega_token } });
}));

export default r;
