
-- El chat del pedido ahora también incluye al puesto (y a su propio repartidor): nadie ve el teléfono del cliente.
ALTER TABLE mensajes DROP CONSTRAINT IF EXISTS mensajes_de_check;
ALTER TABLE mensajes ADD CONSTRAINT mensajes_de_check CHECK (de IN ('cliente', 'repartidor', 'puesto'));
