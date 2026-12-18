-- Descripción corta de cada producto (ingredientes, tamaño…), se ve debajo del nombre en el menú.
ALTER TABLE productos ADD COLUMN IF NOT EXISTS descripcion TEXT;
