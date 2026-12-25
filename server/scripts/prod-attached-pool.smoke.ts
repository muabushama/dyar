/**
 * Hits a running `next start` process with concurrent JSON + SSE traffic.
 * Uses a synthetic user tagged with this run id and disables only those rows.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../src/auth/password.js';
import { closeDatabase, query } from '../src/db.js';
import { assertRuntimeReady } from '../src/readiness.js';

const BASE = process.env.DYAR_SMOKE_URL || 'http://127.0.0.1:3011';
const PASSWORD = 'PoolSmoke#2026A';
const RUN = `pool_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;
const username = `${RUN}_root`;

async function cleanup(userId: string | null) {
  if (!userId) return;
  await query(`delete from public.user_sessions where user_id = $1`, [userId]);
  await query(`delete from public.user_roles where user_id = $1`, [userId]);
  await query(`delete from public.user_access_scopes where user_id = $1`, [userId]);
  await query(
    `update public.users
     set is_active = false, login_enabled = false, is_synthetic = true, updated_at = now()
     where id = $1`,
    [userId]
  );
}

async function main() {
  const ready = await assertRuntimeReady();
  assert.equal(ready.user.startsWith('dyar_runtime'), true);

  const rootRole = await query<{ id: string }>(`select id from public.roles where code='system_root'`);
  const inserted = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1, $2, 'تجربة', 'Pool smoke', true, true, true, true)
     returning id`,
    [username, hashPassword(PASSWORD)]
  );
  const userId = inserted.rows[0].id;
  try {
    await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [userId, rootRole.rows[0].id]);
    await query(`insert into public.user_access_scopes (user_id, scope_type) values ($1,'all_resources')`, [userId]);

    const publicHits = await Promise.all([
      fetch(`${BASE}/health`),
      fetch(`${BASE}/`),
      fetch(`${BASE}/overview`),
      fetch(`${BASE}/crm/customers`),
      fetch(`${BASE}/api/auth/me`),
      fetch(`${BASE}/api/sync/events`),
    ]);
    const publicStatus = publicHits.map((res) => `${new URL(res.url).pathname}:${res.status}`);
    assert.equal(publicHits[0].status, 200, publicStatus.join(' '));
    const health = (await publicHits[0].json()) as { ok?: boolean };
    assert.equal(health.ok, true);
    assert.equal(publicHits[4].status, 401);
    assert.equal(publicHits[5].status, 401);
    const meUnauth = (await publicHits[4].json()) as { code?: string };
    assert.equal(meUnauth.code, 'UNAUTHORIZED');

    const login = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: process.env.DYAR_SMOKE_ORIGIN || 'http://localhost:3000',
      },
      body: JSON.stringify({ username, password: PASSWORD }),
    });
    assert.equal(login.status, 200, await login.text());
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookie.startsWith('dyar_sid='));

    const authed = await Promise.all(
      Array.from({ length: 6 }, () => fetch(`${BASE}/api/auth/me`, { headers: { cookie } }))
    );
    assert.ok(authed.every((res) => res.status === 200));

    const sse = await fetch(`${BASE}/api/sync/events`, { headers: { cookie, Accept: 'text/event-stream' } });
    assert.equal(sse.status, 200);
    const reader = sse.body?.getReader();
    assert.ok(reader);
    const first = await reader!.read();
    const text = new TextDecoder().decode(first.value || new Uint8Array());
    assert.match(text, /hello|event:/);
    await reader!.cancel();

    const again = await Promise.all([
      fetch(`${BASE}/api/auth/me`, { headers: { cookie } }),
      fetch(`${BASE}/health`),
      fetch(`${BASE}/api/sync/events`, { headers: { cookie, Accept: 'text/event-stream' } }),
    ]);
    assert.equal(again[0].status, 200);
    assert.equal(again[1].status, 200);
    assert.equal(again[2].status, 200);
    await again[2].body?.cancel();

    await query('select 1 as ok');
    console.log(`production attached pool smoke passed (${publicStatus.join(', ')})`);
  } finally {
    await cleanup(userId);
    await closeDatabase();
  }
}

void main();
