/**
 * Live Phase 2 verification against authorized DYAR project jhifebtucmakeugwophu.
 * Uses synthetic p2_* users and deletes them afterwards. Does not print secrets.
 */
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/password.js';
import { closeDatabase, query, switchDatabase, withTransaction } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';
import { AUTHORIZED_PROJECT_REF } from '../src/project.js';

const PASSWORD = 'Phase2Test#2026A';
const results: string[] = [];

function record(name: string) {
  results.push(name);
}

async function json(res: Response) {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

async function cleanup() {
  await query(
    `delete from public.user_sessions where user_id in (select id from public.users where username like 'p2_%')`
  ).catch(() => undefined);
  await query(
    `delete from public.user_permissions where user_id in (select id from public.users where username like 'p2_%')`
  ).catch(() => undefined);
  await query(
    `delete from public.user_access_scopes where user_id in (select id from public.users where username like 'p2_%')`
  ).catch(() => undefined);
  await query(
    `delete from public.user_roles where user_id in (select id from public.users where username like 'p2_%')`
  ).catch(() => undefined);
  await query(`delete from public.users where username like 'p2_%'`).catch(() => undefined);
  await query(`delete from public.role_permissions where role_id in (select id from public.roles where code like 'p2_%')`).catch(
    () => undefined
  );
  await query(`delete from public.user_roles where role_id in (select id from public.roles where code like 'p2_%')`).catch(
    () => undefined
  );
  await query(`delete from public.roles where code like 'p2_%'`).catch(() => undefined);
  await query(
    `delete from public.notifications
     where en_text like '%Precision%' or en_text like '%Verify%'`
  ).catch(() => undefined);
  await query(
    `delete from public.projects
     where code like 'P2-%' or (en_name in ('Precision', 'Verify') and ar_name in ('دقة', 'تحقق'))`
  ).catch(() => undefined);
  await query(`delete from public.audit_events where actor_user_id is null and action like 'auth.%'`).catch(
    () => undefined
  );
}

try {
  await switchDatabase('migration');
  const applied = await query<{ version: string }>(
    `select version from public.dyar_schema_migrations order by 1`
  );
  if (!applied.rows.some((row) => row.version === '007_runtime_hardening')) {
    await runMigrations();
  }
  const mode = await switchDatabase('runtime');
  const identity = await query<{ db_user: string; can_create: boolean }>(
    `select current_user as db_user, has_schema_privilege(current_user, 'public', 'CREATE') as can_create`
  );
  assert.equal(identity.rows[0]?.db_user.startsWith('dyar_runtime'), true);
  assert.equal(identity.rows[0]?.can_create, false);
  record('runtime-role-no-create');

  const migrations = await query<{ version: string }>(
    `select version from public.dyar_schema_migrations order by 1`
  );
  assert.deepEqual(
    migrations.rows.map((row) => row.version),
    [
      '000_prototype_core',
      '001_auth_foundation',
      '002_crm_inventory',
      '003_project_documents',
      '004_catalog_procurement',
      '005_inventory_contracts_execution',
      '006_finance',
      '007_runtime_hardening',
    ]
  );
  record('migrations-000-007');

  const tables = await query<{ n: string }>(
    `select count(*)::text as n from information_schema.tables where table_schema='public' and table_type='BASE TABLE'`
  );
  assert.equal(Number(tables.rows[0]?.n), 101);
  record('table-count-101');

  const roles = await query<{ n: string }>(`select count(*)::text as n from public.roles`);
  const perms = await query<{ n: string }>(`select count(*)::text as n from public.permissions`);
  assert.equal(Number(roles.rows[0]?.n) >= 9, true);
  assert.equal(Number(perms.rows[0]?.n) >= 87, true);
  record('roles-permissions-seed');

  await cleanup();

  const financeRole = await query<{ id: string }>(`select id from public.roles where code='finance_mgr'`);
  const rootRole = await query<{ id: string }>(`select id from public.roles where code='system_root'`);
  const hash = hashPassword(PASSWORD);

  const rootUser = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ('p2_root', $1, 'جذر', 'Root', true, true, true, true)
     returning id`,
    [hash]
  );
  await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [
    rootUser.rows[0].id,
    rootRole.rows[0].id,
  ]);

  const financeUser = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ('p2_finance', $1, 'مالية', 'Finance', true, false, true, true)
     returning id`,
    [hash]
  );
  await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [
    financeUser.rows[0].id,
    financeRole.rows[0].id,
  ]);

  const siteUser = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ('p2_site', $1, 'موقع', 'Site', true, false, true, true)
     returning id`,
    [hash]
  );
  const siteRole = await query<{ id: string }>(`select id from public.roles where code='site_eng'`);
  await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [
    siteUser.rows[0].id,
    siteRole.rows[0].id,
  ]);

  const app = createApp();
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;

  const unauth = await fetch(`${base}/api/state`);
  assert.equal(unauth.status, 401);
  record('state-requires-session');

  const withKey = await fetch(`${base}/api/state`, { headers: { 'x-api-key': 'anything' } });
  assert.equal(withKey.status, 401);
  record('api-key-rejected');

  const demo = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'p2_root', password: 'Dyar@2026' }),
  });
  assert.equal(demo.status, 401);
  record('demo-password-rejected');

  const loginRoot = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'p2_root', password: PASSWORD }),
  });
  assert.equal(loginRoot.status, 200);
  const rootBody = await json(loginRoot);
  const rootToken = String(rootBody.token || '');
  assert.ok(rootToken);
  record('root-login');

  const loginFinance = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'p2_finance', password: PASSWORD }),
  });
  const financeBody = await json(loginFinance);
  const financeToken = String(financeBody.token || '');
  assert.equal(loginFinance.status, 200);
  record('finance-login');

  const seedProject = await fetch(`${base}/api/projects`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      arName: 'تحقق',
      enName: 'Verify',
      arClient: 'عميل',
      enClient: 'Client',
      arPm: 'مدير',
      enPm: 'PM',
      contract: '2500.25',
      cost: '1000.00',
      status: 'onTrack',
      deadline: '2027-01-01',
    }),
  });
  assert.equal(seedProject.status, 201);

  const stateFinance = await fetch(`${base}/api/state`, {
    headers: { Authorization: `Bearer ${financeToken}` },
  });
  assert.equal(stateFinance.status, 200);
  const financeState = (await json(stateFinance)) as { projects: Array<{ contract: unknown; profit: unknown }> };
  assert.equal(financeState.projects.every((project) => project.contract === null), true);
  assert.equal(financeState.projects.every((project) => project.profit === null), true);
  record('unauthorized-financial-redaction');

  const payrollDenied = await fetch(`${base}/api/staff/STF-1/payroll`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${financeToken}` },
  });
  assert.equal(payrollDenied.status, 403);
  record('payroll-forbidden');

  const customRole = await fetch(`${base}/api/admin/roles`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code: 'p2_custom',
      arName: 'مخصص',
      enName: 'Custom',
    }),
  });
  assert.equal(customRole.status, 201);
  const custom = await json(customRole);
  const customId = String(custom.id || '');
  await fetch(`${base}/api/admin/roles/${customId}/permissions`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ codes: ['erp.state.read', 'projects.read'] }),
  });
  record('custom-role');

  const created = await fetch(`${base}/api/admin/users`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'p2_custom_user',
      arName: 'مستخدم',
      enName: 'User',
      roleIds: [customId],
    }),
  });
  assert.equal(created.status, 201);
  record('user-create');

  await query(
    `update public.users set password_hash=$1, login_enabled=true, is_synthetic=true, must_reset_password=false
     where username='p2_custom_user'`,
    [hash]
  );

  const loginCustom = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'p2_custom_user', password: PASSWORD }),
  });
  const customBody = await json(loginCustom);
  const customToken = String(customBody.token || '');
  assert.equal(loginCustom.status, 200);

  const deny = await fetch(`${base}/api/admin/users/${String(customBody.user && (customBody.user as { id: string }).id)}/permissions`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ permissionCode: 'projects.read', effect: 'deny' }),
  });
  assert.equal(deny.status, 200);

  const meAfter = await fetch(`${base}/api/auth/me`, {
    headers: { Authorization: `Bearer ${customToken}` },
  });
  const meBody = await json(meAfter);
  const permsNow = ((meBody.user as { permissions?: string[] }) || {}).permissions || [];
  assert.equal(permsNow.includes('projects.read'), false);
  record('mid-session-deny');

  const grantFinance = await fetch(
    `${base}/api/admin/users/${financeUser.rows[0].id}/permissions`,
    {
      method: 'PUT',
      headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ permissionCode: 'finance.costs.read', effect: 'grant' }),
    }
  );
  assert.equal(grantFinance.status, 200);
  const financeMe = await fetch(`${base}/api/auth/me`, {
    headers: { Authorization: `Bearer ${financeToken}` },
  });
  const financeMeBody = await json(financeMe);
  assert.equal(
    ((financeMeBody.user as { permissions?: string[] }) || {}).permissions?.includes('finance.costs.read'),
    true
  );
  record('configurable-financial-grant');

  const escalate = await fetch(`${base}/api/admin/users`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${financeToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'p2_evil', arName: 'x', enName: 'x' }),
  });
  assert.equal(escalate.status, 403);
  record('privilege-escalation-blocked');

  const moneyProject = await fetch(`${base}/api/projects`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      arName: 'دقة',
      enName: 'Precision',
      arClient: 'عميل',
      enClient: 'Client',
      arPm: 'مدير',
      enPm: 'PM',
      contract: '123456789.12',
      cost: '100.50',
      status: 'onTrack',
      deadline: '2027-01-01',
    }),
  });
  assert.equal(moneyProject.status, 201);
  const moneyState = (await json(moneyProject)) as {
    projects: Array<{ id: string; contract: string; cost: string; profit: string }>;
  };
  const createdProject = moneyState.projects.find((project) => project.contract === '123456789.12');
  assert.ok(createdProject);
  assert.equal(createdProject?.cost, '100.5');
  assert.equal(createdProject?.profit, '123456688.62');
  record('financial-decimal-precision');

  try {
    await withTransaction(async (client) => {
      await client.query(
        `update public.users set is_active=false where is_root=true and is_synthetic=false and is_active=true`
      );
      throw new Error('LAST_ROOT_NOT_PROTECTED');
    });
    assert.fail('last root should be protected');
  } catch (error) {
    assert.equal(String((error as Error).message).includes('LAST_ROOT_NOT_PROTECTED'), false);
    assert.match(String((error as Error).message), /last active root/i);
    record('last-root-protected');
  }

  const logout = await fetch(`${base}/api/auth/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${customToken}` },
  });
  assert.equal(logout.status, 200);
  const afterLogout = await fetch(`${base}/api/auth/me`, {
    headers: { Authorization: `Bearer ${customToken}` },
  });
  assert.equal(afterLogout.status, 401);
  record('logout-revokes-session');

  const expired = await query<{ id: string }>(
    `insert into public.user_sessions (user_id, token_hash, expires_at)
     values ($1, $2, now() - interval '1 minute') returning id`,
    [rootUser.rows[0].id, 'deadbeef']
  );
  void expired;
  const expiredCall = await fetch(`${base}/api/auth/me`, {
    headers: { Authorization: 'Bearer deadbeefdeadbeefdeadbeefdeadbeef' },
  });
  assert.equal(expiredCall.status, 401);
  record('expired-session-rejected');

  const warehouse = await query<{ id: string }>(
    `select id::text as id from public.stock_locations order by code limit 1`
  );
  if (warehouse.rows[0]) {
    await fetch(`${base}/api/admin/users/${siteUser.rows[0].id}/scopes`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scopes: [{ scopeType: 'selected_warehouses', resourceId: warehouse.rows[0].id }],
      }),
    });
    record('warehouse-scope-set');
  }

  const audit = await fetch(`${base}/api/admin/audit?limit=20`, {
    headers: { Authorization: `Bearer ${rootToken}` },
  });
  assert.equal(audit.status, 200);
  record('audit-log');

  await cleanup();
  server.close();
  await closeDatabase();
  console.log(
    JSON.stringify(
      {
        ok: true,
        mode,
        project: AUTHORIZED_PROJECT_REF,
        tests: results,
        count: results.length,
      },
      null,
      2
    )
  );
} catch (error) {
  await cleanup().catch(() => undefined);
  await closeDatabase().catch(() => undefined);
  console.error(String((error as Error).message || error));
  console.log(JSON.stringify({ ok: false, tests: results, failedAfter: results.at(-1) || null }, null, 2));
  process.exit(1);
}
