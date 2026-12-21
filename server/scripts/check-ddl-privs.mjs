import dotenv from 'dotenv';
import pg from 'pg';
import path from 'node:path';

const AUTHORIZED = 'jhifebtucmakeugwophu';
const RETIRED = 'scscsyshotnwjnunoswa';

dotenv.config({ path: path.resolve('d:/PIXEL01/DYAR/zip/server/.env') });
const raw = process.env.DATABASE_URL || process.env.DATABASE_URL_POOLER;
if (!raw) {
  throw new Error('DATABASE_URL is missing');
}
const u = new URL(raw);
const user = decodeURIComponent(u.username);
const host = u.hostname;
const combined = `${host} ${user}`.toLowerCase();
if (combined.includes(RETIRED)) {
  throw new Error(`Refusing connection: retired project ${RETIRED} must no longer be used.`);
}
if (!combined.includes(AUTHORIZED)) {
  throw new Error(`Refusing connection: expected DYAR project ${AUTHORIZED}.`);
}

const pool = new pg.Pool({
  host,
  port: Number(u.port) || 5432,
  user,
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
console.log(JSON.stringify({
  identity: r.rows[0],
  host,
  user,
  projectRef: AUTHORIZED,
}, null, 2));
await pool.end();
