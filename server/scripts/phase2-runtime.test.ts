/**
 * Live Phase 2.1 verification against authorized DYAR project jhifebtucmakeugwophu.
 * Uses synthetic records tagged with a unique run id and deletes only those ids.
 * Does not run migrations, delete audit rows, or print secrets.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { hashPassword, hashToken, randomToken } from '../src/auth/password.js';
import { closeDatabase, query, withTransaction } from '../src/db.js';
import { AUTHORIZED_PROJECT_REF } from '../src/project.js';
import { REQUIRED_MIGRATIONS, assertRuntimeReady } from '../src/readiness.js';

const PASSWORD = 'Phase2Test#2026A';
const RUN = `p21_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;
const results: string[] = [];

const fixture = {
  userIds: [] as string[],
  roleIds: [] as string[],
  projectCodes: [] as string[],
  notificationCodes: [] as string[],
  dailyCodes: [] as string[],
};

function record(name: string) {
  results.push(name);
}

async function json(res: Response) {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

function cookieHeader(res: Response): string {
  const raw = res.headers.get('set-cookie') || '';
  return raw.split(';')[0] || '';
}

async function cleanup() {
  if (fixture.dailyCodes.length) {
    await query(`delete from public.daily_site_reports where code = any($1::text[])`, [fixture.dailyCodes]);
  }
  if (fixture.notificationCodes.length) {
    await query(`delete from public.notifications where code = any($1::text[])`, [fixture.notificationCodes]);
  }
  if (fixture.projectCodes.length) {
    await query(`delete from public.projects where code = any($1::text[])`, [fixture.projectCodes]);
  }
  if (fixture.userIds.length) {
    await query(`delete from public.user_sessions where user_id = any($1::uuid[])`, [fixture.userIds]);
    await query(`delete from public.password_resets where user_id = any($1::uuid[])`, [fixture.userIds]);
    await query(`delete from public.user_permissions where user_id = any($1::uuid[])`, [fixture.userIds]);
    await query(`delete from public.user_access_scopes where user_id = any($1::uuid[])`, [fixture.userIds]);
    await query(`delete from public.user_roles where user_id = any($1::uuid[])`, [fixture.userIds]);
    // Keep user rows: audit_events.actor_user_id is append-only and may reference them.
    await query(
      `update public.users
       set is_active = false, login_enabled = false, is_synthetic = true, updated_at = now()
       where id = any($1::uuid[])`,
      [fixture.userIds]
    );
  }
  if (fixture.roleIds.length) {
    await query(`delete from public.role_permissions where role_id = any($1::uuid[])`, [fixture.roleIds]);
    await query(`delete from public.user_roles where role_id = any($1::uuid[])`, [fixture.roleIds]);
    await query(`delete from public.roles where id = any($1::uuid[])`, [fixture.roleIds]);
  }
}

async function trackProjectNotifications(code: string) {
  const rows = await query<{ code: string }>(
    `select code from public.notifications where en_text like $1 or ar_text like $1`,
    [`%${code}%`]
  );
  fixture.notificationCodes.push(...rows.rows.map((row) => row.code));
}

try {
  const ready = await assertRuntimeReady();
  assert.equal(ready.user.startsWith('dyar_runtime'), true);
  record('runtime-role-no-create');

  const migrations = await query<{ version: string }>(
    `select version from public.dyar_schema_migrations order by 1`
  );
  const applied = migrations.rows.map((row) => row.version);
  for (const version of REQUIRED_MIGRATIONS) {
    assert.equal(applied.includes(version), true, `missing ${version}`);
  }
  record('required-migrations');

  const tables = await query<{ n: string }>(
    `select count(*)::text as n from information_schema.tables where table_schema='public' and table_type='BASE TABLE'`
  );
  assert.equal(Number(tables.rows[0]?.n) >= 101, true);
  record('table-count-foundation');

  const roles = await query<{ n: string }>(`select count(*)::text as n from public.roles`);
  const perms = await query<{ n: string }>(`select count(*)::text as n from public.permissions`);
  assert.equal(Number(roles.rows[0]?.n) >= 9, true);
  assert.equal(Number(perms.rows[0]?.n) >= 87, true);
  record('roles-permissions-seed');

  const financeRole = await query<{ id: string }>(`select id from public.roles where code='finance_mgr'`);
  const rootRole = await query<{ id: string }>(`select id from public.roles where code='system_root'`);
  const siteRole = await query<{ id: string }>(`select id from public.roles where code='site_eng'`);
  const hash = hashPassword(PASSWORD);

  const rootUser = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1, $2, 'جذر', 'Root', true, true, true, true)
     returning id`,
    [`${RUN}_root`, hash]
  );
  fixture.userIds.push(rootUser.rows[0].id);
  await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [
    rootUser.rows[0].id,
    rootRole.rows[0].id,
  ]);
  await query(`insert into public.user_access_scopes (user_id, scope_type) values ($1,'all_resources')`, [
    rootUser.rows[0].id,
  ]);

  const financeUser = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1, $2, 'مالية', 'Finance', true, false, true, true)
     returning id`,
    [`${RUN}_finance`, hash]
  );
  fixture.userIds.push(financeUser.rows[0].id);
  await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [
    financeUser.rows[0].id,
    financeRole.rows[0].id,
  ]);

  const siteUser = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1, $2, 'موقع', 'Site', true, false, true, true)
     returning id`,
    [`${RUN}_site`, hash]
  );
  fixture.userIds.push(siteUser.rows[0].id);
  await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [
    siteUser.rows[0].id,
    siteRole.rows[0].id,
  ]);

  const protectedRoot = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1, $2, 'محمي', 'Protected', true, true, true, false)
     returning id`,
    [`${RUN}_protected`, hash]
  );
  fixture.userIds.push(protectedRoot.rows[0].id);
  await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [
    protectedRoot.rows[0].id,
    rootRole.rows[0].id,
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
    body: JSON.stringify({ username: `${RUN}_root`, password: 'Dyar@2026' }),
  });
  assert.equal(demo.status, 401);
  record('demo-password-rejected');

  const loginRoot = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: `${RUN}_root`, password: PASSWORD }),
  });
  assert.equal(loginRoot.status, 200);
  const rootBody = await json(loginRoot);
  const rootToken = String(rootBody.token || '');
  assert.ok(rootToken);
  const rootCookie = cookieHeader(loginRoot);
  assert.ok(rootCookie.startsWith('dyar_sid='));
  record('root-login');

  const loginFinance = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: `${RUN}_finance`, password: PASSWORD }),
  });
  assert.equal(loginFinance.status, 200);
  const financeBody = await json(loginFinance);
  const financeToken = String(financeBody.token || '');
  assert.ok(financeToken);
  record('finance-login');

  const loginSite = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: `${RUN}_site`, password: PASSWORD }),
  });
  assert.equal(loginSite.status, 200);
  const siteBody = await json(loginSite);
  const siteToken = String(siteBody.token || '');
  assert.ok(siteToken);
  record('site-login');

  const projectAName = `Verify ${RUN}`;
  const projectBName = `Precision ${RUN}`;
  const seedProject = await fetch(`${base}/api/projects`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      arName: `تحقق ${RUN}`,
      enName: projectAName,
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
  const seedState = (await json(seedProject)) as { projects: Array<{ id: string; enName: string; contract: string }> };
  const projectA = seedState.projects.find((project) => project.enName === projectAName);
  assert.ok(projectA);
  fixture.projectCodes.push(projectA.id);
  await trackProjectNotifications(projectA.id);
  const persistedA = await query<{ contract: string; en_name: string }>(
    `select contract::text as contract, en_name from public.projects where code = $1`,
    [projectA.id]
  );
  assert.equal(persistedA.rows[0]?.en_name, projectAName);
  assert.equal(persistedA.rows[0]?.contract, '2500.25');
  record('project-a-persisted');

  const moneyProject = await fetch(`${base}/api/projects`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      arName: `دقة ${RUN}`,
      enName: projectBName,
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
    projects: Array<{ id: string; enName: string; contract: string; cost: string; profit: string }>;
  };
  const projectB = moneyState.projects.find((project) => project.enName === projectBName);
  assert.ok(projectB);
  fixture.projectCodes.push(projectB.id);
  await trackProjectNotifications(projectB.id);
  const persistedB = await query<{ contract: string; cost: string; profit: string | null; commercial_status: string }>(
    `select contract::text as contract, cost::text as cost, profit::text as profit, commercial_status from public.projects where code = $1`,
    [projectB.id]
  );
  assert.equal(persistedB.rows[0]?.contract, '123456789.12');
  assert.equal(persistedB.rows[0]?.cost, '100.50');
  assert.equal(persistedB.rows[0]?.profit, null);
  assert.equal(persistedB.rows[0]?.commercial_status, 'preliminary');
  record('financial-decimal-precision');

  const projectARow = await query<{ uid: string; id: string }>(
    `select uid::text as uid, id::text as id from public.projects where code = $1`,
    [projectA.id]
  );
  const csrfBlocked = await fetch(`${base}/api/projects`, {
    method: 'POST',
    headers: {
      Cookie: rootCookie,
      Origin: 'http://evil.example',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      arName: 'x',
      enName: 'x',
      arClient: 'x',
      enClient: 'x',
      arPm: 'x',
      enPm: 'x',
      contract: '1',
      cost: '1',
      status: 'onTrack',
      deadline: '2027-01-01',
    }),
  });
  assert.equal(csrfBlocked.status, 403);
  record('csrf-cookie-origin-rejected');

  const scopesFinance = await fetch(`${base}/api/admin/users/${financeUser.rows[0].id}/scopes`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      scopes: [{ scopeType: 'selected_projects', resourceId: projectARow.rows[0].uid }],
    }),
  });
  assert.equal(scopesFinance.status, 200);
  const persistedFinanceScope = await query<{ n: string }>(
    `select count(*)::text as n from public.user_access_scopes where user_id = $1 and scope_type = 'selected_projects'`,
    [financeUser.rows[0].id]
  );
  assert.equal(persistedFinanceScope.rows[0]?.n, '1');

  const stateFinance = await fetch(`${base}/api/state`, {
    headers: { Authorization: `Bearer ${financeToken}` },
  });
  assert.equal(stateFinance.status, 200);
  const financeState = (await json(stateFinance)) as { projects: Array<{ id: string; contract: unknown; profit: unknown }> };
  assert.equal(financeState.projects.length >= 1, true);
  assert.equal(financeState.projects.some((project) => project.id === projectB.id), false);
  assert.equal(financeState.projects.every((project) => project.contract === null), true);
  assert.equal(financeState.projects.every((project) => project.profit === null), true);
  record('unauthorized-financial-redaction');

  const payrollDenied = await fetch(`${base}/api/staff/STF-1/payroll`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${financeToken}` },
  });
  assert.equal(payrollDenied.status, 403);
  record('payroll-forbidden');

  const warehouses = await query<{ id: string; code: string }>(
    `select id::text as id, code from public.stock_locations where code in ('WH-OCT','WH-TAG') order by code`
  );
  assert.equal(warehouses.rows.length >= 2, true);
  const oct = warehouses.rows.find((row) => row.code === 'WH-OCT');
  const tag = warehouses.rows.find((row) => row.code === 'WH-TAG');
  assert.ok(oct && tag);

  const siteScopes = await fetch(`${base}/api/admin/users/${siteUser.rows[0].id}/scopes`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      scopes: [
        { scopeType: 'selected_projects', resourceId: projectARow.rows[0].uid },
        { scopeType: 'selected_warehouses', resourceId: oct.id },
      ],
    }),
  });
  assert.equal(siteScopes.status, 200);

  const allowedProject = await fetch(`${base}/api/projects/${encodeURIComponent(projectA.id)}`, {
    headers: { Authorization: `Bearer ${siteToken}` },
  });
  assert.equal(allowedProject.status, 200);
  const allowedProjectBody = await json(allowedProject);
  assert.equal(String(allowedProjectBody.code || ''), projectA.id);
  record('authorized-project-read');

  const deniedProject = await fetch(`${base}/api/projects/${encodeURIComponent(projectB.id)}`, {
    headers: { Authorization: `Bearer ${siteToken}` },
  });
  assert.equal(deniedProject.status, 403);
  const stillB = await query<{ n: string }>(`select count(*)::text as n from public.projects where code = $1`, [
    projectB.id,
  ]);
  assert.equal(stillB.rows[0]?.n, '1');
  record('unauthorized-project-rejected');

  const allowedWh = await fetch(`${base}/api/warehouses/${encodeURIComponent(oct.id)}`, {
    headers: { Authorization: `Bearer ${siteToken}` },
  });
  assert.equal(allowedWh.status, 200);
  const deniedWh = await fetch(`${base}/api/warehouses/${encodeURIComponent(tag.id)}`, {
    headers: { Authorization: `Bearer ${siteToken}` },
  });
  assert.equal(deniedWh.status, 403);
  record('unauthorized-warehouse-rejected');

  const deniedDaily = await fetch(`${base}/api/daily-reports`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${siteToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      workers: 2,
      weather: 'clear',
      activities: `blocked ${RUN}`,
      arProj: `دقة ${RUN}`,
      enProj: projectBName,
    }),
  });
  assert.equal(deniedDaily.status, 403);
  const blockedDaily = await query<{ n: string }>(
    `select count(*)::text as n from public.daily_site_reports where activities = $1`,
    [`blocked ${RUN}`]
  );
  assert.equal(blockedDaily.rows[0]?.n, '0');
  record('unauthorized-project-write-rejected');

  const allowedDaily = await fetch(`${base}/api/daily-reports`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${siteToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      workers: 4,
      weather: 'clear',
      activities: `allowed ${RUN}`,
      arProj: `تحقق ${RUN}`,
      enProj: projectAName,
    }),
  });
  assert.equal(allowedDaily.status, 201);
  const dailyRow = await query<{ code: string }>(
    `select code from public.daily_site_reports where activities = $1`,
    [`allowed ${RUN}`]
  );
  assert.equal(dailyRow.rows.length, 1);
  fixture.dailyCodes.push(dailyRow.rows[0].code);
  record('authorized-project-write');

  const customRole = await fetch(`${base}/api/admin/roles`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code: `${RUN}_custom`,
      arName: 'مخصص',
      enName: 'Custom',
    }),
  });
  assert.equal(customRole.status, 201);
  const custom = await json(customRole);
  const customId = String(custom.id || '');
  assert.ok(customId);
  fixture.roleIds.push(customId);
  const customPerms = await fetch(`${base}/api/admin/roles/${customId}/permissions`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      codes: [
        'erp.state.read',
        'projects.read',
        'users.create',
        'users.update',
        'users.read',
        'roles.manage',
        'permissions.manage',
      ],
    }),
  });
  assert.equal(customPerms.status, 200);
  record('custom-role');

  const created = await fetch(`${base}/api/admin/users`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: `${RUN}_delegate`,
      arName: 'مفوض',
      enName: 'Delegate',
      roleIds: [customId],
    }),
  });
  assert.equal(created.status, 201);
  const createdBody = await json(created);
  const delegateId = String(createdBody.id || '');
  assert.ok(delegateId);
  fixture.userIds.push(delegateId);
  const persistedDelegate = await query<{ username: string }>(`select username from public.users where id = $1`, [
    delegateId,
  ]);
  assert.equal(persistedDelegate.rows[0]?.username, `${RUN}_delegate`);
  record('user-create');

  await query(
    `update public.users set password_hash=$1, login_enabled=true, is_synthetic=true, must_reset_password=false
     where id=$2`,
    [hash, delegateId]
  );

  const loginDelegate = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: `${RUN}_delegate`, password: PASSWORD }),
  });
  assert.equal(loginDelegate.status, 200);
  const delegateBody = await json(loginDelegate);
  const delegateToken = String(delegateBody.token || '');
  assert.ok(delegateToken);

  const deny = await fetch(`${base}/api/admin/users/${delegateId}/permissions`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ permissionCode: 'projects.read', effect: 'deny' }),
  });
  assert.equal(deny.status, 200);
  const persistedDeny = await query<{ effect: string }>(
    `select up.effect
     from public.user_permissions up
     join public.permissions p on p.id = up.permission_id
     where up.user_id = $1 and p.code = 'projects.read'`,
    [delegateId]
  );
  assert.equal(persistedDeny.rows[0]?.effect, 'deny');

  const meAfter = await fetch(`${base}/api/auth/me`, {
    headers: { Authorization: `Bearer ${delegateToken}` },
  });
  const meBody = await json(meAfter);
  const permsNow = ((meBody.user as { permissions?: string[] }) || {}).permissions || [];
  assert.equal(permsNow.includes('projects.read'), false);
  record('mid-session-deny');

  const grantFinance = await fetch(`${base}/api/admin/users/${financeUser.rows[0].id}/permissions`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ permissionCode: 'finance.costs.read', effect: 'grant' }),
  });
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
    body: JSON.stringify({ username: `${RUN}_evil`, arName: 'x', enName: 'x' }),
  });
  assert.equal(escalate.status, 403);
  const evil = await query<{ n: string }>(`select count(*)::text as n from public.users where username = $1`, [
    `${RUN}_evil`,
  ]);
  assert.equal(evil.rows[0]?.n, '0');
  record('privilege-escalation-blocked');

  const delegateGrant = await fetch(`${base}/api/admin/users/${siteUser.rows[0].id}/permissions`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${delegateToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ permissionCode: 'finance.costs.read', effect: 'grant' }),
  });
  assert.equal(delegateGrant.status, 403);
  const noFinanceGrant = await query<{ n: string }>(
    `select count(*)::text as n
     from public.user_permissions up
     join public.permissions p on p.id = up.permission_id
     where up.user_id = $1 and p.code = 'finance.costs.read'`,
    [siteUser.rows[0].id]
  );
  assert.equal(noFinanceGrant.rows[0]?.n, '0');
  record('undelegable-permission-blocked');

  const expandScope = await fetch(`${base}/api/admin/users/${siteUser.rows[0].id}/scopes`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${delegateToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ scopes: [{ scopeType: 'all_resources' }] }),
  });
  assert.equal(expandScope.status, 403);
  record('scope-expansion-blocked');

  const resetRoot = await fetch(`${base}/api/admin/users/${protectedRoot.rows[0].id}/reset-password`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${delegateToken}` },
  });
  assert.equal(resetRoot.status, 403);
  const noReset = await query<{ n: string }>(
    `select count(*)::text as n from public.password_resets where user_id = $1`,
    [protectedRoot.rows[0].id]
  );
  assert.equal(noReset.rows[0]?.n, '0');
  record('protected-root-reset-blocked');

  const selfRoles = await fetch(`${base}/api/admin/users/${delegateId}/roles`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${delegateToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ roleIds: [rootRole.rows[0].id] }),
  });
  assert.equal(selfRoles.status, 403);
  record('self-escalation-blocked');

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
    headers: { Authorization: `Bearer ${delegateToken}` },
  });
  assert.equal(logout.status, 200);
  const afterLogout = await fetch(`${base}/api/auth/me`, {
    headers: { Authorization: `Bearer ${delegateToken}` },
  });
  assert.equal(afterLogout.status, 401);
  record('logout-revokes-session');

  const expiredRaw = randomToken(32);
  await query(
    `insert into public.user_sessions (user_id, token_hash, expires_at)
     values ($1, $2, now() - interval '1 minute')`,
    [rootUser.rows[0].id, hashToken(expiredRaw)]
  );
  const expiredCall = await fetch(`${base}/api/auth/me`, {
    headers: { Authorization: `Bearer ${expiredRaw}` },
  });
  assert.equal(expiredCall.status, 401);
  record('expired-session-rejected');

  const audit = await fetch(`${base}/api/admin/audit?limit=20`, {
    headers: { Authorization: `Bearer ${rootToken}` },
  });
  assert.equal(audit.status, 200);
  record('audit-log');

  await cleanup();
  const leftover = await query<{ n: string }>(
    `select count(*)::text as n from public.users where id = any($1::uuid[]) and login_enabled = true`,
    [fixture.userIds]
  );
  assert.equal(leftover.rows[0]?.n, '0');
  server.close();
  await closeDatabase();
  console.log(
    JSON.stringify(
      {
        ok: true,
        mode: ready.mode,
        project: AUTHORIZED_PROJECT_REF,
        run: RUN,
        tests: results,
        count: results.length,
      },
      null,
      2
    )
  );
} catch (error) {
  try {
    await cleanup();
  } catch (cleanupError) {
    console.error(`cleanup failed: ${String((cleanupError as Error).message || cleanupError)}`);
  }
  await closeDatabase().catch(() => undefined);
  console.error(String((error as Error).message || error));
  console.log(JSON.stringify({ ok: false, run: RUN, tests: results, failedAfter: results.at(-1) || null }, null, 2));
  process.exit(1);
}
