-- Cocina de casa: porciones disponibles (NULL = sin límite). Al llegar a 0 el producto se cierra solo.
ALTER TABLE productos ADD COLUMN existencias NUMERIC(10,2) CHECK (existencias >= 0);
-- Rescate de cierre: lo que sobró, más barato, hasta cierta hora
ALTER TABLE productos ADD COLUMN oferta_precio NUMERIC(10,2) CHECK (oferta_precio >= 0);
ALTER TABLE productos ADD COLUMN oferta_hasta TIMESTAMPTZ;

-- Varios puestos en un solo envío: todos los pedidos del grupo apuntan al pedido principal (el que lleva el envío)
ALTER TABLE pedidos ADD COLUMN grupo_id INT;
CREATE INDEX idx_pedidos_grupo ON pedidos (grupo_id) WHERE grupo_id IS NOT NULL;

-- "¿Dónde anda el elotero?": vendedores que andan en ruta
ALTER TABLE puestos ADD COLUMN ambulante BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE ubicaciones_puesto (
  puesto_id   INT PRIMARY KEY REFERENCES puestos(id) ON DELETE CASCADE,
  lat         NUMERIC(9,6) NOT NULL,
  lng         NUMERIC(9,6) NOT NULL,
  activo      BOOLEAN NOT NULL DEFAULT true,
  actualizado TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- "Que pase por mi calle": el cliente llama al vendedor ambulante a su casa
CREATE TABLE llamados (
  id          SERIAL PRIMARY KEY,
  puesto_id   INT NOT NULL REFERENCES puestos(id) ON DELETE CASCADE,
  cliente_id  INT NOT NULL REFERENCES clientes(id),
  token       TEXT NOT NULL UNIQUE,
  direccion   TEXT NOT NULL,
  referencia  TEXT,
  nota        TEXT,
  lat         NUMERIC(9,6),
  lng         NUMERIC(9,6),
  estado      TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'voy', 'atendido', 'no_puedo', 'cancelado')),
  creado      TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_llamados_puesto ON llamados (puesto_id, estado);
