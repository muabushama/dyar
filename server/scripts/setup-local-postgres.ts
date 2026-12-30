/**
 * Create an independent loopback PostgreSQL cluster for HR work.
 * Databases: dyar_hr_dev (app) and dyar_isolated_test (tests).
 * Never prints passwords. Never connects to production Supabase.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { upsertEnvFile } from '../src/env-file.ts';
import {
  ISOLATED_MIGRATE_URL_ENV,
  ISOLATED_TEST_DATABASE_NAME,
  ISOLATED_TEST_FLAG,
  ISOLATED_TEST_URL_ENV,
  LOCAL_DEV_DATABASE_NAME,
} from '../src/sync/isolated-identity.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, '..');
const envLocalPath = path.join(serverDir, '.env.local');

const DEFAULT_DATA_DIR = 'D:\\PIXEL01\\DYAR\\local-postgres';
const DEFAULT_BIN = 'C:\\Program Files\\PostgreSQL\\18\\bin';
const PORT = Number(process.env.DYAR_LOCAL_PG_PORT || 5433);
const DATA_DIR = process.env.DYAR_LOCAL_PG_DATA || DEFAULT_DATA_DIR;
const BIN_DIR = process.env.DYAR_LOCAL_PG_BIN || DEFAULT_BIN;
const PGDATA = path.join(DATA_DIR, 'data');
const LOG_FILE = path.join(DATA_DIR, 'pg.log');
const CREDS_FILE = path.join(DATA_DIR, 'credentials.env');
const ADMIN_FILE = path.join(DATA_DIR, 'admin-login.txt');
const FILES_DIR = path.join(DATA_DIR, 'files');

function bin(name: string): string {
  return path.join(BIN_DIR, process.platform === 'win32' ? `${name}.exe` : name);
}

function run(command: string, args: string[], env: NodeJS.ProcessEnv = process.env): void {
  const result = spawnSync(command, args, { encoding: 'utf8', env, windowsHide: true, timeout: 60_000 });
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim().slice(0, 800);
    throw new Error(`${path.basename(command)} failed (${result.status}): ${detail}`);
  }
}

function runTsx(scriptName: string, extraEnv: NodeJS.ProcessEnv): void {
  const tsxCli = path.join(serverDir, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  if (!existsSync(tsxCli)) {
    throw new Error('server/node_modules/tsx is missing. Run npm install --prefix server');
  }
  const result = spawnSync(process.execPath, [tsxCli, path.join(here, scriptName)], {
    cwd: serverDir,
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv },
    windowsHide: true,
  });
  if (result.status !== 0) {
    throw new Error(`${scriptName} failed: ${(result.stderr || result.stdout || '').trim().slice(0, 1200)}`);
  }
}

function password(): string {
  const value = randomBytes(24).toString('base64url');
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error('Generated password is not URL-safe');
  }
  return value;
}

function encodeUrl(user: string, pass: string, database: string): string {
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@127.0.0.1:${PORT}/${database}`;
}

function loadCreds(): { postgres: string; runtime: string; admin: string } | null {
  if (!existsSync(CREDS_FILE)) return null;
  const text = readFileSync(CREDS_FILE, 'utf8');
  const pick = (key: string) => text.match(new RegExp(`^${key}=(.*)$`, 'm'))?.[1] || '';
  const postgres = pick('POSTGRES_PASSWORD').trim();
  const runtime = pick('DYAR_RUNTIME_PASSWORD').trim();
  const admin = pick('DYAR_BOOTSTRAP_ADMIN_PASSWORD').trim();
  if (!postgres || !runtime || !admin) return null;
  return { postgres, runtime, admin };
}

function writeCreds(creds: { postgres: string; runtime: string; admin: string }): void {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(
    CREDS_FILE,
    [
      `POSTGRES_PASSWORD=${creds.postgres}`,
      `DYAR_RUNTIME_PASSWORD=${creds.runtime}`,
      `DYAR_BOOTSTRAP_ADMIN_PASSWORD=${creds.admin}`,
      `HOST=127.0.0.1`,
      `PORT=${PORT}`,
      '',
    ].join('\n'),
    { encoding: 'utf8', mode: 0o600 }
  );
  writeFileSync(
    ADMIN_FILE,
    [
      'DYAR local administrator (loopback only). Do not commit this file.',
      `username=admin`,
      `password=${creds.admin}`,
      '',
    ].join('\n'),
    { encoding: 'utf8', mode: 0o600 }
  );
}

function pgCtlStatus(): 'running' | 'stopped' | 'missing' {
  if (!existsSync(PGDATA)) return 'missing';
  const result = spawnSync(bin('pg_ctl'), ['status', '-D', PGDATA], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.status === 0) return 'running';
  return 'stopped';
}

function ensureCluster(postgresPassword: string): void {
  if (!existsSync(bin('initdb'))) {
    throw new Error(`PostgreSQL binaries not found at ${BIN_DIR}. Install PostgreSQL locally (no Docker).`);
  }
  mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(PGDATA)) {
    const pwfile = path.join(DATA_DIR, 'pwfile.tmp');
    writeFileSync(pwfile, postgresPassword, { encoding: 'utf8', mode: 0o600 });
    try {
      run(bin('initdb'), [
        '-D',
        PGDATA,
        '-U',
        'postgres',
        '-A',
        'scram-sha-256',
        '--pwfile',
        pwfile,
        '--encoding=UTF8',
        '--no-locale',
      ]);
    } finally {
      try {
        unlinkSync(pwfile);
      } catch {
        /* ignore */
      }
    }
    const confPath = path.join(PGDATA, 'postgresql.conf');
    let conf = readFileSync(confPath, 'utf8');
    conf = conf.replace(/^#?listen_addresses\s*=.*$/m, "listen_addresses = '127.0.0.1'");
    conf = conf.replace(/^#?port\s*=.*$/m, `port = ${PORT}`);
    if (!/^listen_addresses\s*=/m.test(conf)) conf += `\nlisten_addresses = '127.0.0.1'\n`;
    if (!/^port\s*=/m.test(conf)) conf += `\nport = ${PORT}\n`;
    writeFileSync(confPath, conf);
    writeFileSync(
      path.join(PGDATA, 'pg_hba.conf'),
      [
        '# DYAR local loopback cluster — scram only, 127.0.0.1',
        'host    all             all             127.0.0.1/32            scram-sha-256',
        'host    all             all             ::1/128                 scram-sha-256',
        '',
      ].join('\n')
    );
  }
  if (pgCtlStatus() !== 'running') {
    const started = spawnSync(
      bin('pg_ctl'),
      ['-D', PGDATA, '-l', LOG_FILE, '-w', '-t', '20', '-o', `-p ${PORT} -h 127.0.0.1`, 'start'],
      { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], timeout: 25_000 }
    );
    if (started.status !== 0 && pgCtlStatus() !== 'running') {
      const detail = (started.stderr || started.stdout || '').trim().slice(0, 800);
      throw new Error(`pg_ctl start failed (${started.status}): ${detail}`);
    }
  }
}

