/**
 * Create-staff API: permission, project scope, payroll confidentiality.
 * Isolated loopback only.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import '../config.ts';
import { createApp } from '../app.ts';
import { hashPassword } from '../auth/password.ts';
import { closeDatabase, query } from '../db.ts';
import { assertRuntimeReady } from '../readiness.ts';
import {
  assertIsolatedLiveIdentity,
  attachIsolatedTestDatabase,
  detachIsolatedTestDatabase,
} from '../sync/isolated-test-database.ts';

const RUN = `hrst_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;
const PASSWORD = 'HrStaff#2026A';
const fixture = {
  userIds: [] as string[],
  projectCodes: [] as string[],
  staffCodes: [] as string[],
};

async function json(res: Response) {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

async function cleanup() {
  if (fixture.staffCodes.length) {
    await query(`delete from public.staff where code = any($1::text[])`, [fixture.staffCodes]);
  }
  if (fixture.projectCodes.length) {
    await query(`delete from public.projects where code = any($1::text[])`, [fixture.projectCodes]);
  }
  if (fixture.userIds.length) {
    await query(`delete from public.user_sessions where user_id = any($1::uuid[])`, [fixture.userIds]);
    await query(`delete from public.user_permissions where user_id = any($1::uuid[])`, [fixture.userIds]);
    await query(`delete from public.user_access_scopes where user_id = any($1::uuid[])`, [fixture.userIds]);
    await query(
      `update public.users
       set is_active = false, login_enabled = false, is_synthetic = true, updated_at = now()
       where id = any($1::uuid[])`,
      [fixture.userIds]
    );
  }
}

async function grant(userId: string, codes: string[]) {
  for (const code of codes) {
    await query(
      `insert into public.user_permissions (user_id, permission_id, effect)
       select $1, p.id, 'grant' from public.permissions p where p.code = $2
       on conflict (user_id, permission_id) do update set effect = 'grant'`,
      [userId, code]
    );
  }
}

async function main() {
  process.env.DYAR_ISOLATED_TEST_DATABASE = '1';
  attachIsolatedTestDatabase();
  await assertRuntimeReady();
  const identity = await query<{ db_name: string; db_user: string; server_addr: string | null }>(
    `select current_database() as db_name, current_user as db_user, inet_server_addr()::text as server_addr`
  );
  assertIsolatedLiveIdentity(identity.rows[0] || {});

  const perm = await query(`select 1 from public.permissions where code = 'hr.create'`);
  assert.ok(perm.rowCount, 'hr.create must be seeded');
  const counter = await query(`select 1 from public.id_counters where entity = 'staff'`);
  assert.ok(counter.rowCount, 'staff id counter must exist');

  const hash = hashPassword(PASSWORD);
  const hrUser = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1,$2,'موارد','HR',true,false,true,true) returning id`,
    [`${RUN}_hr`, hash]
  );
  const deniedUser = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1,$2,'موقع','Site',true,false,true,true) returning id`,
    [`${RUN}_site`, hash]
  );
  fixture.userIds.push(hrUser.rows[0].id, deniedUser.rows[0].id);
  await query(`insert into public.user_access_scopes (user_id, scope_type) values ($1,'all_resources'),($2,'all_resources')`, [
    hrUser.rows[0].id,
    deniedUser.rows[0].id,
  ]);
  await grant(hrUser.rows[0].id, ['hr.read', 'hr.create', 'erp.state.read']);
  await grant(deniedUser.rows[0].id, ['hr.read', 'erp.state.read']);

  const projectCode = `PRJ-${RUN}`;
  fixture.projectCodes.push(projectCode);
  const project = await query<{ code: string }>(
    `insert into public.projects (
       code, ar_name, en_name, ar_client, en_client, ar_pm, en_pm,
       contract, cost, profit, completion, status, deadline
     ) values ($1,'مشروع اختبار','Test Project','عميل','Client','م','M',0,0,0,0,'onTrack','2027-12-31')
     returning code`,
    [projectCode]
  );
  assert.equal(project.rows[0].code, projectCode);

  const app = createApp();
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;

  try {
    const login = async (username: string) => {
      const res = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password: PASSWORD }),
      });
      assert.equal(res.status, 200, `login ${username}`);
      const body = await json(res);
      return String(body.token || '');
    };

    const hrToken = await login(`${RUN}_hr`);
    const deniedToken = await login(`${RUN}_site`);

    const payload = {
      arName: `مهندس ${RUN}`,
      enName: `Eng ${RUN}`,
      arTitle: 'مهندس موقع',
      enTitle: 'Site Engineer',
      dept: 'site',
      projectId: projectCode,
      status: 'active',
    };

    const forbiddenCreate = await fetch(`${base}/api/staff`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${deniedToken}` },
      body: JSON.stringify(payload),
    });
    assert.equal(forbiddenCreate.status, 403);

    const payrollLeak = await fetch(`${base}/api/staff`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${hrToken}` },
      body: JSON.stringify({ ...payload, basic: '15000' }),
    });
    assert.equal(payrollLeak.status, 403);

    const created = await fetch(`${base}/api/staff`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${hrToken}` },
      body: JSON.stringify(payload),
    });
    assert.equal(created.status, 201);
    const createdBody = await json(created);
    const staff = (createdBody.staff as Array<{ id: string; arName: string; basic: unknown }>) || [];
    const row = staff.find((item) => item.arName === payload.arName);
    assert.ok(row, 'created staff appears in state');
    fixture.staffCodes.push(row.id);
    assert.equal(row.basic, null, 'payroll redacted without hr.payroll.approve');

    const persisted = await query<{ basic: string; dept: string; ar_proj: string }>(
      `select basic::text, dept, ar_proj from public.staff where code = $1`,
      [row.id]
    );
    assert.equal(persisted.rows[0]?.dept, 'site');
    assert.equal(persisted.rows[0]?.ar_proj, 'مشروع اختبار');
    assert.equal(Number(persisted.rows[0]?.basic), 0);

    await grant(hrUser.rows[0].id, ['hr.payroll.approve']);
    const paid = await fetch(`${base}/api/staff`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${hrToken}` },
      body: JSON.stringify({
        ...payload,
        arName: `راتب ${RUN}`,
        enName: `Pay ${RUN}`,
        basic: '12000.50',
        siteAllow: '500',
      }),
    });
    assert.equal(paid.status, 201);
    const paidBody = await json(paid);
    const paidRow = ((paidBody.staff as Array<{ id: string; arName: string; basic: string | null }>) || []).find(
      (item) => item.arName === `راتب ${RUN}`
    );
    assert.ok(paidRow);
    fixture.staffCodes.push(paidRow.id);
    assert.ok(paidRow.basic != null && String(paidRow.basic).startsWith('12000'));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await cleanup();
    await detachIsolatedTestDatabase();
    await closeDatabase().catch(() => undefined);
  }

  console.log('hr staff create tests passed');
}

main().catch(async (error) => {
  console.error(error);
  await cleanup().catch(() => undefined);
  await detachIsolatedTestDatabase().catch(() => undefined);
  process.exit(1);
});
