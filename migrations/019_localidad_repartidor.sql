-- Localidad donde vive el repartidor (por ahora solo Cuichapa o Tlacuilolapan).
-- Los que ya estaban registrados la eligen desde su panel ("Completa tu perfil").
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS localidad TEXT;
