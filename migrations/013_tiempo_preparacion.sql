-- Al aceptar, el puesto dice en cuánto estará listo. El pedido les aparece a los repartidores
-- unos minutos antes (ANTICIPO_REPARTIDOR_MIN) para que lleguen justo cuando sale la comida.
ALTER TABLE pedidos ADD COLUMN listo_estimado TIMESTAMPTZ;
