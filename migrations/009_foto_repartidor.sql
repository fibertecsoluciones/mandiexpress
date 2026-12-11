-- Foto de cara del repartidor: el puesto la ve para saber a quién entregarle el pedido.
ALTER TABLE usuarios ADD COLUMN foto_id INT REFERENCES imagenes(id) ON DELETE SET NULL;
