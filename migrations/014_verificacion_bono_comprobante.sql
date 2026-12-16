-- Verificación al registrarse: foto de la INE y selfie con la INE (privadas; se borran al aprobar o rechazar)
ALTER TABLE usuarios ADD COLUMN ine_foto_id   INT REFERENCES imagenes(id) ON DELETE SET NULL;
ALTER TABLE usuarios ADD COLUMN selfie_ine_id INT REFERENCES imagenes(id) ON DELETE SET NULL;

-- Comprobante de pago de cada recarga (se borra 30 días después de revisarla)
ALTER TABLE movimientos_saldo ADD COLUMN comprobante_id INT REFERENCES imagenes(id) ON DELETE SET NULL;

-- Bono por meta (ej. $100 al completar 10 pedidos): una sola vez por cuenta
ALTER TABLE movimientos_saldo DROP CONSTRAINT IF EXISTS movimientos_saldo_tipo_check;
ALTER TABLE movimientos_saldo ADD CONSTRAINT movimientos_saldo_tipo_check CHECK (tipo IN ('bono','recarga','cuota','ajuste','meta'));
CREATE UNIQUE INDEX uq_mov_meta_rep    ON movimientos_saldo (repartidor_id) WHERE tipo = 'meta' AND repartidor_id IS NOT NULL;
CREATE UNIQUE INDEX uq_mov_meta_puesto ON movimientos_saldo (puesto_id)     WHERE tipo = 'meta' AND puesto_id IS NOT NULL;
