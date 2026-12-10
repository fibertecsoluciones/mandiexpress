-- Registro propio con validación del admin, fotos de productos y saldo del puesto.

-- Registro: los que se dan de alta solos quedan "pendiente" hasta que el admin los valide
ALTER TABLE usuarios
  ADD COLUMN estado TEXT NOT NULL DEFAULT 'aprobado' CHECK (estado IN ('pendiente','aprobado','rechazado')),
  ADD COLUMN vehiculo TEXT,                                               -- moto, bici, a pie, auto
  ADD COLUMN puesto_solicitado INT REFERENCES puestos(id) ON DELETE SET NULL,  -- mandadito que dice trabajar para un puesto
  ADD COLUMN registrado TIMESTAMPTZ;                                      -- cuándo se registró solo (NULL = lo creó el admin)

-- Código que el puesto le pasa a su mandadito para registrarse ligado a él
ALTER TABLE puestos ADD COLUMN codigo TEXT UNIQUE;
UPDATE puestos SET codigo = upper(substr(md5(random()::text || id::text || clock_timestamp()::text), 1, 6)) WHERE codigo IS NULL;

-- Fotos (en la base de datos: el disco de Railway se borra en cada deploy)
CREATE TABLE imagenes (
  id     SERIAL PRIMARY KEY,
  datos  BYTEA NOT NULL,
  tipo   TEXT NOT NULL,
  bytes  INT NOT NULL,
  creado TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE productos ADD COLUMN foto_id INT REFERENCES imagenes(id) ON DELETE SET NULL;

-- Saldo del puesto: paga la cuota de las entregas que hace su propio mandadito
ALTER TABLE movimientos_saldo
  ALTER COLUMN repartidor_id DROP NOT NULL,
  ADD COLUMN puesto_id INT REFERENCES puestos(id),
  ADD CONSTRAINT mov_una_cuenta CHECK ((repartidor_id IS NULL) <> (puesto_id IS NULL));
CREATE INDEX idx_mov_puesto ON movimientos_saldo (puesto_id, estado);

-- Bono de bienvenida para los puestos que ya existen
INSERT INTO movimientos_saldo (puesto_id, tipo, monto, nota)
SELECT id, 'bono', 100, 'Bono de bienvenida' FROM puestos;

-- Todo puesto nuevo nace con su código
ALTER TABLE puestos ALTER COLUMN codigo SET DEFAULT upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
