import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectDatabase, closeDatabase, query, withTransaction } from './db.js';
import { mapLegacyAccounts } from './auth/bootstrap.js';
import { PERMISSION_CATALOG } from './auth/catalog.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(here, '../migrations');
const ADVISORY_LOCK = 87236401;

const PROTECTED_TABLES = [
  'dyar_schema_migrations',
  'departments',
  'users',
  'roles',
  'permissions',
  'user_roles',
  'role_permissions',
  'user_permissions',
  'user_access_scopes',
  'user_sessions',
  'password_resets',
  'audit_events',
  'contractors',
  'ad_campaigns',
  'customers',
  'units',
  'customer_status_history',
  'lead_status_history',
  'customer_interactions',
  'legacy_lead_customer_map',
  'stock_locations',
];

function checksum(contents: string): string {
  return createHash('sha256').update(contents.replace(/\r\n/g, '\n')).digest('hex');
}

async function protectTable(table: string): Promise<void> {
  const exists = await query(
    `select 1 from information_schema.tables where table_schema = 'public' and table_name = $1`,
    [table]
  );
  if (!exists.rowCount) return;

  await query(`ALTER TABLE public.${quoteIdent(table)} ENABLE ROW LEVEL SECURITY`);
  await query(
    `DO $pol$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = '${table.replaceAll("'", "''")}'
          AND policyname = 'deny_anon_authenticated'
      ) THEN
        CREATE POLICY deny_anon_authenticated ON public.${quoteIdent(table)}
          AS PERMISSIVE FOR ALL TO anon, authenticated
          USING (false) WITH CHECK (false);
      END IF;
    END
    $pol$;`
  );
  await query(`REVOKE ALL ON TABLE public.${quoteIdent(table)} FROM PUBLIC`);
  await query(`REVOKE ALL ON TABLE public.${quoteIdent(table)} FROM anon`);
  await query(`REVOKE ALL ON TABLE public.${quoteIdent(table)} FROM authenticated`);
  if (table === 'audit_events') {
    await query(`GRANT SELECT, INSERT ON TABLE public.audit_events TO dyar_api`);
  } else {
    await query(
      `GRANT SELECT, INSERT, UPDATE, DELETE, REFERENCES ON TABLE public.${quoteIdent(table)} TO dyar_api`
    );
  }
}

function quoteIdent(value: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(value)) {
    throw new Error(`Refusing to quote unsafe identifier: ${value}`);
  }
  return value;
}

async function syncPermissions(): Promise<number> {
  let upserts = 0;
  for (const item of PERMISSION_CATALOG) {
    const result = await query(
      `insert into public.permissions (code, module, action, ar_name, en_name, is_sensitive)
       values ($1,$2,$3,$4,$5,$6)
       on conflict (code) do update set
         module = excluded.module,
         action = excluded.action,
         ar_name = excluded.ar_name,
         en_name = excluded.en_name,
         is_sensitive = excluded.is_sensitive,
         updated_at = now()`,
      [item.code, item.module, item.action, item.arName, item.enName, item.sensitive]
    );
    upserts += result.rowCount ?? 0;
  }
  return upserts;
}

async function grantRolePermissions(roleCode: string, codes: string[] | 'all'): Promise<void> {
  const role = await query<{ id: string }>('select id from public.roles where code = $1', [roleCode]);
  if (!role.rows[0]) return;
  const list =
    codes === 'all'
      ? PERMISSION_CATALOG.map((item) => item.code)
      : codes;
  for (const code of list) {
    await query(
      `insert into public.role_permissions (role_id, permission_id)
       select $1, p.id from public.permissions p where p.code = $2
       on conflict (role_id, permission_id) do nothing`,
      [role.rows[0].id, code]
    );
  }
}

