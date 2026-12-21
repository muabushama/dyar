import pg from 'pg';
import { config } from './config.js';
import { assertAuthorizedDatabaseUrl } from './project.js';

const { Pool, types } = pg;

types.setTypeParser(1082, (value) => value);
types.setTypeParser(1700, (value) => Number(value));
types.setTypeParser(20, (value) => value);

function poolFromUrl(connectionString: string) {
  const meta = assertAuthorizedDatabaseUrl(connectionString);
  const url = new URL(connectionString);
  return new Pool({
    host: meta.host,
    port: meta.port,
    user: meta.user,
    password: decodeURIComponent(url.password),
    database: meta.database,
    ssl: { rejectUnauthorized: false },
    max: 8,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 12_000,
  });
}

let pool = poolFromUrl(config.databaseUrl);
let usingPooler = false;

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<pg.QueryResult<T>> {
  return pool.query<T>(text, params);
}

export async function connectDatabase(): Promise<string> {
  try {
    await pool.query('select 1 as ok');
    return config.databaseUrl.includes('pooler.supabase.com') ? 'pooler' : 'direct';
  } catch (directError) {
    if (!config.databaseUrlPooler) {
      throw directError;
    }
    await pool.end().catch(() => undefined);
    pool = poolFromUrl(config.databaseUrlPooler);
    usingPooler = true;
    await pool.query('select 1 as ok');
    return 'pooler';
  }
}

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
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

export function isUsingPooler(): boolean {
  return usingPooler;
}

export async function closeDatabase(): Promise<void> {
  await pool.end();
}
