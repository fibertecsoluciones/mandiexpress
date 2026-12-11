-- Cliente que no recibió un pedido ("no se presentó"): ya no puede pedir hasta que el admin lo desbloquee.
ALTER TABLE clientes ADD COLUMN bloqueado TIMESTAMPTZ;
ALTER TABLE clientes ADD COLUMN bloqueo_motivo TEXT;
-- Por qué se canceló un pedido: rechazado (puesto), cliente (antes de aceptarse), no_se_presento.
ALTER TABLE pedidos ADD COLUMN motivo_cancelacion TEXT;
-- Quién confirmó que el repartidor pagó los productos al puesto.
ALTER TABLE pedidos ADD COLUMN pagado_al_puesto TIMESTAMPTZ;
