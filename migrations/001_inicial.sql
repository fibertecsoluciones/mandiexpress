-- Mandi Express: esquema inicial

CREATE TYPE rol_usuario   AS ENUM ('admin','vendedor','repartidor');
CREATE TYPE estado_pedido AS ENUM ('enviado','aceptado','listo','en_camino','entregado','cancelado');
CREATE TYPE modo_entrega  AS ENUM ('recoger','domicilio');

CREATE TABLE usuarios (
  id          SERIAL PRIMARY KEY,
  rol         rol_usuario NOT NULL,
  nombre      TEXT NOT NULL,
  telefono    TEXT NOT NULL UNIQUE,
  pin_hash    TEXT NOT NULL,
  activo      BOOLEAN NOT NULL DEFAULT true,
  creado      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE puestos (
  id              SERIAL PRIMARY KEY,
  usuario_id      INT NOT NULL REFERENCES usuarios(id),
  nombre          TEXT NOT NULL,
  slug            TEXT NOT NULL UNIQUE,
  categoria       TEXT NOT NULL DEFAULT 'comida',
  horario         TEXT,
  abierto_hoy     BOOLEAN NOT NULL DEFAULT false,
  lleva_domicilio BOOLEAN NOT NULL DEFAULT true,
  color           TEXT NOT NULL DEFAULT '#b5135f',
  direccion       TEXT,
  lat             NUMERIC(9,6),
  lng             NUMERIC(9,6),
  activo          BOOLEAN NOT NULL DEFAULT true,
  creado          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE productos (
  id          SERIAL PRIMARY KEY,
  puesto_id   INT NOT NULL REFERENCES puestos(id) ON DELETE CASCADE,
  nombre      TEXT NOT NULL,
  precio      NUMERIC(10,2) NOT NULL CHECK (precio >= 0),
  unidad      TEXT NOT NULL DEFAULT 'pieza',
  foto_url    TEXT,
  disponible  BOOLEAN NOT NULL DEFAULT true,
  activo      BOOLEAN NOT NULL DEFAULT true,
  orden       INT NOT NULL DEFAULT 0
);

CREATE TABLE clientes (
  id          SERIAL PRIMARY KEY,
  nombre      TEXT NOT NULL,
  telefono    TEXT NOT NULL UNIQUE,
  direccion   TEXT,
  referencia  TEXT,
  lat         NUMERIC(9,6),
  lng         NUMERIC(9,6),
  creado      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE pedidos (
  id                SERIAL PRIMARY KEY,
  puesto_id         INT NOT NULL REFERENCES puestos(id),
  cliente_id        INT NOT NULL REFERENCES clientes(id),
  repartidor_id     INT REFERENCES usuarios(id),
  estado            estado_pedido NOT NULL DEFAULT 'enviado',
  modo              modo_entrega NOT NULL,
  metodo_pago       TEXT NOT NULL DEFAULT 'efectivo',
  subtotal          NUMERIC(10,2) NOT NULL,
  envio             NUMERIC(10,2) NOT NULL DEFAULT 0,
  total             NUMERIC(10,2) NOT NULL,
  direccion_entrega TEXT,
  referencia        TEXT,
  lat               NUMERIC(9,6),
  lng               NUMERIC(9,6),
  notas             TEXT,
  token             TEXT NOT NULL UNIQUE,
  creado            TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE pedido_items (
  id          SERIAL PRIMARY KEY,
  pedido_id   INT NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
  producto_id INT REFERENCES productos(id),
  nombre      TEXT NOT NULL,
  precio      NUMERIC(10,2) NOT NULL,
  unidad      TEXT NOT NULL DEFAULT 'pieza',
  cantidad    NUMERIC(8,2) NOT NULL CHECK (cantidad > 0),
  importe     NUMERIC(10,2) NOT NULL
);

CREATE TABLE pedido_eventos (
  id          SERIAL PRIMARY KEY,
  pedido_id   INT NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
  estado      estado_pedido NOT NULL,
  usuario_id  INT REFERENCES usuarios(id),
  creado      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ubicaciones (
  repartidor_id INT PRIMARY KEY REFERENCES usuarios(id),
  lat           NUMERIC(9,6) NOT NULL,
  lng           NUMERIC(9,6) NOT NULL,
  actualizado   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_productos_puesto  ON productos (puesto_id);
CREATE INDEX idx_pedidos_puesto    ON pedidos (puesto_id, estado);
CREATE INDEX idx_pedidos_rep       ON pedidos (repartidor_id, estado);
CREATE INDEX idx_pedidos_libres    ON pedidos (estado, modo) WHERE repartidor_id IS NULL;
CREATE INDEX idx_pedidos_creado    ON pedidos (creado);
