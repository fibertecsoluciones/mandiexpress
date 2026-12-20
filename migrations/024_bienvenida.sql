-- El admin marca cuándo le mandó la bienvenida (y el cartel) a cada negocio o repartidor nuevo.
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS bienvenida_at TIMESTAMPTZ;
