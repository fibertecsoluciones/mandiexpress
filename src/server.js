import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import session from 'express-session';
import pgSession from 'connect-pg-simple';
import helmet from 'helmet';
import { pool } from './db.js';
import { iniciarSockets } from './sockets.js';
import auth from './routes/auth.js';
import publico from './routes/publico.js';
import vendedor from './routes/vendedor.js';
import repartidor from './routes/repartidor.js';
import admin from './routes/admin.js';
import anuncios from './routes/anuncios.js';
import integracion from './routes/integracion.js';
import { vigilarExclusivos, cerrarEntregasViejas } from './services/pedidos.js';
import { vigilarRecordatorios, clavePublica, guardarSuscripcion } from './services/push.js';
import { servirImagen, servirFotoPersona, servirImagenPrivada } from './services/imagenes.js';
import { limpiarComprobantes } from './services/saldo.js';
import { FUNCIONES } from './funciones.js';
import entrega from './routes/entrega.js';
import { requiere } from './middleware/auth.js';
import { contarVisitas, guardarVisitas } from './services/visitas.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const pub = path.join(dir, '..', 'public');
const prod = process.env.NODE_ENV === 'production' || !!process.env.RAILWAY_ENVIRONMENT;

if (!process.env.SESSION_SECRET) {
  console.error('Falta la variable SESSION_SECRET');
  process.exit(1);
}

const app = express();
app.set('trust proxy', 1); // Railway pone un proxy delante: necesario para cookies seguras y rate limit por IP
app.disable('x-powered-by');

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      'default-src': ["'self'"],
      // Google Maps necesita 'unsafe-eval' y blob: según su guía de CSP
      'script-src': ["'self'", 'https://unpkg.com', 'https://*.googleapis.com', 'https://*.gstatic.com', '*.google.com', "'unsafe-eval'", 'blob:'],
      'style-src': ["'self'", "'unsafe-inline'", 'https://unpkg.com', 'https://fonts.googleapis.com'],
      'font-src': ["'self'", 'https://fonts.gstatic.com'],
      'img-src': ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org', 'https://*.googleapis.com', 'https://*.gstatic.com', '*.google.com', '*.googleusercontent.com'],
      'connect-src': ["'self'", 'ws:', 'wss:', 'https://unpkg.com', 'https://*.googleapis.com', '*.google.com', 'https://*.gstatic.com', 'data:', 'blob:'],
      'frame-src': ['*.google.com'],
      'worker-src': ["'self'", 'blob:'],
      'upgrade-insecure-requests': prod ? [] : null,
    },
  },
}));
app.use(['/api/auth/registro', '/api/auth/verificacion'], express.json({ limit: '1600kb' }));   // trae la INE, la selfie con INE y la foto del repartidor
app.use(['/api/mi-puesto/recargas', '/api/mandaditos/recargas'], express.json({ limit: '700kb' }));   // trae el comprobante
app.use(express.json({ limit: '50kb' }));

const PgStore = pgSession(session);
const sesion = session({
  store: new PgStore({ pool, createTableIfMissing: true }),
  name: 'mandi.sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: prod, maxAge: 30 * 24 * 60 * 60 * 1000 },
});
app.use(sesion);
app.use(contarVisitas);   // visitas a las páginas públicas (sin cookies; no cuenta al personal ni a robots)

/* ---------- API ---------- */
app.get('/salud', (req, res) => res.json({ ok: true }));
/* Notificaciones push: llave pública y suscripción de este celular (negocio/repartidor por su sesión, cliente por su pedido) */
app.get('/api/push/clave', async (req, res) => { try { res.json({ clave: await clavePublica() }); } catch { res.status(503).json({ error: 'Avisos no disponibles' }); } });
app.post('/api/push/suscribir', express.json({ limit: '8kb' }), async (req, res) => {
  const s = req.body?.sub, token = typeof req.body?.token === 'string' ? req.body.token.slice(0, 80) : null;
  if (!s?.endpoint || !/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) return res.status(400).json({ error: 'Suscripción inválida' });
  const u = req.session?.usuario;
  try { await guardarSuscripcion(s, { usuarioId: u && !req.session.admin ? u.id : null, token }); res.json({ ok: true }); }
  catch { res.status(500).json({ error: 'No se pudo guardar' }); }
});
app.use('/api/auth', auth);
app.use('/api/mi-puesto', vendedor);
app.use('/api/mandaditos', repartidor);
app.use('/api/anuncios', anuncios);
app.use('/api/admin', admin);
app.use('/api/integracion', integracion);
app.use('/api/entrega', entrega);
app.use('/api', publico);
app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));

/* ---------- Páginas ---------- */
// maxAge 0: el navegador revisa con ETag si cambió; así una versión nueva nunca se mezcla con archivos viejos
app.get('/img/p/:id', servirImagen);   // fotos de productos (en la base de datos)
app.get('/img/r/:id', requiere(), servirFotoPersona);   // fotos de repartidores: solo con sesión
app.get('/img/a/:id', requiere('admin'), servirImagenPrivada);   // INE, selfie con INE y comprobantes: solo el admin
// Funciones apagadas: sus páginas mandan al inicio
const alInicio = (clave) => (req, res, next) => (FUNCIONES[clave] ? next() : res.redirect(302, '/'));
app.get(['/cerca', '/cerca.html', '/l/:token'], alInicio('ambulantes'));
app.get(['/mandadito', '/mandadito.html'], alInicio('mandaditoLibre'));
/* App de Android (Play Store): prueba que el dominio es nuestro. La huella SHA-256 va en la variable ANDROID_SHA256
   (Play Console → Integridad de la aplicación → Firma de apps; se pueden poner varias separadas por coma). */
app.get('/.well-known/assetlinks.json', (req, res) => {
  const huellas = (process.env.ANDROID_SHA256 || '').split(',').map((x) => x.trim()).filter(Boolean);
  res.json(huellas.length ? [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: process.env.ANDROID_PACKAGE || 'com.mandiexpress.app', sha256_cert_fingerprints: huellas },
  }] : []);
});
app.use(express.static(pub, { extensions: ['html'], maxAge: 0 }));
const pagina = (archivo) => (req, res) => res.sendFile(path.join(pub, archivo));
app.get('/p/:token', pagina('seguimiento.html'));
app.get('/a/:token', pagina('acceso.html'));
app.get('/l/:token', pagina('llamado.html'));
app.get('/e/:token', pagina('entrega.html'));
app.get('/:slug([a-z0-9-]+)', pagina('puesto.html'));

/* ---------- Errores ---------- */
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Error del servidor' : err.message });
});

const server = http.createServer(app);
iniciarSockets(server, sesion);

const port = Number(process.env.PORT || 3000);
vigilarExclusivos();
vigilarRecordatorios();   // avisos push de pedidos atorados
limpiarComprobantes(); setInterval(limpiarComprobantes, 6 * 60 * 60 * 1000).unref();
setInterval(() => cerrarEntregasViejas().catch(() => {}), 5 * 60 * 1000).unref();
setInterval(() => guardarVisitas().catch(() => {}), 60 * 1000).unref();
server.listen(port, () => console.log(`Mandi Express escuchando en http://localhost:${port}`));
