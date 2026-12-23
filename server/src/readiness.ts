import { query, switchDatabase } from './db.js';

export const REQUIRED_MIGRATIONS = [
  '000_prototype_core',
  '001_auth_foundation',
  '002_crm_inventory',
  '003_project_documents',
  '004_catalog_procurement',
  '005_inventory_contracts_execution',
  '006_finance',
  '007_runtime_hardening',
  '008_crm_phase3',
  '009_crm_phase35_gaps',
  '010_crm_owner_corrections',
] as const;

export async function connectRuntime(): Promise<string> {
  return switchDatabase('runtime');
}

export async function assertRuntimeReady(): Promise<{ mode: string; user: string }> {
  const mode = await connectRuntime();
  const identity = await query<{ db_user: string; can_create: boolean }>(
    `select current_user as db_user,
            has_schema_privilege(current_user, 'public', 'CREATE') as can_create`
  );
  const dbUser = identity.rows[0]?.db_user || '';
  if (!dbUser.startsWith('dyar_runtime')) {
    throw new Error('Runtime process must connect as dyar_runtime');
  }
  if (identity.rows[0]?.can_create) {
    throw new Error('dyar_runtime must not have CREATE on schema public');
  }

  const applied = await query<{ version: string }>(
    `select version from public.dyar_schema_migrations order by 1`
  );
  const have = new Set(applied.rows.map((row) => row.version));
  const missing = REQUIRED_MIGRATIONS.filter((version) => !have.has(version));
  if (missing.length) {
    throw new Error(
      `Required migrations are not applied (${missing.join(', ')}). Run npm run migrate --prefix server`
    );
  }
  return { mode, user: dbUser };
}
