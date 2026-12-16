-- 1. Pausar el puesto un rato (se reactiva solo)
ALTER TABLE puestos ADD COLUMN pausado_hasta TIMESTAMPTZ;

-- 2. Calificaciones del cliente al puesto y al repartidor (una por pedido)
CREATE TABLE calificaciones (
  pedido_id            INT PRIMARY KEY REFERENCES pedidos(id) ON DELETE CASCADE,
  puesto_id            INT REFERENCES puestos(id) ON DELETE CASCADE,
  repartidor_id        INT REFERENCES usuarios(id) ON DELETE SET NULL,
  estrellas_puesto     SMALLINT CHECK (estrellas_puesto BETWEEN 1 AND 5),
  estrellas_repartidor SMALLINT CHECK (estrellas_repartidor BETWEEN 1 AND 5),
  comentario           TEXT,
  creado               TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_calif_puesto ON calificaciones (puesto_id);
CREATE INDEX idx_calif_repartidor ON calificaciones (repartidor_id);

-- 3. Opciones por producto: [{ nombre, tipo: 'una'|'varias', obligatorio, opciones: [{ nombre, precio }] }]
ALTER TABLE productos ADD COLUMN opciones JSONB NOT NULL DEFAULT '[]';
-- Lo que eligió el cliente: [{ grupo, nombre, precio }]; el precio del renglón ya trae los extras
ALTER TABLE pedido_items ADD COLUMN opciones JSONB NOT NULL DEFAULT '[]';

-- 5. Chat cliente ↔ repartidor mientras el pedido está en curso
CREATE TABLE mensajes (
  id        SERIAL PRIMARY KEY,
  pedido_id INT NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
  de        TEXT NOT NULL CHECK (de IN ('cliente', 'repartidor')),
  texto     TEXT NOT NULL,
  creado    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_mensajes_pedido ON mensajes (pedido_id, id);

-- 7. Mandadito libre: "tráeme / llévame / cómprame" sin puesto de por medio.
-- Usa un puesto interno (es_libre) para no cambiar todo lo demás; no sale en listados.
ALTER TABLE puestos ADD COLUMN es_libre BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE pedidos ADD COLUMN tipo TEXT NOT NULL DEFAULT 'puesto' CHECK (tipo IN ('puesto', 'libre'));
ALTER TABLE pedidos ADD COLUMN mandado TEXT;              -- qué hay que hacer
ALTER TABLE pedidos ADD COLUMN recoger_dir TEXT;          -- dónde se recoge o se compra
ALTER TABLE pedidos ADD COLUMN recoger_lat NUMERIC(9,6);
ALTER TABLE pedidos ADD COLUMN recoger_lng NUMERIC(9,6);
ALTER TABLE pedidos ADD COLUMN compra_max NUMERIC(10,2);  -- hasta cuánto puede gastar el repartidor
ALTER TABLE pedidos ADD COLUMN compra_real NUMERIC(10,2); -- lo que gastó (con ticket)
