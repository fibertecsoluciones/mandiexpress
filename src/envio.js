/**
 * Costo del mandadito. El cliente ve UN solo número: "Envío $X".
 *
 *   envío = ENVIO_BASE + ENVIO_POR_KM × km + CUOTA_REPARTIDOR   (redondeado a $5, mínimo ENVIO_MIN, máximo ENVIO_MAX)
 *
 * Mandi gana $6 por pedido, repartidos:
 *   - CUOTA_REPARTIDOR ($3): va dentro del envío; el repartidor gana el envío menos eso, y se descuenta de su saldo al entregar.
 *   - CUOTA_PUESTO ($3): se descuenta del saldo del puesto por cada pedido entregado (también los de recoger).
 * Con el mandadito propio del puesto solo se cobra la del puesto. El mandadito libre (sin puesto) lleva CUOTA_MANDADO_LIBRE ($6) en el envío.
 *
 * Con los valores de fábrica ($9 por km + $3, mínimo $25): 1–2 km → $25, 3 km → $30, 4 km → $40, 5 km → $50, 8 km → $75.
 * Los km por calle se estiman con la línea recta × ENVIO_FACTOR_CALLES (1.3), así no se gasta Google.
 */
const num = (v, def) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? def : Number(v));

const cuota = (v, def) => { const n = num(v, def); return n >= 0 ? n : def; };
/** Parte de Mandi que paga el repartidor. Ya va incluida en el envío que ve el cliente. */
export const cuotaServicio = () => cuota(process.env.CUOTA_REPARTIDOR, 3);
/** Parte de Mandi que paga el puesto por cada pedido entregado (sale de su saldo). */
export const cuotaPuesto = () => cuota(process.env.CUOTA_PUESTO, 3);
/** Mandadito libre: no hay puesto, así que la cuota completa va en el envío. */
export const cuotaLibre = () => cuota(process.env.CUOTA_MANDADO_LIBRE, 6);

export function tarifa() {
  const e = process.env;
  return {
    base: num(e.ENVIO_BASE, 0),
    porKm: num(e.ENVIO_POR_KM, 9),
    min: num(e.ENVIO_MIN, 25),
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
/**
 * Puestos que "tienen quien entregue": gratis hasta este radio (km por calle, igual que la tarifa);
 * más lejos cobran la tarifa de Mandi. Fijo en el código.
 */
export const RADIO_GRATIS_KM = 1;
/** Lo más que puede cobrar un puesto por entregar cerca (siempre menos que la tarifa mínima de Mandi). */
export const TOPE_ENVIO_CERCA = 20;
/** Envío de un puesto que entrega con su gente: su precio cerca (0 = gratis), tarifa de Mandi lejos (o sin ubicación). */
export function envioDelPuesto(puesto, cliente) {
  const env = calcularEnvio(puesto, cliente);
  const cerca = env.km != null && env.km <= RADIO_GRATIS_KM;
  const precio = Math.min(TOPE_ENVIO_CERCA, Math.max(0, Number(puesto.envio_propio) || 0));
  return { ...env, envio: cerca ? precio : env.envio, cerca, gratis: cerca && precio === 0 };
}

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
