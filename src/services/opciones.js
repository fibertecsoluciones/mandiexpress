/**
 * Opciones por producto ("Salsa: verde o roja", "Extras: queso +$5").
 * Se guardan en productos.opciones como:
 *   [{ nombre: 'Salsa', tipo: 'una' | 'varias', obligatorio: true, opciones: [{ nombre: 'Verde', precio: 0 }] }]
 */
import { z } from 'zod';
import { HttpError } from '../util.js';

const opcion = z.object({
  nombre: z.string().trim().min(1, 'Cada opción necesita nombre').max(40),
  precio: z.coerce.number().min(0).max(1000).default(0),
  agotado: z.boolean().optional(),   // "se acabó" este sabor/opción; el puesto lo prende y apaga
});
export const esquemaGrupos = z.array(z.object({
  nombre: z.string().trim().min(1, 'Ponle nombre al grupo, ej. "Salsa"').max(40),
  tipo: z.enum(['una', 'varias']).default('una'),
  obligatorio: z.boolean().default(false),
  max: z.coerce.number().int().min(1).max(20).optional(),   // solo en 'varias': hasta cuántas (ej. 2 sabores)
  opciones: z.array(opcion).min(1, 'Cada grupo necesita al menos una opción').max(20),
})).max(8);

/** Revisa que no se repitan nombres y regresa los grupos limpios. */
export function limpiarGrupos(grupos) {
  const r = esquemaGrupos.safeParse(grupos);
  if (!r.success) throw new HttpError(400, r.error.issues[0].message);
  const g = r.data;
  const nombres = new Set();
  for (const x of g) {
    const k = x.nombre.toLowerCase();
    if (nombres.has(k)) throw new HttpError(400, `El grupo "${x.nombre}" está repetido`);
    nombres.add(k);
    const ops = new Set();
    for (const o of x.opciones) {
      if (ops.has(o.nombre.toLowerCase())) throw new HttpError(400, `"${o.nombre}" está repetida en ${x.nombre}`);
      ops.add(o.nombre.toLowerCase());
    }
  }
  return g;
}

/**
 * Lo que eligió el cliente, validado contra el producto. El precio sale de aquí, no del navegador.
 * `sel` = [{ grupo, opcion }]. Regresa { elegidas: [{ grupo, nombre, precio }], extra }.
 */
export function elegirOpciones(producto, sel = []) {
  const grupos = Array.isArray(producto.opciones) ? producto.opciones : [];
  const elegidas = [];
  for (const s of sel) {
    const g = grupos.find((x) => x.nombre === s.grupo);
    const o = g?.opciones.find((x) => x.nombre === s.opcion);
    if (!g || !o) throw new HttpError(409, `La opción "${s.opcion}" de ${producto.nombre} ya no existe. Vuelve a elegirla.`);
    if (o.agotado) throw new HttpError(409, `Se acabó ${o.nombre} de ${producto.nombre}. Elige otra opción.`);
    if (elegidas.some((e) => e.grupo === g.nombre && e.nombre === o.nombre)) continue;
    elegidas.push({ grupo: g.nombre, nombre: o.nombre, precio: Number(o.precio) || 0 });
  }
  for (const g of grupos) {
    const n = elegidas.filter((e) => e.grupo === g.nombre).length;
    if (g.obligatorio && !n) throw new HttpError(400, `Elige ${g.nombre.toLowerCase()} para ${producto.nombre}`);
    if (g.tipo === 'una' && n > 1) throw new HttpError(400, `En ${g.nombre} solo se elige una opción`);
    if (g.max && n > g.max) throw new HttpError(400, `En ${g.nombre} de ${producto.nombre} puedes elegir hasta ${g.max}`);
  }
  // Mismo orden que el puesto definió los grupos
  elegidas.sort((a, b) => grupos.findIndex((g) => g.nombre === a.grupo) - grupos.findIndex((g) => g.nombre === b.grupo));
  return { elegidas, extra: elegidas.reduce((s, e) => s + e.precio, 0) };
}

/** "Salsa: verde · Extras: queso, nopal" */
export const textoOpciones = (ops = []) => {
  const por = new Map();
  for (const o of ops) por.set(o.grupo, [...(por.get(o.grupo) || []), o.nombre]);
  return [...por].map(([g, n]) => `${g}: ${n.join(', ')}`).join(' · ');
};
