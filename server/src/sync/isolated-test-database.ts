/**
 * Fail-closed identity for database-writing tests.
 * Production, retired, and icheck targets are never eligible.
 */
import pg from 'pg';
import {
  AUTHORIZED_PROJECT_REF,
  RETIRED_PROJECT_REF,
  describeDatabaseUrl,
} from '../project.js';
import {
  closeDatabase,
  resetDatabaseStateForTests,
  setPoolFactoryForTests,
  setRuntimeUrlOverrideForTests,
  type PoolLike,
} from '../db.js';
import { resetRuntimeReadyForTests } from '../readiness.js';

export const ISOLATED_TEST_DATABASE_NAME = 'dyar_isolated_test';
export const ISOLATED_TEST_FLAG = 'DYAR_ISOLATED_TEST_DATABASE';
export const ISOLATED_TEST_URL_ENV = 'DYAR_ISOLATED_TEST_DATABASE_URL';
export const ISOLATED_MIGRATE_URL_ENV = 'DYAR_ISOLATED_MIGRATE_URL';

const { Pool } = pg;

export function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1';
}

function looksLikeSupabaseHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return normalized.includes('supabase.co') || normalized.includes('supabase.com');
}

export function assertIsolatedTestDatabaseUrl(raw: string): {
  host: string;
  port: number;
  database: string;
  user: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Isolated test database URL is not a valid connection string.');
  }
  const meta = describeDatabaseUrl(raw);
  if (meta.isIcheck) {
    throw new Error('Refusing isolated test writes: icheck is not an isolated test database.');
  }
  if (meta.isRetired || meta.projectRef === RETIRED_PROJECT_REF) {
    throw new Error('Refusing isolated test writes: retired project is not an isolated test database.');
  }
  if (meta.isAuthorized || meta.projectRef === AUTHORIZED_PROJECT_REF) {
    throw new Error('Refusing isolated test writes: production DYAR database is not an isolated test database.');
  }
  if (looksLikeSupabaseHost(meta.host)) {
    throw new Error('Refusing isolated test writes: remote Supabase hosts are not an isolated test database.');
  }
  if (!isLoopbackHost(meta.host)) {
    throw new Error('Refusing isolated test writes: host must be loopback.');
  }
  if (meta.database !== ISOLATED_TEST_DATABASE_NAME) {
    throw new Error(`Refusing isolated test writes: database name must be ${ISOLATED_TEST_DATABASE_NAME}.`);
  }
  const user = meta.user.toLowerCase();
  if (!user.startsWith('dyar_runtime')) {
    throw new Error('Refusing isolated test writes: user must be dyar_runtime.');
  }
  if (user.includes(AUTHORIZED_PROJECT_REF) || user.includes(RETIRED_PROJECT_REF) || user.includes('icheck')) {
    throw new Error('Refusing isolated test writes: user identity is not isolated.');
  }
  return {
    host: meta.host,
    port: meta.port,
    database: meta.database,
    user: meta.user,
  };
}

/** Migrator may be local postgres; never production, never remote. */
export function assertIsolatedMigrateUrl(raw: string): ReturnType<typeof assertIsolatedTestDatabaseUrl> {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Isolated migrate URL is not a valid connection string.');
  }
  const meta = describeDatabaseUrl(raw);
  if (meta.isIcheck || meta.isRetired || meta.isAuthorized || meta.projectRef === AUTHORIZED_PROJECT_REF) {
    throw new Error('Refusing isolated migrate: production or retired identity is not allowed.');
  }
  if (looksLikeSupabaseHost(meta.host) || !isLoopbackHost(meta.host)) {
    throw new Error('Refusing isolated migrate: host must be loopback and not Supabase.');
  }
  if (meta.database !== ISOLATED_TEST_DATABASE_NAME) {
    throw new Error(`Refusing isolated migrate: database name must be ${ISOLATED_TEST_DATABASE_NAME}.`);
  }
  const user = meta.user.toLowerCase();
  if (user.includes(AUTHORIZED_PROJECT_REF) || user.includes(RETIRED_PROJECT_REF) || user.includes('icheck')) {
    throw new Error('Refusing isolated migrate: user identity is not isolated.');
  }
  return {
    host: meta.host,
    port: meta.port,
    database: meta.database,
    user: meta.user,
  };
}