async function waitForPostgres(postgresPassword: string): Promise<void> {
  const deadline = Date.now() + 20_000;
  let last = '';
  while (Date.now() < deadline) {
    try {
      await asPostgres(postgresPassword, 'postgres', async (client) => {
        await client.query('select 1');
      });
      return;
    } catch (error) {
      last = String((error as Error).message || error);
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  throw new Error(`PostgreSQL did not accept connections on 127.0.0.1:${PORT} as postgres: ${last}`);
}

async function withLocalClient<T>(
  user: string,
  password: string,
  database: string,
  fn: (client: pg.Client) => Promise<T>
): Promise<T> {
  const client = new pg.Client({
    host: '127.0.0.1',
    port: PORT,
    user,
    password,
    database,
    ssl: false,
    connectionTimeoutMillis: 8_000,
  });
  try {
    await client.connect();
    return await fn(client);
  } catch (error) {
    const message = String((error as Error).message || error);
    throw new Error(`local postgres ${database} as ${user} @ 127.0.0.1:${PORT}: ${message}`);
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function asPostgres<T>(password: string, database: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withLocalClient('postgres', password, database, fn);
}

async function ensureRolesAndDatabases(creds: { postgres: string; runtime: string }): Promise<void> {
  await asPostgres(creds.postgres, 'postgres', async (client) => {
    await client.query(
      `DO $$
       BEGIN
         IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dyar_runtime') THEN
           CREATE ROLE dyar_runtime NOINHERIT LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
         END IF;
       END $$;`
    );
    await client.query(`ALTER ROLE dyar_runtime WITH LOGIN PASSWORD '${creds.runtime}'`);
    for (const name of [LOCAL_DEV_DATABASE_NAME, ISOLATED_TEST_DATABASE_NAME]) {
      const exists = await client.query(`SELECT 1 FROM pg_database WHERE datname = $1`, [name]);
      if (!exists.rowCount) {
        await client.query(`CREATE DATABASE ${name} OWNER postgres ENCODING 'UTF8'`);
      }
      await client.query(`GRANT CONNECT ON DATABASE ${name} TO dyar_runtime`);
    }
  });
}

function migrateDatabase(migrateUrl: string): void {
  runTsx('isolated-migrate.ts', {
    NODE_ENV: 'development',
    [ISOLATED_TEST_FLAG]: '1',
    [ISOLATED_MIGRATE_URL_ENV]: migrateUrl,
  });
}

function bootstrapHrDev(migrateUrl: string, adminPassword: string): void {
  runTsx('bootstrap-accounts.ts', {
    NODE_ENV: 'development',
    [ISOLATED_TEST_FLAG]: '1',
    [ISOLATED_MIGRATE_URL_ENV]: migrateUrl,
    DYAR_BOOTSTRAP_ADMIN_PASSWORD: adminPassword,
  });
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing local postgres setup: NODE_ENV=production.');
  }
  console.log(
    JSON.stringify({
      phase: 'setup-local-postgres',
      host: '127.0.0.1',
      port: PORT,
      dataDir: DATA_DIR,
      bin: BIN_DIR,
      credsPresent: existsSync(CREDS_FILE),
    })
  );
  mkdirSync(FILES_DIR, { recursive: true });
  const existing = loadCreds();
  if (!existing && existsSync(PGDATA)) {
    throw new Error(
      `Local cluster exists at ${PGDATA} but ${CREDS_FILE} is missing or incomplete. Refusing to rotate passwords.`
    );
  }
  const creds = existing || { postgres: password(), runtime: password(), admin: password() };
  if (!existing) writeCreds(creds);

  ensureCluster(creds.postgres);
  await waitForPostgres(creds.postgres);
  await ensureRolesAndDatabases(creds);

  const hrMigrate = encodeUrl('postgres', creds.postgres, LOCAL_DEV_DATABASE_NAME);
  const testMigrate = encodeUrl('postgres', creds.postgres, ISOLATED_TEST_DATABASE_NAME);
  const hrRuntime = encodeUrl('dyar_runtime', creds.runtime, LOCAL_DEV_DATABASE_NAME);
  const testRuntime = encodeUrl('dyar_runtime', creds.runtime, ISOLATED_TEST_DATABASE_NAME);

  await upsertEnvFile(envLocalPath, {
    DYAR_ISOLATED_TEST_DATABASE: '1',
    PORT: '4000',
    DYAR_API_PORT: '4000',
    CORS_ORIGIN: 'http://localhost:3000',
    DATABASE_MIGRATION_URL: hrMigrate,
    DATABASE_URL: hrMigrate,
    DATABASE_RUNTIME_URL: hrRuntime,
    DYAR_RUNTIME_PASSWORD: creds.runtime,
    [ISOLATED_MIGRATE_URL_ENV]: hrMigrate,
    [ISOLATED_TEST_URL_ENV]: testRuntime,
    DYAR_BOOTSTRAP_ADMIN_PASSWORD: creds.admin,
    DYAR_FILE_STORAGE_DIR: FILES_DIR.replaceAll('\\', '/'),
    DYAR_FILE_MAX_BYTES: '20971520',
  });

  migrateDatabase(hrMigrate);
  migrateDatabase(testMigrate);
  bootstrapHrDev(hrMigrate, creds.admin);

  const identity = await withLocalClient('dyar_runtime', creds.runtime, LOCAL_DEV_DATABASE_NAME, async (client) => {
    const row = await client.query<{
      db_name: string;
      db_user: string;
      version: string;
      can_create: boolean;
    }>(`
      select current_database() as db_name,
             current_user as db_user,
             current_setting('server_version') as version,
             has_schema_privilege(current_user, 'public', 'CREATE') as can_create
    `);
    const migrations = await client.query<{ version: string }>(
      `select version from public.dyar_schema_migrations order by version`
    );
    return { ...row.rows[0], migrations: migrations.rows.map((item) => item.version) };
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        cluster: { host: '127.0.0.1', port: PORT, dataDir: DATA_DIR, bin: BIN_DIR },
        databases: [LOCAL_DEV_DATABASE_NAME, ISOLATED_TEST_DATABASE_NAME],
        runtimeUser: 'dyar_runtime',
        identity,
        envLocal: 'server/.env.local (gitignored)',
        adminLoginFile: ADMIN_FILE,
        notes: [
          'Never connect this worktree to production Supabase.',
          'Do not commit .env.local or credentials.env.',
          'Start the API with npm run dev --prefix server after this setup.',
        ],
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
