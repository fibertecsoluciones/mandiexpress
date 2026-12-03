# Mandi Express

**Tu mandadito, ahorita.** Lo que se vende hoy en tu colonia: los vendedores publican sus productos, los clientes piden desde un link, el pedido llega por WhatsApp ya armado y los repartidores toman mandaditos con ubicación en vivo.

Stack: **Node + Express + PostgreSQL + Socket.IO**, frontend en **HTML, CSS y JS sin framework** (PWA). Listo para **Railway**.

## Qué incluye

| Rol | Ruta | Qué puede hacer |
| --- | --- | --- |
| Cliente | `/` y `/<link-del-puesto>` | Ver qué hay hoy, armar pedido, recoger o mandadito, enviarlo por WhatsApp |
| Cliente | `/p/<token>` | Seguimiento del pedido en vivo, con mapa del repartidor |
| Vendedor | `/vendedor` | Abrir/cerrar, aceptar y marcar listo, "hay / se acabó", precios, productos |
| Repartidor | `/repartidor` | Ver y tomar mandaditos, mapa, recoger, entregar; manda su ubicación |
| Admin | `/admin` | Usuarios, puestos, productos, pedidos del día, resumen para los grupos |

Todos los que no son clientes entran en `/login` con teléfono y PIN.

## Correr en tu computadora

Requisitos: Node 20.12 o mayor y PostgreSQL.

```bash
npm install
cp .env.example .env          # edita DATABASE_URL y SESSION_SECRET
createdb mandiexpress            # o créala desde tu cliente de PostgreSQL
npm run migrate               # crea las tablas
npm run seed:demo             # admin + 3 puestos de prueba + 1 repartidor
npm run dev                   # http://localhost:3000 (se reinicia al guardar)
```

Usuarios de prueba que crea `seed:demo`:

| Rol | Teléfono | PIN |
| --- | --- | --- |
| Admin | el de `ADMIN_TELEFONO` en `.env` | el de `ADMIN_PIN` |
| Vendedor (Tamales Doña Lupe) | 5500000001 | 1111 |
| Vendedor (Verduras Don Chuy) | 5500000002 | 2222 |
| Vendedor (Pan de Casa Mari) | 5500000003 | 3333 |
| Repartidor (Beto) | 5500000009 | 9999 |

Para probar el flujo completo abre tres ventanas (una en modo incógnito por rol): cliente en `/`, vendedor en `/vendedor` y repartidor en `/repartidor`.

> La ubicación del celular (GPS) solo funciona en `https://` o en `localhost`. Para probar en tu celular contra tu computadora usa la URL de Railway o un túnel (ngrok, cloudflared).

## Subir a Railway

1. Sube el proyecto a un repositorio de GitHub.
2. En Railway: **New Project → Deploy from GitHub repo** y elige el repo.
3. En el mismo proyecto: **New → Database → PostgreSQL**.
4. En el servicio de la app, pestaña **Variables**, agrega:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (referencia a la base)
   - `SESSION_SECRET` = una cadena larga y aleatoria
   - `BASE_URL` = la URL pública de la app (ver paso 5), sin `/` al final
   - `ENVIO_COSTO` = `25` (o lo que cobres por mandadito)
   - `ADMIN_TELEFONO`, `ADMIN_PIN`, `ADMIN_NOMBRE` = tu usuario de administrador
5. Pestaña **Settings → Networking → Generate Domain** para tener la URL pública. Ponla en `BASE_URL`.
6. Opcional: **Settings → Healthcheck Path** = `/salud`.
7. Cada despliegue corre `npm start`, que aplica las migraciones pendientes, crea tu administrador si no existe (con `ADMIN_TELEFONO` y `ADMIN_PIN`) y arranca el servidor. Cambiar `ADMIN_PIN` después no cambia el PIN de un admin que ya existe.
8. **No corras `seed:demo` en producción**: crea datos de prueba.

## Google Maps (opcional)

Sin clave, los mapas usan OpenStreetMap (gratis). Con clave, usan Google Maps; si Google falla, la app regresa sola a OpenStreetMap.

1. En Railway, servicio de la app → **Variables** → `GOOGLE_MAPS_KEY` = tu clave. **No la pongas en el código ni en GitHub.**
2. En Google Cloud Console → **APIs y servicios → Credenciales** → tu clave:
   - **Restricciones de aplicación:** *Sitios web*, y agrega `https://TU-DOMINIO.up.railway.app/*` (y `http://localhost:3000/*` para desarrollo).
   - **Restricciones de API:** solo *Maps JavaScript API*.
