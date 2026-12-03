// Corre los archivos de /migrations en orden, una sola vez cada uno.
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { pool } from '../src/db.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
  nombre TEXT PRIMARY KEY, aplicada TIMESTAMPTZ NOT NULL DEFAULT now())`);

const hechas = new Set((await pool.query('SELECT nombre FROM schema_migrations')).rows.map((r) => r.nombre));
const archivos = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();

for (const f of archivos) {
  if (hechas.has(f)) continue;
  const sql = await readFile(path.join(dir, f), 'utf8');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('INSERT INTO schema_migrations (nombre) VALUES ($1)', [f]);
    await client.query('COMMIT');
    console.log(`Migración aplicada: ${f}`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(`Error en ${f}:`, err.message);
    process.exit(1);
  } finally {
    client.release();
  }
}
console.log('Migraciones al día');
await pool.end();
