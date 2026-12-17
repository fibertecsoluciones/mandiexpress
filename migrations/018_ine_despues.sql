-- La INE ya no se pide al registrarse: se pide después, desde el panel del puesto o del repartidor.
-- verificado_at: cuándo Mandi verificó la identidad · verificado_como: 'ine' (fotos) o 'persona' (lo vio en persona)
-- ine_nota: aviso cuando las fotos no sirvieron y hay que tomarlas otra vez
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS verificado_at   TIMESTAMPTZ;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS verificado_como TEXT;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS ine_nota        TEXT;
-- Quien ya está aprobado se registró con INE (o lo aprobaste antes): queda verificado
UPDATE usuarios SET verificado_at = now(), verificado_como = 'ine'
 WHERE verificado_at IS NULL AND (estado = 'aprobado' OR rol = 'admin');
