/**
 * Interruptores de funciones. Para encender una en una versión futura, cambia su valor a true.
 *  - ambulantes: rutas del elotero (vendedores en ruta y "llámalo a tu calle").
 *  - mandaditoLibre: mandaditos que no son de un puesto (farmacia, paquetes…).
 *  - piloto: mientras les alcance el saldo, puestos y repartidores no ven la cuota ni su saldo
 *    (se descuenta del bono sin mostrarse). Cuando se les acaba, ven todo para recargar.
 */
export const FUNCIONES = Object.freeze({
  ambulantes: false,
  mandaditoLibre: false,
  piloto: true,
});

/** Middleware: si la función está apagada, la ruta no existe. */
export const siFuncion = (clave) => (req, res, next) =>
  (FUNCIONES[clave] ? next() : res.status(404).json({ error: 'Esta función llega en la próxima versión' }));
