-- Visitas a las páginas públicas (sin datos personales): un contador por día, página y puesto.
-- pagina: inicio, puesto, registro, seguimiento, mis_pedidos y _total (todo el sitio).
-- unicos = personas distintas ese día (aproximado: se cuenta con una huella que no se guarda).
CREATE TABLE IF NOT EXISTS visitas (
  dia       DATE    NOT NULL,
  pagina    TEXT    NOT NULL,
  puesto_id INTEGER NOT NULL DEFAULT 0,
  vistas    INTEGER NOT NULL DEFAULT 0,
  unicos    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (dia, pagina, puesto_id)
);
