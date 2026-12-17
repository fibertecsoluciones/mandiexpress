// Contador de visitas a las páginas públicas, sin cookies ni datos personales.
// Cada visita suma en memoria y cada minuto se guarda en la tabla visitas (un renglón por día, página y puesto).
// "Únicos" se cuenta con una huella (IP + navegador + día) que solo vive en memoria y nunca se guarda.
// Si el servidor se reinicia a media jornada, alguien que ya vino ese día puede contarse otra vez: es aproximado.
import crypto from 'node:crypto';
import { query } from '../db.js';
import { TZ } from './pedidos.js';

const BOT = /bot|crawl|spider|slurp|facebookexternalhit|facebot|whatsapp|telegram|preview|curl|wget|python|headless|lighthouse/i;
const NO_PUESTO = new Set(['index', 'login', 'registro', 'admin', 'vendedor', 'repartidor', 'pedidos', 'seguimiento', 'puesto',
  'acceso', 'llamado', 'entrega', 'cerca', 'mandadito', 'salud', 'manifest', 'sw', 'favicon']);

const diaHoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

let dia = diaHoy();
let vistos = new Set();          // huellas ya contadas hoy (por página y en todo el sitio)
const recientes = new Map();     // huella → última visita (para "personas en los últimos 30 min")
let pendiente = new Map();       // `${dia}|${pagina}|${puesto}` → { v, u } aún sin guardar

/* slug → id de puesto, recargado cada minuto como máximo */
let slugs = new Map(), slugsAt = 0;
async function idDePuesto(slug) {
  if (Date.now() - slugsAt > 60_000 || !slugs.has(slug)) {
    if (Date.now() - slugsAt > 10_000) {
      slugsAt = Date.now();
      const { rows } = await query('SELECT id, slug FROM puestos');
      slugs = new Map(rows.map((r) => [r.slug, r.id]));
    }
  }
  return slugs.get(slug) || null;
}

function sumar(pagina, puesto, huella) {
  const k = `${dia}|${pagina}|${puesto}`;
  const x = pendiente.get(k) || { v: 0, u: 0 };
  x.v += 1;
  const kh = `${k}|${huella}`;
  if (!vistos.has(kh)) { vistos.add(kh); x.u += 1; }
  pendiente.set(k, x);
}

async function registrar(req, pagina, slug) {
  const hoy = diaHoy();
  if (hoy !== dia) { await guardarVisitas(); dia = hoy; vistos = new Set(); }
  const puesto = slug ? await idDePuesto(slug) : 0;
  if (slug && !puesto) return;                                     // no es un puesto que exista
  const huella = crypto.createHash('sha256').update(`${dia}|${req.ip}|${req.get('user-agent') || ''}`).digest('base64url').slice(0, 16);
  sumar(pagina, puesto, huella);
  sumar('_total', 0, huella);
  recientes.set(huella, Date.now());
}

/** Middleware: va después de la sesión y antes de servir las páginas. No cuenta al personal (sesión iniciada) ni a robots. */
export function contarVisitas(req, res, next) {
  if (req.method !== 'GET' || req.session?.usuario) return next();
  if (!(req.get('accept') || '').includes('text/html') || BOT.test(req.get('user-agent') || '')) return next();
  const p = req.path;
  let pagina = null, slug = null;
  if (p === '/' || p === '/index.html') pagina = 'inicio';
  else if (p === '/registro' || p === '/registro.html') pagina = 'registro';
  else if (p === '/pedidos' || p === '/pedidos.html') pagina = 'mis_pedidos';
  else if (/^\/p\/[^/]+$/.test(p)) pagina = 'seguimiento';
  else if (/^\/[a-z0-9-]+$/.test(p) && !NO_PUESTO.has(p.slice(1))) { pagina = 'puesto'; slug = p.slice(1); }
  if (pagina) registrar(req, pagina, slug).catch(() => {});
  next();
}

/** Guarda lo acumulado. Se llama cada minuto y antes de calcular estadísticas. */
export async function guardarVisitas() {
  if (!pendiente.size) return;
  const lote = pendiente; pendiente = new Map();
  for (const [k, { v, u }] of lote) {
    const [d, pagina, puesto] = k.split('|');
    try {
      await query(`INSERT INTO visitas (dia, pagina, puesto_id, vistas, unicos) VALUES ($1,$2,$3,$4,$5)
                   ON CONFLICT (dia, pagina, puesto_id) DO UPDATE SET vistas = visitas.vistas + EXCLUDED.vistas, unicos = visitas.unicos + EXCLUDED.unicos`,
        [d, pagina, Number(puesto), v, u]);
    } catch { /* si la base no responde, se pierde ese minuto: no es grave */ }
  }
}

/** Personas distintas que abrieron una página pública en los últimos 30 minutos. */
export function visitantesRecientes() {
  const lim = Date.now() - 30 * 60_000;
  for (const [h, t] of recientes) if (t < lim) recientes.delete(h);
  return recientes.size;
}
