/**
 * Isolated loopback identity. Does not import db.ts (avoids a cycle with pool setup).
 * Production, retired, and icheck targets are never eligible.
 */
import {
  AUTHORIZED_PROJECT_REF,
  RETIRED_PROJECT_REF,
  describeDatabaseUrl,
} from '../project.js';

export const ISOLATED_TEST_DATABASE_NAME = 'dyar_isolated_test';
export const LOCAL_DEV_DATABASE_NAME = 'dyar_hr_dev';
export const LOCAL_LOOPBACK_DATABASE_NAMES = [ISOLATED_TEST_DATABASE_NAME, LOCAL_DEV_DATABASE_NAME] as const;
export const ISOLATED_TEST_FLAG = 'DYAR_ISOLATED_TEST_DATABASE';
export const ISOLATED_TEST_URL_ENV = 'DYAR_ISOLATED_TEST_DATABASE_URL';
export const ISOLATED_MIGRATE_URL_ENV = 'DYAR_ISOLATED_MIGRATE_URL';

export type LocalLoopbackDatabaseName = (typeof LOCAL_LOOPBACK_DATABASE_NAMES)[number];

function isLocalLoopbackDatabase(name: string): name is LocalLoopbackDatabaseName {
  return (LOCAL_LOOPBACK_DATABASE_NAMES as readonly string[]).includes(name);
}

function isIpv4Loopback(value: string): boolean {
  const parts = value.split('.');
  if (parts.length !== 4) return false;
  const octets = parts.map((part) => {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    return n;
  });
  if (octets.some((n) => n == null)) return false;
  return octets[0] === 127;
}

export function isLoopbackHost(host: string): boolean {
  let normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const cidr = normalized.match(/^(.+)\/(\d+)$/);
  if (cidr) {
    const prefix = Number(cidr[2]);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) return false;
    normalized = cidr[1];
  }
  if (normalized === 'localhost' || normalized === '::1') return true;
  const mapped = normalized.match(/^::ffff:(.+)$/);
  if (mapped) return isIpv4Loopback(mapped[1]);
  return isIpv4Loopback(normalized);
}

function looksLikeSupabaseHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return normalized.includes('supabase.co') || normalized.includes('supabase.com');
}

export function isolatedRuntimeEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== 'production' && env[ISOLATED_TEST_FLAG] === '1';
}

export function assertIsolatedTestDatabaseUrl(raw: string): {
  host: string;
  port: number;
  database: string;
  user: string;
} {
  try {
    new URL(raw);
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

function assertLoopbackNonProductionUrl(raw: string, label: string) {
  try {
    new URL(raw);
  } catch {
    throw new Error(`${label} URL is not a valid connection string.`);
  }
  const meta = describeDatabaseUrl(raw);
  if (meta.isIcheck || meta.isRetired || meta.isAuthorized || meta.projectRef === AUTHORIZED_PROJECT_REF) {
    throw new Error(`Refusing ${label}: production or retired identity is not allowed.`);
  }
  if (looksLikeSupabaseHost(meta.host) || !isLoopbackHost(meta.host)) {
    throw new Error(`Refusing ${label}: host must be loopback and not Supabase.`);
  }
  const user = meta.user.toLowerCase();
  if (user.includes(AUTHORIZED_PROJECT_REF) || user.includes(RETIRED_PROJECT_REF) || user.includes('icheck')) {
    throw new Error(`Refusing ${label}: user identity is not isolated.`);
  }
  return meta;
}

/** Runtime loopback: dyar_hr_dev (HR local) or dyar_isolated_test. Never production. */
export function assertLocalLoopbackRuntimeUrl(raw: string): ReturnType<typeof assertIsolatedTestDatabaseUrl> {
  const meta = assertLoopbackNonProductionUrl(raw, 'local loopback runtime');
  if (!isLocalLoopbackDatabase(meta.database)) {
    throw new Error(
      `Refusing local loopback runtime: database name must be ${LOCAL_LOOPBACK_DATABASE_NAMES.join(' or ')}.`
    );
  }
  const user = meta.user.toLowerCase();
  if (!user.startsWith('dyar_runtime')) {
    throw new Error('Refusing local loopback runtime: user must be dyar_runtime.');
  }
  return {
    host: meta.host,
    port: meta.port,
    database: meta.database,
    user: meta.user,
  };
}

/** Migrator may be local postgres against dyar_hr_dev or dyar_isolated_test; never production, never remote. */
export function assertIsolatedMigrateUrl(raw: string): ReturnType<typeof assertIsolatedTestDatabaseUrl> {
  const meta = assertLoopbackNonProductionUrl(raw, 'isolated migrate');
  if (!isLocalLoopbackDatabase(meta.database)) {
    throw new Error(
      `Refusing isolated migrate: database name must be ${LOCAL_LOOPBACK_DATABASE_NAMES.join(' or ')}.`
    );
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
    try {
      assertIsolatedTestDatabaseUrl(runtimeUrl);
    } catch {
      throw new Error('Refusing isolated test writes: isolated URL must not be DATABASE_RUNTIME_URL.');
    }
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
