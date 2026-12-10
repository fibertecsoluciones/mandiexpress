-- Envío según distancia: se guarda cuánto le toca al repartidor y cuántos km se estimaron.
ALTER TABLE pedidos
  ADD COLUMN envio_km        NUMERIC(6,1),    -- km por calle estimados (línea recta × 1.3)
  ADD COLUMN pago_repartidor NUMERIC(10,2);   -- parte del envío que gana el repartidor

-- Pedidos anteriores: el repartidor se quedaba con todo el envío
UPDATE pedidos SET pago_repartidor = envio WHERE modo = 'domicilio' AND pago_repartidor IS NULL;
