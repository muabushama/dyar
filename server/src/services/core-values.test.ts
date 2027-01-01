/**
 * Daily Core Values gate: incomplete ack, completion, refresh bypass,
 * independent users, next-day reset. Isolated loopback only.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import '../config.ts';
import { createApp } from '../app.ts';
import { hashPassword } from '../auth/password.ts';
import { CORE_VALUE_KEYS } from '../core-values.ts';
import { closeDatabase, query } from '../db.ts';
import { assertRuntimeReady } from '../readiness.ts';
import {
  assertIsolatedLiveIdentity,
  attachIsolatedTestDatabase,
  detachIsolatedTestDatabase,
} from '../sync/isolated-test-database.ts';

const RUN = `cvack_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;
const PASSWORD = 'CoreValues#2027A';
const fixture = { userIds: [] as string[] };

async function json(res: Response) {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

async function cleanup() {
  if (!fixture.userIds.length) return;
  await query(`delete from public.core_values_acknowledgements where user_id = any($1::uuid[])`, [fixture.userIds]);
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
  process.env.DYAR_TEST_CORE_VALUES = '1';
  attachIsolatedTestDatabase();
  await assertRuntimeReady();
  const identity = await query<{ db_name: string; db_user: string; server_addr: string | null }>(
    `select current_database() as db_name, current_user as db_user, inet_server_addr()::text as server_addr`
  );
  assertIsolatedLiveIdentity(identity.rows[0] || {});

  const table = await query(`select 1 from information_schema.tables where table_schema = 'public' and table_name = 'core_values_acknowledgements'`);
  assert.ok(table.rowCount, '017_core_values_acknowledgements must be applied on the isolated database');

  const hash = hashPassword(PASSWORD);
  const employee = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1,$2,'موظف','Employee',true,false,true,true) returning id`,
    [`${RUN}_emp`, hash]
  );
  const admin = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1,$2,'مدير','Admin',true,true,true,true) returning id`,
    [`${RUN}_adm`, hash]
  );
  fixture.userIds.push(employee.rows[0].id, admin.rows[0].id);
  await query(`insert into public.user_access_scopes (user_id, scope_type) values ($1,'all_resources'),($2,'all_resources')`, [
    employee.rows[0].id,
    admin.rows[0].id,
  ]);
  await grant(employee.rows[0].id, ['erp.state.read']);
  await grant(admin.rows[0].id, ['erp.state.read']);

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
      return json(res);
    };

    const authHeaders = (token: string) => ({
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    });

    const empLogin = await login(`${RUN}_emp`);
    const empToken = String(empLogin.token || '');
    const empCore = empLogin.coreValues as { required?: boolean; valuesVersion?: string; items?: Array<{ key: string }> };
    assert.equal(empCore.required, true, 'incomplete acknowledgement after login');
    assert.equal(empCore.items?.length, 5);

    const blockedState = await fetch(`${base}/api/state`, { headers: authHeaders(empToken) });
    const blockedBody = await json(blockedState);
    assert.equal(blockedState.status, 403);
    assert.equal(blockedBody.code, 'CORE_VALUES_REQUIRED');

    const refreshMe = await fetch(`${base}/api/auth/me`, { headers: authHeaders(empToken) });
    const refreshBody = await json(refreshMe);
    assert.equal(refreshMe.status, 200, 'refresh /me stays authenticated');
    assert.equal((refreshBody.coreValues as { required?: boolean })?.required, true, 'refresh does not bypass acknowledgement');

    const stillBlocked = await fetch(`${base}/api/state`, { headers: authHeaders(empToken) });
    assert.equal(stillBlocked.status, 403, 'direct protected URL still gated after /me');
    assert.equal((await json(stillBlocked)).code, 'CORE_VALUES_REQUIRED');

    const logoutOk = await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: authHeaders(empToken),
    });
    assert.equal(logoutOk.status, 200, 'logout remains available before acknowledgement');

    const empLoginAgain = await login(`${RUN}_emp`);
    const empToken2 = String(empLoginAgain.token || '');

    const incomplete = await fetch(`${base}/api/auth/core-values/acknowledge`, {
      method: 'POST',
      headers: authHeaders(empToken2),
      body: JSON.stringify({ keys: CORE_VALUE_KEYS.slice(0, 4), valuesVersion: empCore.valuesVersion }),
    });
    assert.equal(incomplete.status, 400);

    const complete = await fetch(`${base}/api/auth/core-values/acknowledge`, {
      method: 'POST',
      headers: authHeaders(empToken2),
      body: JSON.stringify({ keys: [...CORE_VALUE_KEYS], valuesVersion: empCore.valuesVersion }),
    });
    const completeBody = await json(complete);
    assert.equal(complete.status, 200, 'successful completion');
    assert.equal((completeBody.coreValues as { required?: boolean })?.required, false);
    assert.ok((completeBody.coreValues as { acknowledgedAt?: string })?.acknowledgedAt);

    const persisted = await query<{ n: string }>(
      `select count(*)::text as n from public.core_values_acknowledgements where user_id = $1`,
      [employee.rows[0].id]
    );
    assert.equal(persisted.rows[0]?.n, '1');

    const allowedState = await fetch(`${base}/api/state`, { headers: authHeaders(empToken2) });
    assert.equal(allowedState.status, 200, 'business API after acknowledgement');

    const duplicate = await fetch(`${base}/api/auth/core-values/acknowledge`, {
      method: 'POST',
      headers: authHeaders(empToken2),
      body: JSON.stringify({ keys: [...CORE_VALUE_KEYS], valuesVersion: empCore.valuesVersion }),
    });
    assert.equal(duplicate.status, 200, 'unique constraint is idempotent for the same day');
    const afterDup = await query<{ n: string }>(
      `select count(*)::text as n from public.core_values_acknowledgements where user_id = $1`,
      [employee.rows[0].id]
    );
    assert.equal(afterDup.rows[0]?.n, '1');

    const admLogin = await login(`${RUN}_adm`);
    const admToken = String(admLogin.token || '');
    assert.equal((admLogin.coreValues as { required?: boolean })?.required, true, 'independent users: admin still required');
    const adminBlocked = await fetch(`${base}/api/state`, { headers: authHeaders(admToken) });
    assert.equal(adminBlocked.status, 403, 'managers and administrators are not exempt');
    assert.equal((await json(adminBlocked)).code, 'CORE_VALUES_REQUIRED');

    const empStillOk = await fetch(`${base}/api/state`, { headers: authHeaders(empToken2) });
    assert.equal(empStillOk.status, 200, 'employee remains allowed while admin is gated');

    await query(
      `update public.core_values_acknowledgements
       set business_date = (business_date - interval '1 day')::date
       where user_id = $1`,
      [employee.rows[0].id]
    );
    const nextDayMe = await fetch(`${base}/api/auth/me`, { headers: authHeaders(empToken2) });
    const nextDayBody = await json(nextDayMe);
    assert.equal(nextDayMe.status, 200);
    assert.equal((nextDayBody.coreValues as { required?: boolean })?.required, true, 'existing session requires a new day acknowledgement');
    const nextDayState = await fetch(`${base}/api/state`, { headers: authHeaders(empToken2) });
    assert.equal(nextDayState.status, 403, 'next-day reset gates business APIs');
    assert.equal((await json(nextDayState)).code, 'CORE_VALUES_REQUIRED');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await cleanup();
    await detachIsolatedTestDatabase();
    await closeDatabase().catch(() => undefined);
  }

  console.log('core values acknowledgement tests passed');
}

main().catch(async (error) => {
  console.error(error);
  await cleanup().catch(() => undefined);
  await detachIsolatedTestDatabase().catch(() => undefined);
  process.exit(1);
});
