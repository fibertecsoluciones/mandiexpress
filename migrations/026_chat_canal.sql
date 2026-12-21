-- El chat se reparte: lo que escribe el cliente va al puesto mientras preparan y al repartidor cuando ya lo lleva.
ALTER TABLE mensajes ADD COLUMN IF NOT EXISTS canal TEXT;
UPDATE mensajes SET canal = de WHERE canal IS NULL AND de <> 'cliente';
