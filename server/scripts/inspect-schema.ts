import { closeDatabase, query, switchDatabase } from '../src/db.js';

const ERD_LOGICAL = [
  'users', 'roles', 'permissions', 'user_roles', 'role_permissions', 'departments',
  'staff', 'project_members', 'audit_events', 'customers', 'ad_campaigns', 'leads',
  'customer_status_history', 'lead_status_history', 'customer_interactions', 'units',
  'projects', 'project_stages', 'site_surveys', 'survey_schedule_history', 'rooms',
  'room_requirements', 'files', 'project_documents', 'document_versions', 'survey_documents',
  'drawing_requests', 'drawing_revisions', 'ai_runs', 'ai_run_inputs', 'boq_versions',
  'boq_lines', 'product_categories', 'units_of_measure', 'products', 'product_files',
  'suppliers', 'supplier_products', 'material_requests', 'material_request_lines', 'rfqs',
  'rfq_lines', 'rfq_suppliers', 'supplier_quotes', 'supplier_quote_lines', 'quote_awards',
  'purchase_orders', 'purchase_order_lines', 'goods_receipts', 'goods_receipt_lines',
  'stock_locations', 'stock_transactions', 'stock_movements', 'stock_counts', 'stock_count_lines',
  'customer_quotes', 'customer_quote_lines', 'customer_communications', 'customer_quote_decisions',
  'contracts', 'contract_addenda', 'contract_lines', 'contractors', 'work_orders',
  'daily_site_reports', 'inspection_requests', 'inspection_checklist_items', 'snags',
  'stage_handovers', 'workflow_cases', 'workflow_steps', 'approval_decisions', 'tasks',
  'notifications', 'accounts', 'fiscal_periods', 'stage_budget_versions', 'stage_cost_adjustments',
  'customer_invoices', 'customer_invoice_lines', 'supplier_invoices', 'supplier_invoice_lines',
  'contractor_claims', 'expenses', 'financial_accounts', 'payments', 'payment_allocations',
  'journal_entries', 'journal_lines', 'stock_valuations',
];

const mode = await switchDatabase('migration');
const tables = await query<{ table_name: string }>(
  `select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1`
);
const fks = await query<{ table_name: string; column_name: string; foreign_table: string; foreign_column: string }>(
  `select tc.table_name, kcu.column_name, ccu.table_name as foreign_table, ccu.column_name as foreign_column
   from information_schema.table_constraints tc
   join information_schema.key_column_usage kcu on tc.constraint_name = kcu.constraint_name
   join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name
   where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema = 'public'
   order by 1,2`
);
const rls = await query<{ tablename: string; rowsecurity: boolean }>(
  `select c.relname as tablename, c.relrowsecurity as rowsecurity
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname='public' and c.relkind='r' order by 1`
);
const policies = await query<{ tablename: string; policyname: string; roles: string[] }>(
  `select tablename, policyname, roles from pg_policies where schemaname='public' order by 1`
);
const grants = await query<{ table_name: string; grantee: string; privilege_type: string }>(
  `select table_name, grantee, privilege_type
   from information_schema.role_table_grants
   where table_schema='public' and grantee in ('anon','authenticated','dyar_api','dyar_runtime','PUBLIC')
   order by table_name, grantee, privilege_type`
);
const migrations = await query<{ version: string }>(`select version from dyar_schema_migrations order by 1`);
const roles = await query<{ code: string }>(`select code from roles order by 1`);
const permCount = await query<{ n: string }>(`select count(*)::text as n from permissions`);
const users = await query<{ username: string; is_root: boolean; login_enabled: boolean }>(
  `select username, is_root, login_enabled from users where is_synthetic=false order by username`
);
const warehouses = await query<{ code: string }>(`select code from stock_locations order by 1`);
const createPriv = await query<{ role: string; can_create: boolean }>(
  `select r.rolname as role, has_schema_privilege(r.rolname, 'public', 'CREATE') as can_create
   from pg_roles r where r.rolname in ('dyar_api','dyar_runtime', current_user)`
);

const present = new Set(tables.rows.map((row) => row.table_name));
const missingLogical = ERD_LOGICAL.filter((name) => !present.has(name) && name !== 'accounts');
const renamed = present.has('gl_accounts') ? ['accounts -> gl_accounts'] : [];
const noRls = rls.rows.filter((row) => !row.rowsecurity).map((row) => row.tablename);
const tablesWithoutDeny = tables.rows
  .map((row) => row.table_name)
  .filter((name) => !policies.rows.some((p) => p.tablename === name && p.policyname === 'deny_anon_authenticated'));

console.log(JSON.stringify({
  ok: true,
  mode,
  tableCount: tables.rows.length,
  migrations: migrations.rows.map((row) => row.version),
  roles: roles.rows.map((row) => row.code),
  permissionCount: Number(permCount.rows[0]?.n || 0),
  users: users.rows.map((row) => ({
    username: row.username,
    isRoot: row.is_root,
    loginEnabled: row.login_enabled,
  })),
  warehouses: warehouses.rows.map((row) => row.code),
  erd: {
    missingLogical,
    renamed,
    prototypeKept: ['leads', 'projects', 'staff', 'tasks', 'notifications', 'drawing_requests', 'material_requests', 'inspection_requests', 'snags', 'daily_site_reports'],
  },
  fkCount: fks.rows.length,
  rlsDisabled: noRls,
  missingDenyPolicy: tablesWithoutDeny,
  createPrivileges: createPriv.rows,
  anonGrants: grants.rows.filter((row) => row.grantee === 'anon' || row.grantee === 'authenticated' || row.grantee === 'PUBLIC'),
}, null, 2));
await closeDatabase();
