import { createHash, randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeDatabase, query, switchDatabase, withTransaction } from './db.js';
import { PERMISSION_CATALOG } from './auth/catalog.js';
import { SERVER_ENV_PATH, config, reloadEnv } from './config.js';
import { upsertEnvFile } from './env-file.js';
import { AUTHORIZED_PROJECT_REF } from './project.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(here, '../migrations');
const ADVISORY_LOCK = 87236401;

async function listPublicTables(): Promise<string[]> {
  const result = await query<{ table_name: string }>(
    `select table_name
     from information_schema.tables
     where table_schema = 'public' and table_type = 'BASE TABLE'
     order by table_name`
  );
  return result.rows.map((row) => row.table_name);
}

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
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = '${table.replaceAll("'", "''")}'
          AND policyname = 'dyar_backend_access'
      ) THEN
        CREATE POLICY dyar_backend_access ON public.${quoteIdent(table)}
          AS PERMISSIVE FOR ALL TO dyar_runtime, dyar_api
          USING (true) WITH CHECK (true);
      END IF;
    END
    $pol$;`
  );
  await query(`REVOKE ALL ON TABLE public.${quoteIdent(table)} FROM PUBLIC`);
  await query(`REVOKE ALL ON TABLE public.${quoteIdent(table)} FROM anon`);
  await query(`REVOKE ALL ON TABLE public.${quoteIdent(table)} FROM authenticated`);
  const dml = table === 'audit_events' ? 'SELECT, INSERT' : 'SELECT, INSERT, UPDATE, DELETE, REFERENCES';
  await query(`GRANT ${dml} ON TABLE public.${quoteIdent(table)} TO dyar_api`);
  await query(`GRANT ${dml} ON TABLE public.${quoteIdent(table)} TO dyar_runtime`).catch(() => undefined);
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
    'customers.convert', 'customers.export', 'customers.merge', 'customers.archive',
    'leads.read', 'leads.create', 'leads.update', 'leads.archive',
    'leads.convert', 'leads.follow_up', 'leads.export', 'interactions.read', 'interactions.create',
    'crm.analytics.read', 'crm.lookups.manage', 'projects.read', 'projects.create', 'projects.update',
    'projects.approve', 'technical_office.read', 'technical_office.manage', 'drawings.review',
    'drawings.approve', 'quality_control.inspect', 'quality_control.approve', 'hr.read',
    'hr.create', 'hr.attendance', 'tasks.assign', 'tasks.update', 'tasks.approve', 'reports.read',
    'reports.export', 'users.read', 'notifications.manage', 'approvals.decide', 'field.report',
    'contracts.read', 'contracts.manage', 'contracts.approve',
    'quotations.read', 'quotations.manage', 'quotations.approve', 'quotations.send',
    'pricing.read', 'pricing.manage', 'pricing.approve',
    'advertising.read', 'advertising.manage', 'advertising.financials.read',
    'advertising.financials.update',
  ],
  superadmin: [
    'overview.read', 'erp.state.read', 'users.read', 'users.create', 'users.update',
    'users.deactivate', 'roles.manage', 'permissions.manage', 'audit.read', 'backups.export',
    'backups.restore', 'reports.read', 'notifications.manage', 'demo.reset',
  ],
  sales_mgr: [
    'overview.read', 'erp.state.read', 'customers.read', 'customers.create', 'customers.update',
    'customers.convert', 'customers.merge', 'leads.read', 'leads.create', 'leads.update', 'leads.archive', 'leads.follow_up',
    'leads.convert', 'leads.export', 'interactions.read', 'interactions.create',
    'crm.analytics.read', 'crm.lookups.manage', 'advertising.read', 'advertising.manage',
    'projects.create', 'projects.read', 'tasks.update', 'reports.read',
    'quotations.read', 'quotations.manage', 'quotations.approve', 'quotations.send',
    'pricing.read', 'pricing.manage', 'pricing.approve',
    'contracts.read', 'contracts.manage', 'contracts.approve',
  ],
  tech_mgr: [
    'overview.read', 'erp.state.read', 'technical_office.read', 'technical_office.manage',
    'drawings.upload', 'drawings.review', 'drawings.approve', 'projects.read', 'tasks.update',
    'surveys.schedule', 'surveys.approve', 'surveys.complete', 'boq.update', 'boq.approve', 'files.read',
  ],
  qc_mgr: [
    'overview.read', 'erp.state.read', 'quality_control.inspect', 'quality_control.approve',
    'field.report', 'projects.read', 'tasks.update',
  ],
  pm: [
    'overview.read', 'erp.state.read', 'projects.read', 'projects.update', 'technical_office.read',
    'quality_control.inspect', 'field.report', 'inventory.read', 'procurement.read',
    'hr.read', 'hr.create', 'hr.attendance', 'tasks.assign', 'tasks.update',
  ],
  site_eng: [
    'overview.read', 'erp.state.read', 'projects.read', 'quality_control.inspect',
    'field.report', 'inventory.read', 'tasks.update',
  ],
  finance_mgr: [
    'overview.read', 'erp.state.read', 'procurement.read', 'reports.read', 'tasks.update',
    'contracts.read', 'quotations.read', 'pricing.read',
    'finance.costs.read', 'finance.costs.update', 'finance.profits.read',
    'finance.selling.read', 'finance.selling.update', 'finance.balances.read',
    'finance.balances.update',
  ],
};

async function seedRolePermissions(): Promise<void> {
  for (const [role, codes] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
    await grantRolePermissions(role, codes);
  }
}

function normalizePhone(phone: string): string {
  return phone.replace(/\D+/g, '');
}

async function backfillCustomersFromLeads(): Promise<{ customers: number; mapped: number }> {
  const leadsExist = await query(
    `select 1 from information_schema.tables where table_schema = 'public' and table_name = 'leads'`
  );
  const customersExist = await query(
    `select 1 from information_schema.tables where table_schema = 'public' and table_name = 'customers'`
  );
  if (!leadsExist.rowCount || !customersExist.rowCount) {
    return { customers: 0, mapped: 0 };
  }

  const leads = await query<{ id: string; code: string; ar_name: string; en_name: string; phone: string }>(
    `select id, code, ar_name, en_name, phone from public.leads order by id`
  );
  const phoneNames = new Map<string, Set<string>>();
  for (const lead of leads.rows) {
    const phone = normalizePhone(lead.phone);
    if (!phone) continue;
    const names = phoneNames.get(phone) || new Set<string>();
    names.add(`${lead.ar_name}||${lead.en_name}`);
    phoneNames.set(phone, names);
  }

  let customers = 0;
  let mapped = 0;
  for (const lead of leads.rows) {
    const phone = normalizePhone(lead.phone);
    if (!phone) continue;
    const existingMap = await query(`select 1 from public.legacy_lead_customer_map where lead_id = $1`, [lead.id]);
    if (existingMap.rowCount) {
      mapped += 1;
      continue;
    }
    let customer = await query<{ id: string }>(
      `select id from public.customers where phone_normalized = $1 order by created_at limit 1`,
      [phone]
    );
    if (!customer.rows[0]) {
      const codeResult = await query<{ next_display_code: string }>(
        `select 'CUS-' || lpad((coalesce(max(substring(code from '\\d+$'))::int, 0) + 1)::text, 4, '0') as next_display_code
         from public.customers`
      );
      const inserted = await query<{ id: string }>(
        `insert into public.customers (code, full_name, phone, phone_normalized, status)
         values ($1,$2,$3,$4,'potential')
         returning id`,
        [codeResult.rows[0]?.next_display_code || `CUS-${lead.id}`, lead.ar_name || lead.en_name, lead.phone, phone]
      );
      customer = inserted;
      customers += 1;
    }
    const ambiguous = (phoneNames.get(phone)?.size || 0) > 1;
    await query(
      `insert into public.legacy_lead_customer_map (lead_id, customer_id, match_method, ambiguous)
       values ($1,$2,'phone_normalized',$3)
       on conflict (lead_id) do nothing`,
      [lead.id, customer.rows[0].id, ambiguous]
    );
    mapped += 1;
  }
  return { customers, mapped };
}

async function ensureMigrationsTable(): Promise<void> {
  await query(`
    create table if not exists public.dyar_schema_migrations (
      version text primary key,
      checksum text not null,
      applied_at timestamptz not null default now(),
      applied_by text not null default current_user
    )
  `);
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
    await ensureMigrationsTable();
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
      );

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
    const tables = await listPublicTables();
    for (const table of tables) {
      await protectTable(table);
    }
    await query(`grant usage, select on all sequences in schema public to dyar_api`).catch(() => undefined);
    await query(`grant usage, select on all sequences in schema public to dyar_runtime`).catch(() => undefined);
    await query(`grant execute on function public.next_display_code(text) to dyar_runtime`).catch(() => undefined);
    await query(`grant execute on function public.reset_dyar_demo() to dyar_runtime`).catch(() => undefined);
    await query(
      `insert into public.user_access_scopes (user_id, scope_type)
       select u.id, 'all_resources'
       from public.users u
       join public.user_roles ur on ur.user_id = u.id
       join public.roles r on r.id = ur.role_id
       where r.code = 'system_root'
         and not exists (
           select 1 from public.user_access_scopes s
           where s.user_id = u.id and s.scope_type = 'all_resources'
         )`
    );
    await backfillCustomersFromLeads();
    await ensureRuntimeRole();
  } finally {
    await query('select pg_advisory_unlock($1)', [ADVISORY_LOCK]);
  }

  return { applied, skipped };
}

const isDirect = Boolean(
  process.argv[1] && /(^|[\\/])migrate\.(ts|js)$/.test(path.resolve(process.argv[1]))
);

async function ensureRuntimeRole(): Promise<void> {
  await query(`revoke create on schema public from dyar_api`).catch(() => undefined);
  await query(`revoke create on schema public from dyar_runtime`).catch(() => undefined);
  await query(`revoke create on schema public from public`);
  if (process.env.DYAR_ISOLATED_TEST_DATABASE === '1') {
    return;
  }
  if (config.databaseRuntimeUrl && config.runtimePassword) {
    reloadEnv();
    return;
  }
  const password = config.runtimePassword || randomBytes(24).toString('base64url');
  if (!/^[A-Za-z0-9_-]+$/.test(password)) {
    throw new Error('Runtime role password must be URL-safe');
  }
  await query(`alter role dyar_runtime with login password '${password}'`);
  const source = new URL(config.databaseMigrationUrl);
  source.username = `dyar_runtime.${AUTHORIZED_PROJECT_REF}`;
  source.password = password;
  if (!source.searchParams.get('sslmode')) {
    source.searchParams.set('sslmode', 'require');
  }
  await upsertEnvFile(SERVER_ENV_PATH, {
    DATABASE_MIGRATION_URL: config.databaseMigrationUrl,
    DATABASE_RUNTIME_URL: source.toString(),
    DYAR_RUNTIME_PASSWORD: password,
  });
  reloadEnv();
}

if (isDirect) {
  switchDatabase('migration')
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
