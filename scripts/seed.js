// Crea el administrador (desde .env o variables de Railway) si no existe; si ya existe no cambia su PIN.
// Se corre en cada `npm start`, así que es seguro repetirlo. Con --demo agrega vendedores, puestos y un repartidor de prueba.
import bcrypt from 'bcryptjs';
import { pool } from '../src/db.js';
import { normalizarTelefono } from '../src/util.js';

const demo = process.argv.includes('--demo');

async function usuario(rol, nombre, telefono, pin) {
  const tel = normalizarTelefono(telefono);
  const hash = await bcrypt.hash(String(pin), 10);
  const { rows } = await pool.query(
    `INSERT INTO usuarios (rol, nombre, telefono, pin_hash) VALUES ($1,$2,$3,$4)
     ON CONFLICT (telefono) DO UPDATE SET nombre = EXCLUDED.nombre, pin_hash = EXCLUDED.pin_hash, activo = true RETURNING id`,
    [rol, nombre, tel, hash],
  );
  console.log(demo ? `${rol}: ${nombre} · tel ${tel} · PIN ${pin}` : `${rol} listo: ${nombre} · tel ${tel}`);
  return rows[0].id;
}

async function puesto(usuarioId, p, productos) {
  const { rows } = await pool.query(
    `INSERT INTO puestos (usuario_id, nombre, slug, categoria, horario, abierto_hoy, lleva_domicilio, color, lat, lng)
     VALUES ($1,$2,$3,$4,$5,true,$6,$7,$8,$9)
     ON CONFLICT (slug) DO UPDATE SET nombre = EXCLUDED.nombre RETURNING id`,
    [usuarioId, p.nombre, p.slug, p.categoria, p.horario, p.domicilio, p.color, p.lat, p.lng],
  );
  const id = rows[0].id;
  const ya = await pool.query('SELECT count(*)::int AS n FROM productos WHERE puesto_id = $1', [id]);
  if (ya.rows[0].n === 0) {
    let orden = 0;
    for (const [nombre, precio, unidad = 'pieza'] of productos) {
      await pool.query(
        'INSERT INTO productos (puesto_id, nombre, precio, unidad, orden) VALUES ($1,$2,$3,$4,$5)',
        [id, nombre, precio, unidad, orden++],
      );
    }
  }
}

const { ADMIN_NOMBRE = 'Admin', ADMIN_TELEFONO, ADMIN_PIN } = process.env;
if (!ADMIN_TELEFONO || !ADMIN_PIN) {
  console.log('Sin ADMIN_TELEFONO / ADMIN_PIN: no se crea administrador');
  await pool.end();
  process.exit(0);
}
await usuario('admin', ADMIN_NOMBRE, ADMIN_TELEFONO, ADMIN_PIN);

if (demo) {
  // Coordenadas de ejemplo; cámbialas por las de tu colonia.
  const lat = 19.4326, lng = -99.1332;
  const lupe = await usuario('vendedor', 'Doña Lupe', '5500000001', '1111');
  await puesto(lupe, { nombre: 'Tamales Doña Lupe', slug: 'dona-lupe', categoria: 'comida', horario: '7:00 a 11:00', domicilio: true, color: '#c2410c', lat: lat + 0.002, lng: lng + 0.001 },
    [['Tamal verde', 18], ['Tamal rojo', 18], ['Tamal de rajas', 20], ['Champurrado', 20]]);
  const chuy = await usuario('vendedor', 'Don Chuy', '5500000002', '2222');
  await puesto(chuy, { nombre: 'Verduras Don Chuy', slug: 'don-chuy', categoria: 'verdura', horario: '8:00 a 15:00', domicilio: true, color: '#1f8a57', lat: lat - 0.001, lng: lng + 0.003 },
    [['Jitomate', 28, 'kg'], ['Cebolla', 22, 'kg'], ['Aguacate', 12], ['Cilantro (manojo)', 8]]);
  const mari = await usuario('vendedor', 'Mari', '5500000003', '3333');
  await puesto(mari, { nombre: 'Pan de Casa Mari', slug: 'pan-mari', categoria: 'pan', horario: '17:00 a 20:00', domicilio: false, color: '#a16207', lat: lat + 0.001, lng: lng - 0.002 },
    [['Concha', 10], ['Cuernito', 12], ['Rebanada de pay de queso', 35]]);
  const beto = await usuario('repartidor', 'Beto', '5500000009', '9999');
  // Saldo de bienvenida del repartidor de prueba (una sola vez)
  await pool.query(
    `INSERT INTO movimientos_saldo (repartidor_id, tipo, monto, nota)
     SELECT $1, 'bono', 100, 'Bono de bienvenida' WHERE NOT EXISTS (SELECT 1 FROM movimientos_saldo WHERE repartidor_id = $1 AND tipo = 'bono')`, [beto]);
  // Bono de bienvenida de los puestos de prueba (una sola vez)
  await pool.query(`INSERT INTO movimientos_saldo (puesto_id, tipo, monto, nota)
                    SELECT p.id, 'bono', 100, 'Bono de bienvenida' FROM puestos p
                     WHERE NOT EXISTS (SELECT 1 FROM movimientos_saldo m WHERE m.puesto_id = p.id AND m.tipo = 'bono')`);
  // Doña Lupe recibe transferencias (datos de ejemplo)
  await pool.query(`UPDATE puestos SET pago_titular = 'Guadalupe Pérez', pago_banco = 'BBVA', pago_cuenta = '012180001234567891'
                     WHERE slug = 'dona-lupe' AND pago_cuenta IS NULL`);
}

await pool.end();
console.log('Listo');
