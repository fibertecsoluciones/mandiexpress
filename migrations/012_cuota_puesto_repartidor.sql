-- Mandi cobra $3 al puesto y $3 al repartidor por pedido (antes $6 solo al repartidor).
-- La parte del puesto se guarda en cada pedido; la del repartidor sigue en pedidos.servicio (va dentro del envío).
ALTER TABLE pedidos ADD COLUMN cuota_puesto NUMERIC(10,2) NOT NULL DEFAULT 0;
-- Ahora puede haber dos cuotas por pedido (una del repartidor y otra del puesto), pero nunca dos de la misma cuenta
DROP INDEX IF EXISTS uq_mov_cuota;
CREATE UNIQUE INDEX uq_mov_cuota_rep ON movimientos_saldo (pedido_id) WHERE tipo = 'cuota' AND repartidor_id IS NOT NULL;
CREATE UNIQUE INDEX uq_mov_cuota_puesto ON movimientos_saldo (pedido_id) WHERE tipo = 'cuota' AND puesto_id IS NOT NULL;
