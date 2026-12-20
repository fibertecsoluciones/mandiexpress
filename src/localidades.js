// Localidades donde opera Mandi. Para abrir una nueva, agrégala aquí y en public/js/comun.js (LOCALIDADES).
import { HttpError } from './util.js';
import { metros } from './envio.js';

export const LOCALIDADES = ['Cuichapa', 'Tlacuilolapan'];

/**
 * Zona de entrega: el centro de cada pueblo y un radio a la redonda.
 * En Railway: ZONAS="Cuichapa:18.0123,-94.3456;Tlacuilolapan:18.0234,-94.3567" y RADIO_ZONA_KM=3
 * (el centro se saca en Google Maps: deja el dedo sobre la plaza o la iglesia y copia los números).
 * Sin ZONAS no se bloquea nada.
 */
export function zonas() {
  return String(process.env.ZONAS || '').split(';').map((x) => {
    const [nombre, coords = ''] = x.split(':');
    const [lat, lng] = coords.split(',').map(Number);
    return { nombre: (nombre || '').trim(), lat, lng };
  }).filter((z) => z.nombre && Number.isFinite(z.lat) && Number.isFinite(z.lng));
}
export const radioZona = () => Number(process.env.RADIO_ZONA_KM) || 3;

/** ¿Ese punto está dentro de algún pueblo? (sin zonas configuradas: sí) */
export function enZona(p) {
  if (!p || p.lat == null || p.lng == null) return true;
  const zs = zonas(); if (!zs.length) return true;
  return zs.some((z) => metros(z, { lat: Number(p.lat), lng: Number(p.lng) }) <= radioZona() * 1000);
}
export function revisarZona(p, quien = 'Ese punto') {
  if (!enZona(p)) throw new HttpError(409, `${quien} quedó fuera de la zona de Mandi (${zonas().map((z) => z.nombre).join(' y ')}). Mueve el pin en el mapa.`);
}
