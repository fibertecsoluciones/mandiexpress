/**
 * Interruptores de funciones. Para encender una en una versión futura, cambia su valor a true.
 *  - ambulantes: rutas del elotero (vendedores en ruta y "llámalo a tu calle").
 *  - mandaditoLibre: mandaditos que no son de un puesto (farmacia, paquetes…).
 *  - repartidorPropio: repartidor del puesto registrado con el código del puesto (esquema viejo).
 *  - piloto: cada cuenta empieza "en su bono": no ve su saldo ni la cuota (se descuenta sin mostrarse).
 *    Cuando se le acaba, le aparece "recarga" con los datos. Desde su primera recarga ve su saldo siempre.
 */
export const FUNCIONES = Object.freeze({
  ambulantes: false,
  mandaditoLibre: false,
  piloto: true,
  // Esquema viejo: el repartidor del puesto se registra con el código del puesto (con INE).
  // Apagado: el puesto que entrega con su gente usa "Yo los entrego" y el link de entrega.
  repartidorPropio: false,
});

/** Middleware: si la función está apagada, la ruta no existe. */
export const siFuncion = (clave) => (req, res, next) =>
  (FUNCIONES[clave] ? next() : res.status(404).json({ error: 'Esta función llega en la próxima versión' }));
