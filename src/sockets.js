import { Server } from 'socket.io';
import { query } from './db.js';

let io = null;

/** Envía un evento a una sala. Seguro de llamar aunque Socket.IO no esté listo (p. ej. en scripts). */
export function emitir(sala, evento, data) {
  if (io) io.to(sala).emit(evento, data);
}

/** Cuántos repartidores (personas distintas) tienen la app abierta ahora mismo. */
export function repartidoresEnLinea() {
  if (!io) return 0;
  const ids = new Set();
  for (const sid of io.sockets.adapter.rooms.get('repartidores') || []) {
    const u = io.sockets.sockets.get(sid)?.request?.session?.usuario;
    if (u) ids.add(u.id);
  }
  return ids.size;
}

/** Puestos y repartidores con la app abierta ahora mismo: [{ id, rol }] sin repetir. */
export function enLinea() {
  if (!io) return [];
  const m = new Map();
  for (const [, sk] of io.sockets.sockets) {
    const u = sk.request?.session?.usuario;
    if (u && (u.rol === 'vendedor' || u.rol === 'repartidor')) m.set(u.id, u.rol);
  }
  return [...m].map(([id, rol]) => ({ id, rol }));
}

export function iniciarSockets(server, sessionMiddleware) {
  io = new Server(server);
  // Comparte la sesión de Express con Socket.IO para saber quién es cada vendedor o repartidor.
  io.engine.use(sessionMiddleware);

  io.on('connection', (socket) => {
    const usuario = socket.request.session?.usuario;

    socket.on('unirse', async (msg, ack) => {
      try {
        if (msg?.tipo === 'hoy') {
          socket.join('hoy');
        } else if (msg?.tipo === 'pedido' && typeof msg.token === 'string') {
          const r = await query('SELECT 1 FROM pedidos WHERE token = $1', [msg.token]);
          if (r.rowCount) socket.join(`pedido:${msg.token}`);
        } else if (msg?.tipo === 'llamado' && typeof msg.token === 'string') {
          const r = await query('SELECT 1 FROM llamados WHERE token = $1', [msg.token]);
          if (r.rowCount) socket.join(`llamado:${msg.token}`);
        } else if (msg?.tipo === 'puesto' && usuario?.rol === 'vendedor') {
          const r = await query('SELECT id FROM puestos WHERE usuario_id = $1', [usuario.id]);
          r.rows.forEach((p) => socket.join(`puesto:${p.id}`));
          socket.join(`usuario:${usuario.id}`);          // avisos personales (verificación)
        } else if (msg?.tipo === 'repartidores' && usuario?.rol === 'repartidor') {
          socket.join('repartidores');
          socket.join(`usuario:${usuario.id}`);          // avisos personales (saldo)
        } else if (msg?.tipo === 'admin' && usuario?.rol === 'admin') {
          socket.join('admin');
        }
        if (typeof ack === 'function') ack({ ok: true });
      } catch {
        if (typeof ack === 'function') ack({ ok: false });
      }
    });
  });
  return io;
}
