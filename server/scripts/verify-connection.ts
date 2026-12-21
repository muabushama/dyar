/**
 * Read-only verification of the authorized DYAR database.
 * Never prints passwords, full URLs, or secrets.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import {
  AUTHORIZED_PROJECT_REF,
  RETIRED_PROJECT_REF,
  assertAuthorizedDatabaseUrl,
  describeDatabaseUrl,
} from '../src/project.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, '..');
const rootDir = path.resolve(serverDir, '..');

dotenv.config({ path: path.join(serverDir, '.env') });

const ENV_KEYS = [
  'DATABASE_URL',
  'DATABASE_MIGRATION_URL',
  'DATABASE_RUNTIME_URL',
  'DATABASE_URL_POOLER',
  'DATABASE_POOLER_URL',
  'DYAR_API_PORT',
  'PORT',
  'CORS_ORIGIN',
  'DYAR_BOOTSTRAP_ADMIN_PASSWORD',
] as const;

function fileExists(relativeFromRoot: string): boolean {
  return existsSync(path.join(rootDir, relativeFromRoot));
}

function summarizeUrl(name: string, raw: string | undefined) {
  if (!raw) {
    return { name, present: false };
  }
  const meta = describeDatabaseUrl(raw);
  return {
    name,
    present: true,
    host: meta.host,
    port: meta.port,
    database: meta.database,
    user: meta.user,
    sslmode: meta.sslmode,
    projectRef: meta.projectRef,
    authorized: meta.isAuthorized,
    retired: meta.isRetired,
    icheck: meta.isIcheck,
  };
}

async function probe(raw: string) {
  const meta = assertAuthorizedDatabaseUrl(raw);
  const pool = new pg.Pool({
    host: meta.host,
    port: meta.port,
    user: meta.user,
    password: decodeURIComponent(new URL(raw).password),
    database: meta.database,
    ssl: {
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
      servername: meta.host,
      ca: readFileSync(path.join(serverDir, 'certs/supabase-2021-ca.pem'), 'utf8'),
    },
    max: 1,
    connectionTimeoutMillis: 15_000,
  });
  try {
    const identity = await pool.query(`
      select
        current_database() as db,
        current_user as db_user,
        session_user as session_user,
        current_setting('server_version') as version,
        inet_server_addr()::text as server_addr,
        has_schema_privilege(current_user, 'public', 'CREATE') as public_create,
        has_schema_privilege(current_user, 'public', 'USAGE') as public_usage,
        now() as observed_at
    `);
    const tables = await pool.query<{ table_name: string; table_type: string }>(`
      select table_name, table_type
      from information_schema.tables
      where table_schema = 'public'
      order by table_type, table_name
    `);
    const migrations = await pool.query<{ version: string; applied_at: string }>(`
      select version, applied_at::text
      from public.dyar_schema_migrations
      order by version
    `).catch(() => ({ rows: [] as Array<{ version: string; applied_at: string }> }));
    return {
      ok: true,
      target: {
        host: meta.host,
        port: meta.port,
        database: meta.database,
        user: meta.user,
        projectRef: meta.projectRef,
      },
      identity: identity.rows[0],
      tableCount: tables.rowCount,
      tables: tables.rows,
      appliedMigrations: migrations.rows,
    };
  } finally {
    await pool.end();
  }
}

const envFiles = {
  'server/.env': fileExists('server/.env'),
  'server/.env.example': fileExists('server/.env.example'),
  '.env.local': fileExists('.env.local'),
  '.env.example': fileExists('.env.example'),
  '.env': fileExists('.env'),
};

const vars = Object.fromEntries(ENV_KEYS.map((key) => [key, Boolean(process.env[key])]));
const urls = [
  summarizeUrl('DATABASE_URL', process.env.DATABASE_URL),
  summarizeUrl('DATABASE_URL_POOLER', process.env.DATABASE_URL_POOLER),
  summarizeUrl('DATABASE_POOLER_URL', process.env.DATABASE_POOLER_URL),
];

const primary = process.env.DATABASE_URL;
const fallback = process.env.DATABASE_URL_POOLER || process.env.DATABASE_POOLER_URL || '';

if (!primary) {
  console.log(
    JSON.stringify(
      {
        ok: false,
        authorizedProject: AUTHORIZED_PROJECT_REF,
        retiredProject: RETIRED_PROJECT_REF,
        envFiles,
        vars,
        urls,
        error: 'DATABASE_URL is missing',
      },
      null,
      2
    )
  );
  process.exit(1);
}

try {
  const result = await probe(primary);
  console.log(
    JSON.stringify(
      {
        ...result,
        authorizedProject: AUTHORIZED_PROJECT_REF,
        retiredProject: RETIRED_PROJECT_REF,
        precedence: {
          primary: 'DATABASE_URL',
          fallback: fallback ? 'DATABASE_URL_POOLER or DATABASE_POOLER_URL' : null,
          dotenv: 'server/.env only (via server/src/config.ts)',
        },
        envFiles,
        vars,
        urls,
        used: 'DATABASE_URL',
      },
      null,
      2
    )
  );
} catch (error) {
  if (!fallback) {
    console.log(
      JSON.stringify(
        {
          ok: false,
          authorizedProject: AUTHORIZED_PROJECT_REF,
          retiredProject: RETIRED_PROJECT_REF,
          envFiles,
          vars,
          urls,
          used: 'DATABASE_URL',
          error: String((error as Error).message || error),
        },
        null,
        2
      )
    );
    process.exit(1);
  }
  try {
    const result = await probe(fallback);
    console.log(
      JSON.stringify(
        {
          ok: true,
          authorizedProject: AUTHORIZED_PROJECT_REF,
          retiredProject: RETIRED_PROJECT_REF,
          precedence: {
            primary: 'DATABASE_URL failed',
            fallback: 'DATABASE_URL_POOLER',
            dotenv: 'server/.env only (via server/src/config.ts)',
          },
          envFiles,
          vars,
          urls,
          used: 'DATABASE_URL_POOLER',
          primaryError: String((error as Error).message || error),
          probe: result,
        },
        null,
        2
      )
    );
  } catch (fallbackError) {
    console.log(
      JSON.stringify(
        {
          ok: false,
          authorizedProject: AUTHORIZED_PROJECT_REF,
          retiredProject: RETIRED_PROJECT_REF,
          envFiles,
          vars,
          urls,
          error: String((fallbackError as Error).message || fallbackError),
        },
        null,
        2
      )
    );
    process.exit(1);
  }
}
