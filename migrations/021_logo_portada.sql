-- Logo y foto de portada de cada puesto (se ven en la lista de negocios y en su página).
ALTER TABLE puestos ADD COLUMN IF NOT EXISTS logo_id INTEGER;
ALTER TABLE puestos ADD COLUMN IF NOT EXISTS portada_id INTEGER;
