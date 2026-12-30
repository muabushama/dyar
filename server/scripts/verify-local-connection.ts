/**
 * Read-only verification of the local loopback databases.
 * Never prints passwords or full URLs. Never probes production Supabase.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import {
  ISOLATED_MIGRATE_URL_ENV,
  ISOLATED_TEST_URL_ENV,
  assertIsolatedMigrateUrl,
  assertLocalLoopbackRuntimeUrl,
} from '../src/sync/isolated-identity.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, '..');

dotenv.config({ path: path.join(serverDir, '.env') });
dotenv.config({ path: path.join(serverDir, '.env.local'), override: true });

function summarize(raw: string | undefined) {
  if (!raw) return { present: false };
  const url = new URL(raw);
  return {
    present: true,
    host: url.hostname,
    port: url.port || '5432',
    database: url.pathname.replace(/^\//, ''),
    user: decodeURIComponent(url.username),
  };
}

async function probe(raw: string, kind: 'runtime' | 'migrate') {
  const meta = kind === 'runtime' ? assertLocalLoopbackRuntimeUrl(raw) : assertIsolatedMigrateUrl(raw);
  const pool = new pg.Pool({
    host: meta.host,
    port: meta.port,
    user: meta.user,
    password: decodeURIComponent(new URL(raw).password),
    database: meta.database,
    ssl: false,
    max: 1,
    connectionTimeoutMillis: 8_000,
  });
  try {
    const identity = await pool.query(`
      select current_database() as db_name,
             current_user as db_user,
             current_setting('server_version') as version,
             inet_server_addr()::text as server_addr,
             has_schema_privilege(current_user, 'public', 'CREATE') as public_create
    `);
    const migrations = await pool.query<{ version: string }>(
      `select version from public.dyar_schema_migrations order by version`
    );
    return {
      ok: true,
      meta,
      identity: identity.rows[0],
      migrations: migrations.rows.map((row) => row.version),
    };
  } finally {
    await pool.end();
  }
}

const runtimeUrl = process.env.DATABASE_RUNTIME_URL || '';
const migrateUrl = process.env[ISOLATED_MIGRATE_URL_ENV] || '';
const testUrl = process.env[ISOLATED_TEST_URL_ENV] || '';

if (!runtimeUrl || !migrateUrl) {
  console.log(
    JSON.stringify(
      {
        ok: false,
        error: 'Missing DATABASE_RUNTIME_URL or DYAR_ISOLATED_MIGRATE_URL in server/.env.local',
        envLocal: existsSync(path.join(serverDir, '.env.local')),
      },
      null,
      2
    )
  );
  process.exit(1);
}

try {
  const runtime = await probe(runtimeUrl, 'runtime');
  const migrate = await probe(migrateUrl, 'migrate');
  const isolatedTest = testUrl ? await probe(testUrl, 'runtime') : { present: false };
  console.log(
    JSON.stringify(
      {
        ok: true,
        production: false,
        summarized: {
          DATABASE_RUNTIME_URL: summarize(runtimeUrl),
          DYAR_ISOLATED_MIGRATE_URL: summarize(migrateUrl),
          DYAR_ISOLATED_TEST_DATABASE_URL: summarize(testUrl),
        },
        runtime,
        migrate,
        isolatedTest,
      },
      null,
      2
    )
  );
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: String((error as Error).message || error) }, null, 2));
  process.exit(1);
}