3. Activa la facturación del proyecto y pon una **alerta de presupuesto** (Facturación → Presupuestos y alertas).

La clave de un mapa web siempre es visible en el navegador; lo que la protege son las restricciones del paso 2.

**Rutas por calle (Routes API):** activa también *Routes API* en el mismo proyecto y agrégala a las restricciones de la clave. Solo el celular del repartidor calcula la ruta (al tomar el mandadito, al recogerlo y si se desvía más de 80 m, máximo una vez por minuto); el servidor la guarda y la comparte con el cliente. Sin Routes API la app sigue funcionando con distancia en línea recta.

## Estructura

```
src/
  server.js            Express, sesiones, seguridad, rutas y Socket.IO
  db.js                Conexión a PostgreSQL y transacciones
  sockets.js           Salas: hoy, puesto:<id>, pedido:<token>, repartidores
  util.js              Teléfonos, slugs, validación, errores
  middleware/auth.js   requiere('vendedor'), requiere('admin')…
  services/pedidos.js  Crear pedido, transiciones de estado, tomar mandadito
  routes/              auth, publico, vendedor, repartidor, admin
migrations/            SQL en orden; se aplican una sola vez
scripts/               migrate.js y seed.js
public/                Páginas, css/app.css, js/ (un archivo por pantalla), PWA
```

## API

| Método y ruta | Quién | Qué hace |
| --- | --- | --- |
| `GET /api/hoy?categoria=` | Público | Puestos y productos disponibles |
| `GET /api/puestos/:slug` | Público | Un puesto y su catálogo |
| `POST /api/pedidos` | Público | Crea el pedido; regresa folio, link de seguimiento y link de WhatsApp |
| `GET /api/seguimiento/:token` | Público (con token) | Estado, repartidor y última ubicación |
| `POST /api/auth/login` · `/logout` · `GET /yo` | Todos | Sesión con teléfono + PIN |
| `GET/PATCH /api/mi-puesto` | Vendedor | Ver y cambiar su puesto |
| `POST/PATCH /api/mi-puesto/productos` | Vendedor | Alta, precio, hay / se acabó, quitar |
| `GET /api/mi-puesto/pedidos` | Vendedor | Pedidos de hoy y los que siguen abiertos |
| `POST /api/mi-puesto/pedidos/:id/(aceptar\|listo\|entregado\|cancelar)` | Vendedor | Cambia el estado |
| `GET /api/mandaditos` | Repartidor | Disponibles, el suyo activo y lo ganado hoy |
| `POST /api/mandaditos/:id/(tomar\|recogido\|entregado)` | Repartidor | Toma y avanza el mandadito |
| `POST /api/mandaditos/ubicacion` | Repartidor | Su posición (cada 5 s mientras tiene mandadito) |
| `/api/admin/usuarios`, `/puestos`, `/puestos/:id/productos`, `/pedidos`, `/resumen` | Admin | Administración |

Estados del pedido: `enviado → aceptado → listo → en_camino → entregado` (o `listo → entregado` si es para recoger, y `cancelado` antes de estar listo).

## Decisiones importantes

- **Precios y totales se calculan en el servidor**, nunca se aceptan del navegador. Cada pedido guarda nombre y precio del momento.
- **Tomar un mandadito es una sola consulta atómica**: si dos repartidores tocan al mismo tiempo, solo uno lo obtiene.
- **Transiciones validadas** por rol, dueño del puesto o repartidor asignado, y estado actual.
- **Límites** contra abuso: 10 intentos de login y 8 pedidos por IP cada pocos minutos.
- **Sesiones** en PostgreSQL (`connect-pg-simple`), cookie `httpOnly`, `secure` en producción. PIN guardado con `bcrypt`.
- **Seguimiento privado**: el link del cliente usa un token aleatorio, no el número de pedido.
- **WhatsApp sin costo**: el cliente abre un link `wa.me` con el pedido escrito. Los avisos automáticos por WhatsApp necesitan la API de WhatsApp Business (fase 2).
- **Mapa**: Leaflet + OpenStreetMap. Si el tráfico crece mucho, cambia a un proveedor de mosaicos (MapTiler, Stadia) por la política de uso de OSM.

## Siguientes pasos sugeridos (fase 2)

- Notificaciones push (Web Push) para vendedores y repartidores.
- Fotos de productos (subida a un bucket: Cloudinary o S3 compatible).
- Pago en línea con Mercado Pago.
- Mensajes automáticos con la API de WhatsApp Business.
- App nativa para repartidores (ubicación en segundo plano).
- Calificaciones y varias colonias o localidades.
