-- Avisos del admin a negocios y repartidores: notificación + ventana en la app, y quién lo vio.
CREATE TABLE IF NOT EXISTS anuncios (
  id       SERIAL PRIMARY KEY,
  titulo   TEXT NOT NULL,
  mensaje  TEXT NOT NULL,
  destino  TEXT NOT NULL,              -- negocios | repartidores | todos | uno
  creado   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS anuncio_envios (
  anuncio_id  INT NOT NULL REFERENCES anuncios(id) ON DELETE CASCADE,
  usuario_id  INT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token       TEXT NOT NULL UNIQUE,     -- el celular lo regresa para confirmar que le llegó
  push        TEXT NOT NULL DEFAULT 'sin_avisos',   -- sin_avisos | enviado | recibido | fallo
  recibido    TIMESTAMPTZ,
  abierto     TIMESTAMPTZ,
  visto       TIMESTAMPTZ,
  enterado    TIMESTAMPTZ,
  PRIMARY KEY (anuncio_id, usuario_id)
);
CREATE INDEX IF NOT EXISTS anuncio_envios_usuario ON anuncio_envios (usuario_id) WHERE enterado IS NULL;
