// Mapa con Google Maps (si hay GOOGLE_MAPS_KEY en el servidor) o con Leaflet + OpenStreetMap como respaldo.
// Uso: const m = await crearMapa(elemento); m.punto('rep', {lat,lng}, '#1f6f8a', htmlIcono, 40); m.encuadrar([...]);
import { api } from './comun.js';

let config = null;
const leerConfig = () => (config ||= api('/api/config').catch(() => ({})));

let cargaGoogle = null;
function cargarGoogle(key) {
  if (window.google?.maps?.Map) return Promise.resolve();
  if (cargaGoogle) return cargaGoogle;
  cargaGoogle = new Promise((ok, falla) => {
    const t = setTimeout(() => falla(new Error('Google Maps tardó demasiado')), 12000);
    window.__mandiMapsListo = () => { clearTimeout(t); ok(); };
    // Google llama esta función si la clave no es válida o no tiene permiso para este dominio
    window.gm_authFailure = () => console.warn('Google Maps rechazó la clave: revisa restricciones y facturación en Google Cloud');
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&callback=__mandiMapsListo`;
    s.async = true;
    s.onerror = () => { clearTimeout(t); falla(new Error('No se pudo cargar Google Maps')); };
    document.head.append(s);
  });
  return cargaGoogle;
}

const pinHTML = (color, html, tam) =>
  `<div class="pin-mapa" style="width:${tam}px;height:${tam}px;background:${color}">${html}</div>`;

/* ---------- Google Maps ---------- */
function mapaGoogle(el) {
  const g = window.google.maps;
  const mapa = new g.Map(el, {
    center: { lat: 19.4326, lng: -99.1332 }, zoom: 15,
    disableDefaultUI: true, zoomControl: false, gestureHandling: 'greedy', clickableIcons: false,
    styles: [{ featureType: 'poi', stylers: [{ visibility: 'off' }] }, { featureType: 'transit', stylers: [{ visibility: 'off' }] }],
  });

  // Marcador con HTML propio (no requiere Map ID)
  class Marcador extends g.OverlayView {
    constructor(pos, html) { super(); this.pos = pos; this.div = document.createElement('div'); this.div.style.position = 'absolute'; this.div.innerHTML = html; }
    onAdd() { this.getPanes().overlayMouseTarget.appendChild(this.div); }
    draw() {
      const p = this.getProjection()?.fromLatLngToDivPixel(new g.LatLng(this.pos));
      if (!p) return;
      this.div.style.left = `${p.x - this.div.offsetWidth / 2}px`;
      this.div.style.top = `${p.y - this.div.offsetHeight / 2}px`;
    }
    onRemove() { this.div.remove(); }
    mover(pos) { this.pos = pos; this.draw(); }
  }

  const capas = {}, lineas = {};
  return {
    tipo: 'google',
    /** Dibuja (o actualiza) una línea de ruta. path = [[lat,lng],...]; vacío la borra. */
    linea(k, path, color = '#e4126b') {
      const pts = (path || []).map(([lat, lng]) => ({ lat, lng }));
      if (!lineas[k]) {
        lineas[k] = [
          new g.Polyline({ map: mapa, strokeColor: '#ffffff', strokeOpacity: 1, strokeWeight: 9, zIndex: 1 }),
          new g.Polyline({ map: mapa, strokeColor: color, strokeOpacity: 0.95, strokeWeight: 5, zIndex: 2 }),
        ];
      }
      lineas[k].forEach((l) => l.setPath(pts));
    },
    /** Calcula la ruta por calles con Google Routes. Regresa { path, distancia (m), duracion (s) } o { error }. */
    async ruta(origen, destino) {
      const errores = [];
      try {
        const { Route } = await g.importLibrary('routes');
        const n = (v) => (typeof v === 'function' ? v() : Number(v));
        // Ruta en auto: dentro de la colonia es casi igual a la de moto, y la de dos ruedas (TWO_WHEELER)
        // Google la cobra como Enterprise (1,000 gratis/mes y más cara). En auto son 10,000 gratis/mes.
        for (const travelMode of ['DRIVING']) {
          try {
            const { routes } = await Route.computeRoutes({
              origin: { lat: Number(origen.lat), lng: Number(origen.lng) },
              destination: { lat: Number(destino.lat), lng: Number(destino.lng) },
              travelMode, fields: ['path', 'distanceMeters', 'durationMillis'],
            });
            const r = routes?.[0];
            console.info(`[ruta] ${travelMode}: ${routes?.length || 0} ruta(s), ${r?.path?.length || 0} puntos`);
            if (!r) errores.push(`${travelMode}: Google no encontró ruta`);
            else if (!(r.path?.length > 1)) errores.push(`${travelMode}: origen y destino están en el mismo lugar`);
            if (r?.path?.length > 1) {
              return {
                path: r.path.map((p) => [n(p.lat), n(p.lng)]),
                distancia: Math.round(r.distanceMeters || 0),
                duracion: Math.round((r.durationMillis || 0) / 1000),
              };
            }
          } catch (e) { console.warn(`Ruta ${travelMode}:`, e.message); errores.push(`${travelMode}: ${e.message}`); }
        }
      } catch (e) { console.warn('Google Routes no disponible:', e.message); errores.push(`Routes no disponible: ${e.message}`); }
      return { error: errores[errores.length - 1] || 'Google no regresó ruta' };
    },
    punto(k, ll, color, html, tam = 34) {
      if (!ll || ll.lat == null) return null;
      const pos = { lat: Number(ll.lat), lng: Number(ll.lng) };
      if (capas[k]) capas[k].mover(pos);
      else { capas[k] = new Marcador(pos, pinHTML(color, html, tam)); capas[k].setMap(mapa); }
      return pos;
    },
    encuadrar(pts, pad = {}) {
      if (!pts.length) return;
      if (pts.length === 1) { mapa.setCenter(pts[0]); mapa.setZoom(16); return; }
      const b = new g.LatLngBounds();
      pts.forEach((p) => b.extend(p));
      mapa.fitBounds(b, { top: pad.top ?? 40, right: pad.right ?? 40, bottom: pad.bottom ?? 40, left: pad.left ?? 40 });
      g.event.addListenerOnce(mapa, 'idle', () => { if (mapa.getZoom() > 17) mapa.setZoom(17); });
    },
  };
}

/* ---------- Leaflet (respaldo) ---------- */
function mapaLeaflet(el) {
  const L = window.L;
  const mapa = L.map(el, { zoomControl: false, attributionControl: true });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa);
  const capas = {}, lineas = {};
  return {
    tipo: 'leaflet',
    linea(k, path, color = '#e4126b') {
      if (!lineas[k]) {
        lineas[k] = [L.polyline([], { color: '#ffffff', weight: 9, opacity: 1 }).addTo(mapa), L.polyline([], { color, weight: 5, opacity: 0.95 }).addTo(mapa)];
      }
      lineas[k].forEach((l) => l.setLatLngs(path || []));
    },
    async ruta() { return { error: 'El mapa no es de Google (OpenStreetMap): no hay ruta por calles' }; },
    punto(k, ll, color, html, tam = 34) {
      if (!ll || ll.lat == null) return null;
      const pos = { lat: Number(ll.lat), lng: Number(ll.lng) };
      if (capas[k]) capas[k].setLatLng(pos);
      else capas[k] = L.marker(pos, { icon: L.divIcon({ className: '', html: pinHTML(color, html, tam), iconSize: [tam, tam], iconAnchor: [tam / 2, tam / 2] }) }).addTo(mapa);
      return pos;
    },
    encuadrar(pts, pad = {}) {
      if (!pts.length) return;
      if (pts.length === 1) { mapa.setView(pts[0], 16); return; }
      mapa.fitBounds(pts.map((p) => [p.lat, p.lng]), {
        paddingTopLeft: [pad.left ?? 40, pad.top ?? 40], paddingBottomRight: [pad.right ?? 40, pad.bottom ?? 40], maxZoom: 17,
      });
    },
  };
}

/** Crea el mapa en `el`. Regresa null si no hay ningún proveedor disponible. */
export async function crearMapa(el) {
  const { mapsKey } = await leerConfig();
  if (mapsKey) {
    try { await cargarGoogle(mapsKey); return mapaGoogle(el); } catch (e) { console.warn(e.message, '· usando OpenStreetMap'); }
  }
  return window.L ? mapaLeaflet(el) : null;
}