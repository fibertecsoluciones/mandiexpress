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

// Las claves 'rep' (cliente) y 'yo' (repartidor) son la moto: llevan las ondas de "en vivo"
const CON_PULSO = new Set(['rep', 'yo']);
const pinHTML = (color, html, tam, pulso = false) =>
  `<div class="pin-mapa${pulso ? ' pulso' : ''}" style="width:${tam}px;height:${tam}px;background:${color};--c:${color}">${html}</div>`;

/** Mueve suave de `de` a `a` en `ms` milisegundos, llamando paso({lat,lng}) en cada cuadro. */
function animar(estado, de, a, ms, paso) {
  cancelAnimationFrame(estado.raf);
  if (!de || !ms || ms < 50 || matchMedia('(prefers-reduced-motion: reduce)').matches) { paso(a); return; }
  const t0 = performance.now();
  const cuadro = (t) => {
    const f = Math.min(1, (t - t0) / ms);
    paso({ lat: de.lat + (a.lat - de.lat) * f, lng: de.lng + (a.lng - de.lng) * f });
    if (f < 1) estado.raf = requestAnimationFrame(cuadro);
  };
  estado.raf = requestAnimationFrame(cuadro);
}

/* ---------- Google Maps ---------- */
function mapaGoogle(el) {
  const g = window.google.maps;
  const mapa = new g.Map(el, {
    center: { lat: 19.4326, lng: -99.1332 }, zoom: 15,
    disableDefaultUI: true, zoomControl: false, gestureHandling: 'greedy', clickableIcons: false,
    styles: [{ featureType: 'poi', stylers: [{ visibility: 'off' }] }, { featureType: 'transit', stylers: [{ visibility: 'off' }] }],
  });

  let tocado = 0;                                   // última vez que la persona movió el mapa con el dedo
  mapa.addListener('dragstart', () => { tocado = Date.now(); });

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
  const anim = {};

  const capas = {}, lineas = {};
  return {
    tipo: 'google',
    /** Dibuja (o actualiza) una línea. path = [[lat,lng],...]; vacío la borra. borde=false para la parte recorrida. */
    linea(k, path, color = '#e4126b', borde = true) {
      const pts = (path || []).map(([lat, lng]) => ({ lat, lng }));
      if (!lineas[k]) {
        lineas[k] = [
          ...(borde ? [new g.Polyline({ map: mapa, strokeColor: '#ffffff', strokeOpacity: 1, strokeWeight: 9, zIndex: 1, clickable: false })] : []),
          new g.Polyline({ map: mapa, strokeColor: color, strokeOpacity: borde ? 0.95 : 0.8, strokeWeight: borde ? 5 : 4, zIndex: borde ? 3 : 2, clickable: false }),
        ];
      }
      lineas[k].forEach((l) => l.setPath(pts));
    },
    /** Mantiene `pos` a la vista moviendo el mapa suave, salvo que la persona lo haya movido hace poco. */
    seguir(pos) {
      if (!pos || Date.now() - tocado < 20000) return;
      const b = mapa.getBounds(); if (!b) return;
      const ne = b.getNorthEast(), sw = b.getSouthWest();
      const mLat = (ne.lat() - sw.lat()) * 0.2, mLng = (ne.lng() - sw.lng()) * 0.2;
      const dentro = pos.lat < ne.lat() - mLat && pos.lat > sw.lat() + mLat * 2 && pos.lng < ne.lng() - mLng && pos.lng > sw.lng() + mLng;
      if (!dentro) mapa.panTo(pos);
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
    /** Pone o mueve un marcador. ms > 0 lo desliza suave hasta la nueva posición. */
    punto(k, ll, color, html, tam = 34, ms = 0) {
      if (!ll || ll.lat == null) return null;
      const pos = { lat: Number(ll.lat), lng: Number(ll.lng) };
      if (capas[k]) animar(anim[k] ||= {}, capas[k].pos, pos, ms, (p) => capas[k].mover(p));
      else { capas[k] = new Marcador(pos, pinHTML(color, html, tam, CON_PULSO.has(k))); capas[k].setMap(mapa); }
      return pos;
    },
    quitar(k) { if (capas[k]) { capas[k].setMap(null); delete capas[k]; delete anim[k]; } },
    /** Círculo de `radio` metros (ej. la zona de envío gratis de un puesto). */
    circulo(k, ll, radio, color = '#e4126b') {
      capas[`c:${k}`]?.setMap(null);
      capas[`c:${k}`] = new g.Circle({ map: mapa, center: { lat: Number(ll.lat), lng: Number(ll.lng) }, radius: radio,
        strokeColor: color, strokeWeight: 2, fillColor: color, fillOpacity: 0.12, clickable: false });
    },
    centro() { const c = mapa.getCenter(); return { lat: c.lat(), lng: c.lng() }; },
    centrar(ll, zoom) { mapa.setCenter({ lat: Number(ll.lat), lng: Number(ll.lng) }); if (zoom) mapa.setZoom(zoom); },
    alMover(cb) { mapa.addListener('dragstart', () => cb('inicio')); mapa.addListener('idle', () => cb('fin')); },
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
  const capas = {}, lineas = {}, anim = {};
  let tocado = 0;
  mapa.on('dragstart', () => { tocado = Date.now(); });
  return {
    tipo: 'leaflet',
    linea(k, path, color = '#e4126b', borde = true) {
      if (!lineas[k]) {
        lineas[k] = [
          ...(borde ? [L.polyline([], { color: '#ffffff', weight: 9, opacity: 1, interactive: false }).addTo(mapa)] : []),
          L.polyline([], { color, weight: borde ? 5 : 4, opacity: borde ? 0.95 : 0.8, interactive: false }).addTo(mapa),
        ];
      }
      lineas[k].forEach((l) => l.setLatLngs(path || []));
    },
    seguir(pos) {
      if (!pos || Date.now() - tocado < 20000) return;
      if (!mapa.getBounds().pad(-0.2).contains([pos.lat, pos.lng])) mapa.panTo([pos.lat, pos.lng], { animate: true });
    },
    async ruta() { return { error: 'El mapa no es de Google (OpenStreetMap): no hay ruta por calles' }; },
    punto(k, ll, color, html, tam = 34, ms = 0) {
      if (!ll || ll.lat == null) return null;
      const pos = { lat: Number(ll.lat), lng: Number(ll.lng) };
      if (capas[k]) { const de = capas[k].getLatLng(); animar(anim[k] ||= {}, { lat: de.lat, lng: de.lng }, pos, ms, (p) => capas[k].setLatLng(p)); }
      else capas[k] = L.marker(pos, { icon: L.divIcon({ className: '', html: pinHTML(color, html, tam, CON_PULSO.has(k)), iconSize: [tam, tam], iconAnchor: [tam / 2, tam / 2] }) }).addTo(mapa);
      return pos;
    },
    quitar(k) { if (capas[k]) { capas[k].remove(); delete capas[k]; delete anim[k]; } },
    circulo(k, ll, radio, color = '#e4126b') {
      capas[`c:${k}`]?.remove();
      capas[`c:${k}`] = L.circle([Number(ll.lat), Number(ll.lng)], { radius: radio, color, weight: 2, fillColor: color, fillOpacity: 0.12, interactive: false }).addTo(mapa);
    },
    centro() { const c = mapa.getCenter(); return { lat: c.lat, lng: c.lng }; },
    centrar(ll, zoom) { mapa.setView([Number(ll.lat), Number(ll.lng)], zoom || mapa.getZoom() || 16); },
    alMover(cb) { mapa.on('movestart', () => cb('inicio')); mapa.on('moveend', () => cb('fin')); },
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

/** Distancia en metros (línea recta). */
function distancia(a, b) {
  const R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
/**
 * Selector de ubicación con el pin fijo al centro: primero se elige el pueblo (el mapa brinca ahí),
 * luego se mueve el mapa hasta que el pin quede encima. Avisa si el punto queda fuera de la zona.
 * Regresa { valor(), movido(), irA(), enZona() } o null si no hay mapa.
 */
export async function elegirUbicacion(contenedor, { inicial = null, alCambiar = () => {}, texto = 'Mueve el mapa hasta que el pin quede sobre tu puesto.', conGps = true, gpsTexto = '📍 Usar mi ubicación', fueraTexto = 'Todavía no llegamos hasta ahí: mueve el pin.' } = {}) {
  const { centro, zonas = [], radioZona = 3 } = await leerConfig();
  contenedor.innerHTML = `${zonas.length ? `<div class="pueblos" role="group" aria-label="Elige tu pueblo">${zonas.map((z, i) => `<button type="button" data-pueblo="${i}">${z.nombre.replace(/[<>&"]/g, '')}</button>`).join('')}<button type="button" data-pueblo="otro">Otro lugar cerca</button></div>` : ''}
    <div class="picker"><div class="lienzo"></div>
    <div class="pin-centro" aria-hidden="true"><span></span></div>
    <span class="zona-chip oculto" aria-live="polite"></span>
    ${conGps ? `<button type="button" class="out sm gps">${gpsTexto}</button>` : ''}</div>
    <p class="m picker-txt">${texto}</p>`;
  const caja = contenedor.querySelector('.picker');
  const m = await crearMapa(caja.querySelector('.lienzo'));
  if (!m) { contenedor.querySelector('.picker-txt').textContent = 'No se pudo cargar el mapa. Intenta de nuevo más tarde.'; return null; }
  let movido = !!inicial;
  const dentro = (p) => !zonas.length || zonas.some((z) => distancia(z, p) <= radioZona * 1000);
  const chip = caja.querySelector('.zona-chip');
  const revisar = () => {
    if (!zonas.length || !movido) return;
    const ok = dentro(m.centro());
    chip.classList.remove('oculto'); chip.classList.toggle('fuera', !ok);
    chip.textContent = ok ? 'Aquí entregamos' : fueraTexto;
  };
  m.centrar(inicial || zonas[0] || centro || { lat: 19.4326, lng: -99.1332 }, inicial ? 18 : 16);
  revisar();
  m.alMover((fase) => {
    caja.classList.toggle('moviendo', fase === 'inicio');
    if (fase === 'inicio') movido = true;
    if (fase === 'fin' && movido) { revisar(); alCambiar(m.centro()); }
  });
  contenedor.querySelector('.pueblos')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pueblo]'); if (!b) return;
    contenedor.querySelectorAll('[data-pueblo]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    if (b.dataset.pueblo === 'otro') {
      const c = { lat: zonas.reduce((s, z) => s + z.lat, 0) / zonas.length, lng: zonas.reduce((s, z) => s + z.lng, 0) / zonas.length };
      m.centrar(c, 13);
    } else m.centrar(zonas[Number(b.dataset.pueblo)], 16);
    contenedor.querySelector('.picker-txt').textContent = texto;
  });
  const btn = caja.querySelector('.gps');
  if (btn) btn.addEventListener('click', () => {
    if (!navigator.geolocation) return;
    btn.disabled = true; btn.textContent = 'Buscando…';
    navigator.geolocation.getCurrentPosition((p) => {
      movido = true;
      m.centrar({ lat: p.coords.latitude, lng: p.coords.longitude }, 18);
      revisar(); alCambiar(m.centro());
      btn.disabled = false; btn.textContent = gpsTexto;
    }, () => {
      btn.disabled = false; btn.textContent = gpsTexto;
      contenedor.querySelector('.picker-txt').textContent = 'No pudimos leer tu ubicación. Elige tu pueblo y mueve el mapa a mano.';
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  });
  // irA: centrar en un punto (por ejemplo, la ubicación actual del celular) y avisar el cambio
  return { valor: () => m.centro(), movido: () => movido, enZona: () => dentro(m.centro()), irA: (c) => { movido = true; m.centrar(c, 18); revisar(); alCambiar(m.centro()); } };
}
