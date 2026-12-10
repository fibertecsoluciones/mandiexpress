-- Mandadito propio del puesto: un repartidor ligado a un puesto recibe primero los pedidos de ese puesto.

-- Repartidor que trabaja para un puesto (NULL = repartidor de Mandi para todos)
ALTER TABLE usuarios ADD COLUMN puesto_id INT REFERENCES puestos(id) ON DELETE SET NULL;

ALTER TABLE puestos
  ADD COLUMN envio_propio NUMERIC(10,2),   -- precio de envío del puesto cuando entrega su mandadito (NULL = el de Mandi)
  ADD COLUMN soltar_min   INT;             -- minutos para soltar el pedido a todos si su mandadito no lo toma (NULL = nunca solo)

-- Hasta cuándo el pedido es solo para el mandadito del puesto (NULL = para todos desde el inicio)
ALTER TABLE pedidos ADD COLUMN exclusivo_hasta TIMESTAMPTZ;
CREATE INDEX idx_pedidos_exclusivo ON pedidos (exclusivo_hasta) WHERE repartidor_id IS NULL;
