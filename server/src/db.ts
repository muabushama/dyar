import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from './config.js';
import { assertAuthorizedDatabaseUrl } from './project.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SUPABASE_CA_PATH = path.resolve(here, '../certs/supabase-2021-ca.pem');

function supabaseCa(): string {
  return readFileSync(SUPABASE_CA_PATH, 'utf8');
}

const { Pool, types } = pg;

types.setTypeParser(1082, (value) => value);
types.setTypeParser(1700, (value) => value);
types.setTypeParser(20, (value) => value);

export type DatabaseMode = 'migration' | 'runtime';

function poolFromUrl(connectionString: string) {
  const meta = assertAuthorizedDatabaseUrl(connectionString);
  const url = new URL(connectionString);
  return new Pool({
    host: meta.host,
    port: meta.port,
    user: meta.user,
    password: decodeURIComponent(url.password),
    database: meta.database,
    ssl: {
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
      servername: meta.host,
      ca: supabaseCa(),
    },
    max: 8,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 12_000,
  });
}

let mode: DatabaseMode = 'runtime';
let pool: pg.Pool | null = null;

function currentUrl(): string {
  if (mode === 'migration') {
    if (!config.databaseMigrationUrl) {
      throw new Error('Missing DATABASE_URL / DATABASE_MIGRATION_URL');
    }
    return config.databaseMigrationUrl;
  }
  if (!config.databaseRuntimeUrl) {
    throw new Error('Missing DATABASE_RUNTIME_URL for the dyar_runtime role');
  }
  const meta = assertAuthorizedDatabaseUrl(config.databaseRuntimeUrl);
  if (!meta.user.toLowerCase().startsWith('dyar_runtime.')) {
    throw new Error('DATABASE_RUNTIME_URL must use the dyar_runtime role');
  }
  return config.databaseRuntimeUrl;
}

function getPool(): pg.Pool {
  if (!pool) {
    pool = poolFromUrl(currentUrl());
  }
  return pool;
}

export async function switchDatabase(next: DatabaseMode): Promise<string> {
  if (pool) {
    await pool.end().catch(() => undefined);
    pool = null;
  }
  mode = next;
  pool = poolFromUrl(currentUrl());
  await pool.query('select 1 as ok');
  return currentUrl().includes('pooler.supabase.com') ? 'pooler' : 'direct';
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<pg.QueryResult<T>> {
  return getPool().query<T>(text, params);
}

export async function connectDatabase(): Promise<string> {
  if (config.databaseRuntimeUrl) {
    return switchDatabase('runtime');
  }
  return switchDatabase('migration');
}

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

export function currentDatabaseMode(): DatabaseMode {
  return mode;
}

export async function closeDatabase(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
