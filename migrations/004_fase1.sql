-- Fase 1: cuota de servicio, saldo del repartidor, pago por transferencia y link personal del cliente.

-- Cuota de servicio de Mandi (la paga el cliente en pedidos a domicilio) y pago por transferencia
ALTER TABLE pedidos
  ADD COLUMN servicio        NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN pago_confirmado BOOLEAN NOT NULL DEFAULT false;

-- El repartidor se queda con todo el envío
UPDATE pedidos SET pago_repartidor = envio WHERE modo = 'domicilio';

-- Datos para que el cliente le transfiera al puesto
ALTER TABLE puestos
  ADD COLUMN pago_banco   TEXT,
  ADD COLUMN pago_cuenta  TEXT,       -- CLABE, tarjeta o número de cuenta
  ADD COLUMN pago_titular TEXT;

-- Link personal del cliente (/a/<token>): entra sin escribir sus datos. Base para WhatsApp.
ALTER TABLE clientes ADD COLUMN token_acceso TEXT UNIQUE;
UPDATE clientes SET token_acceso = substr(md5(random()::text || id::text || clock_timestamp()::text), 1, 22)
 WHERE token_acceso IS NULL;

-- Saldo Mandi del repartidor: cada movimiento suma o resta. Saldo = suma de los aplicados.
CREATE TABLE movimientos_saldo (
  id            SERIAL PRIMARY KEY,
  repartidor_id INT NOT NULL REFERENCES usuarios(id),
  tipo          TEXT NOT NULL CHECK (tipo IN ('bono','recarga','cuota','ajuste')),
  monto         NUMERIC(10,2) NOT NULL,             -- positivo suma, negativo resta
  estado        TEXT NOT NULL DEFAULT 'aplicado' CHECK (estado IN ('pendiente','aplicado','rechazado')),
  pedido_id     INT REFERENCES pedidos(id),
  referencia    TEXT,                               -- folio o rastreo de la transferencia
  nota          TEXT,
  resuelto_por  INT REFERENCES usuarios(id),
  resuelto      TIMESTAMPTZ,
  creado        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_mov_rep ON movimientos_saldo (repartidor_id, estado);
CREATE INDEX idx_mov_pend ON movimientos_saldo (estado) WHERE estado = 'pendiente';
-- Una sola cuota por pedido, aunque se repita la petición
CREATE UNIQUE INDEX uq_mov_cuota ON movimientos_saldo (pedido_id) WHERE tipo = 'cuota';

-- Bono de bienvenida para los repartidores que ya existen
INSERT INTO movimientos_saldo (repartidor_id, tipo, monto, nota)
SELECT id, 'bono', 100, 'Bono de bienvenida' FROM usuarios WHERE rol = 'repartidor';
