/**
 * Costo del mandadito. El cliente ve UN solo número: "Envío $X".
 *
 *   envío = ENVIO_BASE + ENVIO_POR_KM × km + CUOTA_SERVICIO   (redondeado a $5, mínimo ENVIO_MIN, máximo ENVIO_MAX)
 *
 * Dentro de ese envío van los $6 de Mandi (CUOTA_SERVICIO). El repartidor gana el envío menos esa cuota,
 * y la cuota se descuenta sola de su saldo al entregar (o del saldo del puesto, si entrega su mandadito propio).
 *
 * Con los valores de fábrica ($12 por km + $6): 1 km → $30, 3 km → $40, 5 km → $65, 8 km → $100.
 * Los km por calle se estiman con la línea recta × ENVIO_FACTOR_CALLES (1.3), así no se gasta Google.
 */
const num = (v, def) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? def : Number(v));

/** Lo que gana Mandi por cada pedido a domicilio. Ya va incluido en el envío que ve el cliente. */
export const cuotaServicio = () => { const n = num(process.env.CUOTA_SERVICIO, 6); return n >= 0 ? n : 6; };

export function tarifa() {
  const e = process.env;
  return {
    base: num(e.ENVIO_BASE, 0),
    porKm: num(e.ENVIO_POR_KM, 12),
    min: num(e.ENVIO_MIN, 30),
    max: num(e.ENVIO_MAX, 150),
    redondeo: num(e.ENVIO_REDONDEO, 5),
    factorCalles: num(e.ENVIO_FACTOR_CALLES, 1.3),
    cuota: cuotaServicio(),
    // Más lejos que esto no se entrega a domicilio (solo "paso a recoger")
    radio: num(e.ENVIO_RADIO_KM, 8),
    // Si no hay ubicación del cliente o del puesto, se cobra esta tarifa fija (ya con la cuota de Mandi)
    sinUbicacion: num(e.ENVIO_COSTO, 45),
  };
}

/** Distancia en línea recta, en metros. */
export function metros(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const tieneCoords = (p) => p && p.lat != null && p.lng != null && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng));

/**
 * Calcula el envío. `puesto` y `cliente` con { lat, lng }.
 * Regresa { envio (lo que paga el cliente), km (por calle, estimado; null si no se pudo),
 *           cuota (de Mandi, incluida en el envío), repartidor (envío − cuota), exacto,
 *           fuera (true si está más lejos que ENVIO_RADIO_KM), radio }.
 */
export function calcularEnvio(puesto, cliente, t = tarifa()) {
  let envio, km = null;
  if (tieneCoords(puesto) && tieneCoords(cliente)) {
    const a = { lat: Number(puesto.lat), lng: Number(puesto.lng) }, b = { lat: Number(cliente.lat), lng: Number(cliente.lng) };
    km = Math.round((metros(a, b) / 1000) * t.factorCalles * 10) / 10;
    const bruto = t.base + t.porKm * km + t.cuota;
    const r = t.redondeo > 0 ? Math.round(bruto / t.redondeo) * t.redondeo : Math.round(bruto);
    envio = Math.min(t.max, Math.max(t.min, r));
  } else {
    envio = Math.max(t.min, t.sinUbicacion);
  }
  envio = Math.max(envio, t.cuota);   // nunca menos que la cuota: el repartidor no puede salir perdiendo
  const fuera = km !== null && t.radio > 0 && km > t.radio;
  return { envio, km, cuota: t.cuota, repartidor: envio - t.cuota, exacto: km !== null, fuera, radio: t.radio };
}
