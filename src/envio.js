/**
 * Costo del mandadito según la distancia del puesto a la casa del cliente.
 * Todo se ajusta con variables en Railway, sin tocar código.
 *
 *   envío = ENVIO_BASE + ENVIO_POR_KM × km   (mínimo ENVIO_MIN, máximo ENVIO_MAX, redondeado a $5)
 *
 * Con los valores de fábrica ($20 + $6/km), 5 km por calle cuestan $50, igual que un mandadito en la zona.
 * Para una tarifa fija: ENVIO_POR_KM=0 y ENVIO_MIN = ENVIO_MAX = la tarifa.
 * Los km por calle se estiman con la línea recta × ENVIO_FACTOR_CALLES (1.3), así no se gasta Google.
 */
const num = (v, def) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? def : Number(v));

export function tarifa() {
  const e = process.env;
  return {
    base: num(e.ENVIO_BASE, 20),
    porKm: num(e.ENVIO_POR_KM, 6),
    min: num(e.ENVIO_MIN, 25),
    max: num(e.ENVIO_MAX, 70),
    redondeo: num(e.ENVIO_REDONDEO, 5),
    factorCalles: num(e.ENVIO_FACTOR_CALLES, 1.3),
    pctRepartidor: num(e.ENVIO_REPARTIDOR_PCT, 100),   // el repartidor se queda con todo el envío; Mandi gana con la cuota de servicio
    // Si no hay ubicación del cliente o del puesto, se cobra esta tarifa fija
    sinUbicacion: num(e.ENVIO_COSTO, 35),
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
 * Regresa { envio, km (por calle, estimado; null si no se pudo), repartidor, plataforma, exacto }.
 */
export function calcularEnvio(puesto, cliente, t = tarifa()) {
  let envio, km = null;
  if (tieneCoords(puesto) && tieneCoords(cliente)) {
    const a = { lat: Number(puesto.lat), lng: Number(puesto.lng) }, b = { lat: Number(cliente.lat), lng: Number(cliente.lng) };
    km = Math.round((metros(a, b) / 1000) * t.factorCalles * 10) / 10;
    const bruto = t.base + t.porKm * km;
    const r = t.redondeo > 0 ? Math.round(bruto / t.redondeo) * t.redondeo : Math.round(bruto);
    envio = Math.min(t.max, Math.max(t.min, r));
  } else {
    envio = t.sinUbicacion;
  }
  const repartidor = Math.round((envio * t.pctRepartidor) / 100);
  return { envio, km, repartidor, plataforma: envio - repartidor, exacto: km !== null };
}
