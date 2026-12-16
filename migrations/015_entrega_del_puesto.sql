-- El puesto entrega con su gente (sin registrar repartidor): su precio de envío (0 = gratis)
ALTER TABLE puestos ADD COLUMN entrega_propia BOOLEAN NOT NULL DEFAULT false;

-- Pedido que entrega el puesto: link de entrega para quien lo lleva, su ubicación en vivo y reportes
ALTER TABLE pedidos ADD COLUMN entrega_puesto  BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE pedidos ADD COLUMN entrega_token   TEXT UNIQUE;
ALTER TABLE pedidos ADD COLUMN entrega_lat     DOUBLE PRECISION;
ALTER TABLE pedidos ADD COLUMN entrega_lng     DOUBLE PRECISION;
ALTER TABLE pedidos ADD COLUMN entrega_ubic_at TIMESTAMPTZ;
ALTER TABLE pedidos ADD COLUMN en_camino_at    TIMESTAMPTZ;
ALTER TABLE pedidos ADD COLUMN no_llego_at     TIMESTAMPTZ;
CREATE INDEX idx_pedidos_entrega_camino ON pedidos (en_camino_at) WHERE entrega_puesto AND estado = 'en_camino';
