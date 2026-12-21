import dotenv from 'dotenv';
import pg from 'pg';
import path from 'node:path';

dotenv.config({ path: path.resolve('d:/PIXEL01/DYAR/zip/server/.env') });
const raw = process.env.DATABASE_URL_POOLER || process.env.DATABASE_URL;
const u = new URL(raw);
const pool = new pg.Pool({
  host: u.hostname,
  port: Number(u.port) || 5432,
  user: decodeURIComponent(u.username),
  password: decodeURIComponent(u.password),
  database: u.pathname.replace(/^\//, '') || 'postgres',
  ssl: { rejectUnauthorized: false },
  max: 1,
});
const r = await pool.query(`
  select current_user, session_user,
         has_schema_privilege(current_user, 'public', 'CREATE') as public_create,
         has_schema_privilege(current_user, 'public', 'USAGE') as public_usage,
         has_database_privilege(current_user, current_database(), 'CREATE') as db_create
`);
let schemaTry = null;
try {
  await pool.query('create schema if not exists dyar_auth');
  schemaTry = { ok: true };
} catch (error) {
  schemaTry = { ok: false, error: String(error.message || error) };
}
console.log(JSON.stringify({ identity: r.rows[0], schemaTry }, null, 2));
await pool.end();
