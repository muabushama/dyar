import pg from 'pg';
import { config } from './config.js';
import { assertAuthorizedDatabaseUrl } from './project.js';
import { SUPABASE_CA_PEM } from './supabase-ca.js';
import {
  ISOLATED_MIGRATE_URL_ENV,
  assertIsolatedMigrateUrl,
  assertIsolatedTestDatabaseUrl,
  assertLocalLoopbackRuntimeUrl,
  isolatedRuntimeEnabled,
} from './sync/isolated-identity.js';

const { Pool, types } = pg;

types.setTypeParser(1082, (value) => value);
types.setTypeParser(1700, (value) => value);
types.setTypeParser(20, (value) => value);

export type DatabaseMode = 'migration' | 'runtime';

export type PoolLike = {
  query: (text: string, params?: unknown[]) => Promise<pg.QueryResult>;
  end: () => Promise<void>;
};

type PoolFactory = (connectionString: string) => PoolLike;

type DatabaseState = {
  mode: DatabaseMode;
  pool: PoolLike | null;
  inFlight: Promise<string> | null;
  inFlightMode: DatabaseMode | null;
  shuttingDown: boolean;
  endCount: number;
  createCount: number;
};

const STATE_KEY = Symbol.for('dyar.database.state');
const FACTORY_KEY = Symbol.for('dyar.database.poolFactory');
const URL_OVERRIDE_KEY = Symbol.for('dyar.database.runtimeUrlOverride');

function globalBag(): typeof globalThis & {
  [STATE_KEY]?: DatabaseState;
  [FACTORY_KEY]?: PoolFactory;
  [URL_OVERRIDE_KEY]?: string;
} {
  return globalThis as typeof globalThis & {
    [STATE_KEY]?: DatabaseState;
    [FACTORY_KEY]?: PoolFactory;
    [URL_OVERRIDE_KEY]?: string;
  };
}

function state(): DatabaseState {
  const bag = globalBag();
  if (!bag[STATE_KEY]) {
    bag[STATE_KEY] = {
      mode: 'runtime',
      pool: null,
      inFlight: null,
      inFlightMode: null,
      shuttingDown: false,
      endCount: 0,
      createCount: 0,
    };
  }
  return bag[STATE_KEY];
}

function isolatedPoolFactory(connectionString: string): PoolLike {
  const username = decodeURIComponent(new URL(connectionString).username).toLowerCase();
  const meta = username.startsWith('dyar_runtime')
    ? assertLocalLoopbackRuntimeUrl(connectionString)
    : assertIsolatedMigrateUrl(connectionString);
  const url = new URL(connectionString);
  return new Pool({
    host: meta.host,
    port: meta.port,
    user: meta.user,
    password: decodeURIComponent(url.password),
    database: meta.database,
    ssl: false,
    max: 8,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 12_000,
  });
}

function defaultPoolFactory(connectionString: string): PoolLike {
  if (isolatedRuntimeEnabled()) {
    return isolatedPoolFactory(connectionString);
  }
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
      ca: SUPABASE_CA_PEM,
    },
    max: 8,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 12_000,
  });
}

function activeFactory(): PoolFactory {
  return globalBag()[FACTORY_KEY] || defaultPoolFactory;
}

function currentUrl(mode: DatabaseMode): string {
  const override = globalBag()[URL_OVERRIDE_KEY];
  if (typeof override === 'string' && override) {
    return override;
  }
  if (isolatedRuntimeEnabled()) {
    if (mode === 'migration') {
      const migrateUrl = (process.env[ISOLATED_MIGRATE_URL_ENV] || '').trim();
      if (!migrateUrl) {
        throw new Error(`Missing ${ISOLATED_MIGRATE_URL_ENV} for isolated migrate`);
      }
      assertIsolatedMigrateUrl(migrateUrl);
      return migrateUrl;
    }
    if (!config.databaseRuntimeUrl) {
      throw new Error('Missing DATABASE_RUNTIME_URL for the dyar_runtime role');
    }
    const meta = assertLocalLoopbackRuntimeUrl(config.databaseRuntimeUrl);
    if (!meta.user.toLowerCase().startsWith('dyar_runtime')) {
      throw new Error('DATABASE_RUNTIME_URL must use the dyar_runtime role');
    }
    return config.databaseRuntimeUrl;
  }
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

function poolKind(url: string): string {
  return url.includes('pooler.supabase.com') ? 'pooler' : 'direct';
}

async function endPool(current: PoolLike | null): Promise<void> {
  if (!current) return;
  const s = state();
  s.endCount += 1;
  s.pool = null;
  await current.end().catch(() => undefined);
}

function createPool(mode: DatabaseMode): PoolLike {
  const s = state();
  s.createCount += 1;
  s.pool = activeFactory()(currentUrl(mode));
  return s.pool;
}

async function openMode(next: DatabaseMode): Promise<string> {
  const s = state();
  if (s.shuttingDown) {
    throw new Error('Database pool is closed');
  }
  if (s.mode === next && s.pool) {
    await s.pool.query('select 1 as ok');
    return poolKind(currentUrl(s.mode));
  }
  if (s.pool) {
    await endPool(s.pool);
  }
  s.mode = next;
  const pool = createPool(next);
  await pool.query('select 1 as ok');
  return poolKind(currentUrl(next));
}

function getPool(): PoolLike {
  const s = state();
  if (s.shuttingDown) {
    throw new Error('Database pool is closed');
  }
  if (!s.pool) {
    s.pool = createPool(s.mode);
  }
  return s.pool;
}

export async function switchDatabase(next: DatabaseMode): Promise<string> {
  const s = state();
  if (s.inFlight) {
    if (s.inFlightMode === next) return s.inFlight;
    return s.inFlight.then(() => switchDatabase(next));
  }
  const job = openMode(next);
  s.inFlight = job;
  s.inFlightMode = next;
  try {
    return await job;
  } finally {
    if (s.inFlight === job) {
      s.inFlight = null;
      s.inFlightMode = null;
    }
  }
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<pg.QueryResult<T>> {
  return getPool().query(text, params) as Promise<pg.QueryResult<T>>;
}

export async function connectDatabase(): Promise<string> {
  return switchDatabase('runtime');
}

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const pool = getPool();
  if (!('connect' in pool) || typeof (pool as pg.Pool).connect !== 'function') {
    throw new Error('Transactions require a PostgreSQL pool');
  }
  const client = await (pool as pg.Pool).connect();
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
  return state().mode;
}

export async function closeDatabase(): Promise<void> {
  const s = state();
  s.shuttingDown = true;
  s.inFlight = null;
  s.inFlightMode = null;
  await endPool(s.pool);
}

export function setPoolFactoryForTests(factory: PoolFactory | null): void {
  const bag = globalBag();
  if (factory) bag[FACTORY_KEY] = factory;
  else delete bag[FACTORY_KEY];
}

export function setRuntimeUrlOverrideForTests(url: string | null): void {
  const bag = globalBag();
  if (url) bag[URL_OVERRIDE_KEY] = url;
  else delete bag[URL_OVERRIDE_KEY];
}

export function resetDatabaseStateForTests(): void {
  const bag = globalBag();
  bag[STATE_KEY] = {
    mode: 'runtime',
    pool: null,
    inFlight: null,
    inFlightMode: null,
    shuttingDown: false,
    endCount: 0,
    createCount: 0,
  };
}

export function databasePoolStatsForTests(): { endCount: number; createCount: number; hasPool: boolean; mode: DatabaseMode } {
  const s = state();
  return { endCount: s.endCount, createCount: s.createCount, hasPool: Boolean(s.pool), mode: s.mode };
}