const DEFAULT_ROLE_PERMISSIONS: Record<string, string[] | 'all'> = {
  system_root: 'all',
  ceo: [
    'overview.read', 'erp.state.read', 'customers.read', 'customers.create', 'customers.update',
    'customers.convert', 'customers.export', 'leads.read', 'leads.create', 'leads.update',
    'leads.convert', 'leads.follow_up', 'projects.read', 'projects.create', 'projects.update',
    'projects.approve', 'technical_office.read', 'technical_office.manage', 'drawings.review',
    'drawings.approve', 'quality_control.inspect', 'quality_control.approve', 'hr.read',
    'hr.attendance', 'tasks.assign', 'tasks.update', 'tasks.approve', 'reports.read',
    'reports.export', 'users.read', 'notifications.manage', 'approvals.decide', 'field.report',
    'contracts.read', 'advertising.read',
  ],
  superadmin: [
    'overview.read', 'erp.state.read', 'users.read', 'users.create', 'users.update',
    'users.deactivate', 'roles.manage', 'permissions.manage', 'audit.read', 'backups.export',
    'backups.restore', 'reports.read', 'notifications.manage', 'demo.reset',
  ],
  sales_mgr: [
    'overview.read', 'erp.state.read', 'customers.read', 'customers.create', 'customers.update',
    'customers.convert', 'leads.read', 'leads.create', 'leads.update', 'leads.follow_up',
    'leads.convert', 'advertising.read', 'tasks.update', 'reports.read',
  ],
  tech_mgr: [
    'overview.read', 'erp.state.read', 'technical_office.read', 'technical_office.manage',
    'drawings.upload', 'drawings.review', 'projects.read', 'tasks.update',
  ],
  qc_mgr: [
    'overview.read', 'erp.state.read', 'quality_control.inspect', 'quality_control.approve',
    'field.report', 'projects.read', 'tasks.update',
  ],
  pm: [
    'overview.read', 'erp.state.read', 'projects.read', 'projects.update', 'technical_office.read',
    'quality_control.inspect', 'field.report', 'inventory.read', 'procurement.read',
    'hr.read', 'hr.attendance', 'tasks.assign', 'tasks.update',
  ],
  site_eng: [
    'overview.read', 'erp.state.read', 'projects.read', 'quality_control.inspect',
    'field.report', 'inventory.read', 'tasks.update',
  ],
  finance_mgr: [
    'overview.read', 'erp.state.read', 'procurement.read', 'reports.read', 'tasks.update',
    'contracts.read',
  ],
};

async function seedRolePermissions(): Promise<void> {
  for (const [role, codes] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
    await grantRolePermissions(role, codes);
  }
}

export async function runMigrations(): Promise<{ applied: string[]; skipped: string[] }> {
  const lock = await query<{ pg_try_advisory_lock: boolean }>(
    'select pg_try_advisory_lock($1) as pg_try_advisory_lock',
    [ADVISORY_LOCK]
  );
  if (!lock.rows[0]?.pg_try_advisory_lock) {
    throw new Error('Another DYAR migration is already running');
  }

  const applied: string[] = [];
  const skipped: string[] = [];
  try {
    const files = (await readdir(MIGRATIONS_DIR))
      .filter((name) => name.endsWith('.sql'))
      .sort();

    for (const file of files) {
      const version = file.replace(/\.sql$/, '');
      const contents = await readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
      const sum = checksum(contents);
      const existing = await query<{ checksum: string }>(
        `select checksum from public.dyar_schema_migrations where version = $1`,
        [version]
      ).catch(async () => {
        if (version === '001_auth_foundation') return { rows: [] as Array<{ checksum: string }> };
        throw new Error('dyar_schema_migrations missing before later migrations');
      });

      if (existing.rows[0]) {
        if (existing.rows[0].checksum !== sum) {
          throw new Error(
            `Migration ${version} checksum mismatch. Refusing to skip an incompatible file.`
          );
        }
        skipped.push(version);
        continue;
      }

      await withTransaction(async (client) => {
        await client.query(contents);
        await client.query(
          `insert into public.dyar_schema_migrations (version, checksum) values ($1,$2)`,
          [version, sum]
        );
      });
      applied.push(version);
    }

    await syncPermissions();
    await seedRolePermissions();
    for (const table of PROTECTED_TABLES) {
      await protectTable(table);
    }
    await mapLegacyAccounts();
  } finally {
    await query('select pg_advisory_unlock($1)', [ADVISORY_LOCK]);
  }

  return { applied, skipped };
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]).includes('migrate');

if (isDirect) {
  connectDatabase()
    .then(async (mode) => {
      const result = await runMigrations();
      console.log(JSON.stringify({ ok: true, mode, ...result }, null, 2));
      await closeDatabase();
    })
    .catch(async (error) => {
      console.error(String(error.message || error));
      await closeDatabase().catch(() => undefined);
      process.exit(1);
    });
}
