-- Código de entrega: el cliente se lo dice al repartidor al recibir. Sin él, no se puede marcar "entregado".
-- Los pedidos que ya existían quedan sin código y se entregan como antes.
ALTER TABLE pedidos ADD COLUMN codigo_entrega CHAR(4);
ALTER TABLE pedidos ADD COLUMN codigo_intentos INT NOT NULL DEFAULT 0;
