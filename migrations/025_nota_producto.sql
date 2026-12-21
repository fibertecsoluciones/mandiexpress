-- Indicación del cliente por producto ("sin piel", "naturales, sin nada").
ALTER TABLE pedido_items ADD COLUMN IF NOT EXISTS nota TEXT;
