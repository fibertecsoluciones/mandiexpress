-- Secciones del menú (Hamburguesas, Hot dogs, Bebidas…). Vacío = "Menú".
ALTER TABLE productos ADD COLUMN IF NOT EXISTS seccion TEXT;