export function assertIsolatedTestDatabaseAuthorized(env: NodeJS.ProcessEnv = process.env): string {
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing isolated test writes: NODE_ENV=production.');
  }
  if (env[ISOLATED_TEST_FLAG] !== '1') {
    throw new Error(
      `Refusing isolated test writes: set ${ISOLATED_TEST_FLAG}=1 and ${ISOLATED_TEST_URL_ENV} to an isolated loopback database.`
    );
  }
  const isolatedUrl = (env[ISOLATED_TEST_URL_ENV] || '').trim();
  if (!isolatedUrl) {
    throw new Error(`Refusing isolated test writes: ${ISOLATED_TEST_URL_ENV} is required.`);
  }
  const runtimeUrl = (env.DATABASE_RUNTIME_URL || '').trim();
  if (runtimeUrl && isolatedUrl === runtimeUrl) {
    throw new Error('Refusing isolated test writes: isolated URL must not be DATABASE_RUNTIME_URL.');
  }
  assertIsolatedTestDatabaseUrl(isolatedUrl);
  return isolatedUrl;
}

export function assertIsolatedLiveIdentity(row: {
  db_name?: string;
  db_user?: string;
  server_addr?: string | null;
}): void {
  const dbName = row.db_name || '';
  const dbUser = (row.db_user || '').toLowerCase();
  const serverAddr = (row.server_addr || '').replace(/^\[|\]$/g, '');
  if (dbName !== ISOLATED_TEST_DATABASE_NAME) {
    throw new Error('Refusing isolated test writes: connected database name is not isolated.');
  }
  if (!dbUser.startsWith('dyar_runtime')) {
    throw new Error('Refusing isolated test writes: connected user is not dyar_runtime.');
  }
  if (dbUser.includes(AUTHORIZED_PROJECT_REF) || dbUser.includes(RETIRED_PROJECT_REF) || dbUser.includes('icheck')) {
    throw new Error('Refusing isolated test writes: connected user is not isolated.');
  }
  if (serverAddr && !isLoopbackHost(serverAddr)) {
    throw new Error('Refusing isolated test writes: connected server address is not loopback.');
  }
}

function isolatedPoolFactory(connectionString: string): PoolLike {
  const meta = assertIsolatedTestDatabaseUrl(connectionString);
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

export function attachIsolatedTestDatabase(env: NodeJS.ProcessEnv = process.env): string {
  const url = assertIsolatedTestDatabaseAuthorized(env);
  setRuntimeUrlOverrideForTests(url);
  setPoolFactoryForTests(isolatedPoolFactory);
  resetDatabaseStateForTests();
  resetRuntimeReadyForTests();
  return url;
}

function isolatedMigratePoolFactory(connectionString: string): PoolLike {
  const meta = assertIsolatedMigrateUrl(connectionString);
  const url = new URL(connectionString);
  return new Pool({
    host: meta.host,
    port: meta.port,
    user: meta.user,
    password: decodeURIComponent(url.password || ''),
    database: meta.database,
    ssl: false,
    max: 4,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 12_000,
  });
}

export function attachIsolatedMigrateDatabase(env: NodeJS.ProcessEnv = process.env): string {
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing isolated migrate: NODE_ENV=production.');
  }
  if (env[ISOLATED_TEST_FLAG] !== '1') {
    throw new Error(`Refusing isolated migrate: set ${ISOLATED_TEST_FLAG}=1.`);
  }
  const migrateUrl = (env[ISOLATED_MIGRATE_URL_ENV] || '').trim();
  if (!migrateUrl) {
    throw new Error(`Refusing isolated migrate: ${ISOLATED_MIGRATE_URL_ENV} is required.`);
  }
  if ((env.DATABASE_MIGRATION_URL || '').trim() === migrateUrl || (env.DATABASE_URL || '').trim() === migrateUrl) {
    throw new Error('Refusing isolated migrate: URL must not be the production migrator.');
  }
  assertIsolatedMigrateUrl(migrateUrl);
  setRuntimeUrlOverrideForTests(migrateUrl);
  setPoolFactoryForTests(isolatedMigratePoolFactory);
  resetDatabaseStateForTests();
  resetRuntimeReadyForTests();
  return migrateUrl;
}

export async function detachIsolatedTestDatabase(): Promise<void> {
  try {
    await closeDatabase();
  } finally {
    setPoolFactoryForTests(null);
    setRuntimeUrlOverrideForTests(null);
    resetDatabaseStateForTests();
    resetRuntimeReadyForTests();
  }
}
