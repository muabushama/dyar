/**
 * Recoverable logical backup of the connected DYAR database.
 * Does not print connection strings, passwords, or invite tokens.
 * Output is written to backups/<timestamp>/ (gitignored).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, '..');
const rootDir = path.resolve(serverDir, '..');
const SUPABASE_CA_PATH = path.join(serverDir, 'certs', 'supabase-2021-ca.pem');

dotenv.config({ path: path.join(serverDir, '.env') });

function describeUrl(raw) {
  const parsed = new URL(raw);
  return {
    host: parsed.hostname,
    port: Number(parsed.port) || 5432,
    database: parsed.pathname.replace(/^\//, ''),
    user: decodeURIComponent(parsed.username),
    isDyar: parsed.hostname.includes('jhifebtucmakeugwophu') || parsed.username.includes('jhifebtucmakeugwophu'),
    isRetired: parsed.hostname.includes('scscsyshotnwjnunoswa') || parsed.username.includes('scscsyshotnwjnunoswa'),
    isIcheck: `${parsed.hostname}${parsed.username}`.toLowerCase().includes('icheck'),
  };
}

function poolFromUrl(raw) {
  const parsed = new URL(raw);
  return new pg.Pool({
    host: parsed.hostname,
    port: Number(parsed.port) || 5432,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: parsed.pathname.replace(/^\//, '') || 'postgres',
    ssl: {
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
      servername: parsed.hostname,
      ca: readFileSync(SUPABASE_CA_PATH, 'utf8'),
    },
    max: 1,
    connectionTimeoutMillis: 20000,
  });
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function canonical(value) {
  return JSON.stringify(value, (_key, nested) => {
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
      return Object.fromEntries(Object.entries(nested).sort(([a], [b]) => a.localeCompare(b)));
    }
    return nested;
  });
}

async function connect() {
  const candidates = [];
  if (process.env.DATABASE_MIGRATION_URL) candidates.push(process.env.DATABASE_MIGRATION_URL);
  if (process.env.DATABASE_URL) candidates.push(process.env.DATABASE_URL);
  if (process.env.DATABASE_URL_POOLER) candidates.push(process.env.DATABASE_URL_POOLER);
  const attempts = [];
  for (const url of candidates) {
    const meta = describeUrl(url);
    if (meta.isIcheck) {
      throw new Error('Refusing to backup: connection is not the DYAR database.');
    }
    if (meta.isRetired) {
      throw new Error('Refusing to backup: retired project scscsyshotnwjnunoswa must no longer be used.');
    }
    const pool = poolFromUrl(url);
    try {
      await pool.query('select 1');
      return { pool, meta, attempts };
    } catch (error) {
      attempts.push({ host: meta.host, error: String(error.message || error) });
      await pool.end().catch(() => undefined);
    }
  }
  throw new Error(`Unable to connect. Attempts: ${JSON.stringify(attempts)}`);
}

async function main() {
  const { pool, meta } = await connect();
  if (!meta.isDyar) {
    await pool.end();
    throw new Error('Refusing to backup: host/user is not DYAR project jhifebtucmakeugwophu.');
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = path.join(rootDir, 'backups', stamp);
  await mkdir(path.join(outDir, 'data'), { recursive: true });

  const identity = await pool.query(`
    select current_database() as db, current_user as db_user,
           current_setting('server_version') as version, now() as captured_at
  `);

  const tables = await pool.query(`
    select n.nspname as schema, c.relname as name, c.relkind
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'S')
    order by c.relkind, c.relname
  `);

  const columns = await pool.query(`
    select table_name, column_name, column_default, is_nullable, data_type, udt_name,
           character_maximum_length, numeric_precision, numeric_scale, ordinal_position
    from information_schema.columns
    where table_schema = 'public'
    order by table_name, ordinal_position
  `);

  const constraints = await pool.query(`
    select n.nspname as schema, c.relname as table_name, con.conname, con.contype,
           pg_get_constraintdef(con.oid) as definition
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
    order by c.relname, con.conname
  `);

  const indexes = await pool.query(`
    select schemaname, tablename, indexname, indexdef
    from pg_indexes
    where schemaname = 'public'
    order by tablename, indexname
  `);

  const sequences = await pool.query(`
    select sequencename, last_value, start_value, increment_by, max_value, min_value, cache_size, cycle
    from pg_sequences
    where schemaname = 'public'
    order by sequencename
  `);

  const functions = await pool.query(`
    select p.proname, pg_get_functiondef(p.oid) as definition
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
    order by p.proname
  `);

  const triggers = await pool.query(`
    select n.nspname as schema, c.relname as table_name, t.tgname,
           pg_get_triggerdef(t.oid, true) as definition
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and not t.tgisinternal
    order by c.relname, t.tgname
  `);

  const grants = await pool.query(`
    select grantee, table_name, privilege_type, is_grantable
    from information_schema.role_table_grants
    where table_schema = 'public'
    order by table_name, grantee, privilege_type
  `);

  const policies = await pool.query(`
    select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
    from pg_policies
    where schemaname = 'public'
    order by tablename, policyname
  `);

  const rls = await pool.query(`
    select c.relname as table_name, c.relrowsecurity, c.relforcerowsecurity
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
    order by 1
  `);

  const owners = await pool.query(`
    select c.relname as name, pg_get_userbyid(c.relowner) as owner, c.relkind
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
    order by 1
  `);

  const tableNames = tables.rows.filter((row) => row.relkind === 'r').map((row) => row.name);
  const dataManifest = {};
  const restoreParts = ['BEGIN;', 'SET session_replication_role = replica;'];

  for (const tableName of tableNames) {
    const ident = '"' + tableName.replaceAll('"', '""') + '"';
    const countResult = await pool.query(`select count(*)::int as n from public.${ident}`);
    const rowsResult = await pool.query(`select * from public.${ident}`);
    const sorted = [...rowsResult.rows].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    const payload = canonical(sorted);
    const file = `data/${tableName}.json`;
    await writeFile(path.join(outDir, file), payload, 'utf8');
    dataManifest[tableName] = {
      rows: countResult.rows[0].n,
      dumpedRows: sorted.length,
      sha256: sha256(payload),
      columns: rowsResult.fields.map((field) => field.name),
    };
    if (countResult.rows[0].n !== sorted.length) {
      throw new Error(`Backup row mismatch for ${tableName}`);
    }
  }

  const schemaBundle = {
    identity: { ...identity.rows[0], host: meta.host, dbUserEnv: meta.user, project: 'jhifebtucmakeugwophu' },
    tables: tables.rows,
    columns: columns.rows,
    constraints: constraints.rows,
    indexes: indexes.rows,
    sequences: sequences.rows,
    functions: functions.rows,
    triggers: triggers.rows,
    grants: grants.rows,
    policies: policies.rows,
    rls: rls.rows,
    owners: owners.rows,
  };
  const schemaJson = canonical(schemaBundle);
  await writeFile(path.join(outDir, 'schema-catalog.json'), schemaJson, 'utf8');

  const schemaSql = [
    '-- DYAR logical schema backup (catalog reconstruction, not pg_dump)',
    `-- captured_at ${identity.rows[0].captured_at.toISOString?.() || identity.rows[0].captured_at}`,
    ...functions.rows.map((row) => row.definition + ';'),
    ...triggers.rows.map((row) => row.definition + ';'),
  ].join('\n\n');
  await writeFile(path.join(outDir, 'functions-triggers.sql'), schemaSql, 'utf8');

  restoreParts.push('SET session_replication_role = DEFAULT;', 'COMMIT;');
  await writeFile(path.join(outDir, 'restore-notes.sql'), restoreParts.join('\n'), 'utf8');

  const liveVerify = {};
  for (const tableName of tableNames) {
    const ident = '"' + tableName.replaceAll('"', '""') + '"';
    const again = await pool.query(`select * from public.${ident}`);
    const sorted = [...again.rows].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    liveVerify[tableName] = sha256(canonical(sorted));
  }

  const mismatches = tableNames.filter((name) => liveVerify[name] !== dataManifest[name].sha256);
  const manifest = {
    ok: mismatches.length === 0,
    capturedAt: identity.rows[0].captured_at,
    database: identity.rows[0].db,
    serverVersion: identity.rows[0].version,
    host: meta.host,
    projectRef: 'jhifebtucmakeugwophu',
    schemaSha256: sha256(schemaJson),
    tableCount: tableNames.length,
    functionCount: functions.rows.length,
    triggerCount: triggers.rows.length,
    indexCount: indexes.rows.length,
    constraintCount: constraints.rows.length,
    sequenceCount: sequences.rows.length,
    grantCount: grants.rows.length,
    policyCount: policies.rows.length,
    data: dataManifest,
    liveRecheckMismatches: mismatches,
    completeness: {
      hasColumns: columns.rows.length > 0,
      hasIndexes: indexes.rows.length > 0,
      hasFunctions: functions.rows.length > 0,
      hasGrants: grants.rows.length > 0,
      allTablesHaveDataFiles: tableNames.every((name) => dataManifest[name].dumpedRows === dataManifest[name].rows),
    },
  };
  await writeFile(path.join(outDir, 'MANIFEST.json'), JSON.stringify(manifest, null, 2), 'utf8');

  await pool.end();
  if (mismatches.length) {
    throw new Error(`Backup live recheck failed for: ${mismatches.join(', ')}`);
  }
  console.log(
    JSON.stringify(
      {
        ok: true,
        dir: outDir,
        tables: tableNames.length,
        rows: Object.fromEntries(tableNames.map((name) => [name, dataManifest[name].rows])),
        functions: functions.rows.map((row) => row.proname),
        schemaSha256: manifest.schemaSha256,
        verifiedAgainstLive: true,
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(String(error.message || error));
  process.exit(1);
});
