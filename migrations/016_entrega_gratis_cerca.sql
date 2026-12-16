-- "Hoy no puedo, que lo lleve Mandi" en un pedido de envío gratis: el puesto le paga al repartidor
-- este envío (en efectivo, al entregarle el pedido). El cliente sigue sin pagar envío.
ALTER TABLE pedidos ADD COLUMN envio_puesto NUMERIC(10,2) NOT NULL DEFAULT 0;
