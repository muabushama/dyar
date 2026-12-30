/**
 * Fail-closed identity for database-writing tests.
 * Production, retired, and icheck targets are never eligible.
 */
import pg from 'pg';
import {
  closeDatabase,
  resetDatabaseStateForTests,
  setPoolFactoryForTests,
  setRuntimeUrlOverrideForTests,
  type PoolLike,
} from '../db.js';
import { resetRuntimeReadyForTests } from '../readiness.js';
import {
  ISOLATED_MIGRATE_URL_ENV,
  ISOLATED_TEST_FLAG,
  assertIsolatedMigrateUrl,
  assertIsolatedTestDatabaseAuthorized,
  assertIsolatedTestDatabaseUrl,
} from './isolated-identity.js';

export {
  ISOLATED_MIGRATE_URL_ENV,
  ISOLATED_TEST_DATABASE_NAME,
  ISOLATED_TEST_FLAG,
  ISOLATED_TEST_URL_ENV,
  LOCAL_DEV_DATABASE_NAME,
  LOCAL_LOOPBACK_DATABASE_NAMES,
  assertIsolatedLiveIdentity,
  assertIsolatedMigrateUrl,
  assertIsolatedTestDatabaseAuthorized,
  assertIsolatedTestDatabaseUrl,
  assertLocalLoopbackRuntimeUrl,
  isLoopbackHost,
  isolatedRuntimeEnabled,
} from './isolated-identity.js';

const { Pool } = pg;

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
  const productionMigrator = (env.DATABASE_MIGRATION_URL || '').trim() || (env.DATABASE_URL || '').trim();
  if (productionMigrator && migrateUrl === productionMigrator) {
    try {
      assertIsolatedMigrateUrl(productionMigrator);
    } catch {
      throw new Error('Refusing isolated migrate: URL must not be the production migrator.');
    }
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
