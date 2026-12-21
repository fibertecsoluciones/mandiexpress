-- Promoción con fechas: el puesto pone precio especial "del 23 al 24 dic"; empieza y termina sola.
ALTER TABLE productos ADD COLUMN IF NOT EXISTS promo_precio NUMERIC(10,2);
ALTER TABLE productos ADD COLUMN IF NOT EXISTS promo_desde TIMESTAMPTZ;
ALTER TABLE productos ADD COLUMN IF NOT EXISTS promo_hasta TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS productos_promo ON productos (promo_hasta) WHERE promo_precio IS NOT NULL;
