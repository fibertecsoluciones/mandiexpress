-- Ruta por calles que calcula el celular del repartidor (Google Routes) y se comparte con el cliente.
ALTER TABLE pedidos
  ADD COLUMN ruta             JSONB,         -- [[lat,lng], ...]
  ADD COLUMN ruta_tramo       TEXT,          -- 'puesto' (repartidor → puesto) o 'cliente' (→ casa)
  ADD COLUMN ruta_distancia   INT,           -- metros
  ADD COLUMN ruta_duracion    INT,           -- segundos
  ADD COLUMN ruta_actualizada TIMESTAMPTZ;
