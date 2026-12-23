-- Notificaciones push (llegan aunque Mandi esté cerrada o el celular bloqueado).
-- Una fila por navegador/celular suscrito; se liga al usuario (negocio/repartidor) o al pedido (cliente sin cuenta).
CREATE TABLE IF NOT EXISTS push_subs (
  id           SERIAL PRIMARY KEY,
  endpoint     TEXT NOT NULL UNIQUE,
  p256dh       TEXT NOT NULL,
  auth         TEXT NOT NULL,
  usuario_id   INT REFERENCES usuarios(id) ON DELETE CASCADE,
  pedido_token TEXT,
  creado       TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subs_usuario ON push_subs (usuario_id);
CREATE INDEX IF NOT EXISTS push_subs_pedido ON push_subs (pedido_token);
-- Ajustes que el servidor genera solo (por ejemplo, las llaves de las notificaciones)
CREATE TABLE IF NOT EXISTS ajustes (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);
