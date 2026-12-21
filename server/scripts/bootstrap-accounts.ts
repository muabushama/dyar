import { closeDatabase, query, switchDatabase } from '../src/db.js';
import { mapLegacyAccounts } from '../src/auth/bootstrap.js';
import { seedAccountsIfEmpty } from '../src/services/accounts.js';

const mode = await switchDatabase('migration');
await seedAccountsIfEmpty();
const mapped = await mapLegacyAccounts();
const counts = await query<{
  accounts: string;
  users: string;
  roles: string;
  permissions: string;
  stock_locations: string;
  tables: string;
}>(`
  select
    (select count(*)::text from public.app_accounts) as accounts,
    (select count(*)::text from public.users) as users,
    (select count(*)::text from public.roles) as roles,
    (select count(*)::text from public.permissions) as permissions,
    (select count(*)::text from public.stock_locations) as stock_locations,
    (select count(*)::text from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE') as tables
`);
const warehouses = await query<{ code: string }>(
  `select code from public.stock_locations order by code`
);
const migrations = await query<{ version: string }>(
  `select version from public.dyar_schema_migrations order by version`
);
console.log(JSON.stringify({
  ok: true,
  mode,
  mapped,
  counts: counts.rows[0],
  warehouses: warehouses.rows.map((row) => row.code),
  migrations: migrations.rows.map((row) => row.version),
}, null, 2));
await closeDatabase();
