/**
 * Eligible vs ineligible own_assigned employees on live SSE.
 * Uses committed assignee context from the persisted customer row.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createApp } from '../app.js';
import { hashPassword } from '../auth/password.js';
import { closeDatabase, query } from '../db.js';
import { assertRuntimeReady } from '../readiness.js';

const PASSWORD = 'AssigneeSync#2026A';
const RUN = `asg_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;
const fixture = { userIds: [] as string[], customerIds: [] as string[] };

async function json(res: Response) {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

async function cleanup() {
  if (fixture.customerIds.length) {
    await query(`delete from public.customer_phones where customer_id = any($1::uuid[])`, [
      fixture.customerIds.filter((id) => id && id !== 'undefined'),
    ]);
    await query(`delete from public.customer_status_history where customer_id = any($1::uuid[])`, [fixture.customerIds]);
    await query(`delete from public.customer_interactions where customer_id = any($1::uuid[])`, [fixture.customerIds]);
    await query(`delete from public.customers where id = any($1::uuid[])`, [fixture.customerIds]);
  }
  if (fixture.userIds.length) {
    await query(`delete from public.user_sessions where user_id = any($1::uuid[])`, [fixture.userIds]);
    await query(`delete from public.user_permissions where user_id = any($1::uuid[])`, [fixture.userIds]);
    await query(`delete from public.user_access_scopes where user_id = any($1::uuid[])`, [fixture.userIds]);
    await query(`delete from public.user_roles where user_id = any($1::uuid[])`, [fixture.userIds]);
    await query(
      `update public.users set is_active = false, login_enabled = false, is_synthetic = true, updated_at = now() where id = any($1::uuid[])`,
      [fixture.userIds]
    );
  }
}

function sessionToken(res: Response, body: Record<string, unknown>): string {
  if (typeof body.token === 'string' && body.token) return body.token;
  const cookie = res.headers.get('set-cookie') || '';
  const match = cookie.match(/dyar_sid=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

function collectSse(url: string, token: string): { events: string[]; stop: () => void; ready: Promise<void> } {
  const events: string[] = [];
  const abort = new AbortController();
  let resolveReady: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve;
  });
  void (async () => {
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'text/event-stream',
        Cookie: `dyar_sid=${token}`,
      },
      signal: abort.signal,
    });
    if (response.status !== 200) {
      throw new Error(`sse ${response.status}`);
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error('missing sse body');
    const decoder = new TextDecoder();
    let buffer = '';
    while (!abort.signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';
      for (const block of parts) {
        events.push(block);
        if (block.includes('event: hello')) resolveReady();
      }
    }
  })().catch((error) => {
    events.push(`error:${error instanceof Error ? error.message : 'sse-failed'}`);
    resolveReady();
  });
  return {
    events,
    ready,
    stop: () => abort.abort(),
  };
}

async function main() {
  const previous = process.env.DYAR_REMOTE_SYNC;
  process.env.DYAR_REMOTE_SYNC = 'sse';
  try {
    await assertRuntimeReady();
    const app = createApp();
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;
    const hash = hashPassword(PASSWORD);
    const rootRole = await query<{ id: string }>(`select id from public.roles where code='system_root'`);
    const salesRole = await query<{ id: string }>(`select id from public.roles where code='sales_mgr'`);

    const rootUser = await query<{ id: string }>(
      `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
       values ($1,$2,'جذر','RootAsg',true,true,true,true) returning id`,
      [`${RUN}_root`, hash]
    );
    fixture.userIds.push(rootUser.rows[0].id);
    await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [rootUser.rows[0].id, rootRole.rows[0].id]);
    await query(`insert into public.user_access_scopes (user_id, scope_type) values ($1,'all_resources')`, [rootUser.rows[0].id]);

    const eligibleUser = await query<{ id: string }>(
      `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
       values ($1,$2,'مؤهل','Eligible',true,false,true,true) returning id`,
      [`${RUN}_el`, hash]
    );
    fixture.userIds.push(eligibleUser.rows[0].id);
    await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [eligibleUser.rows[0].id, salesRole.rows[0].id]);
    await query(`insert into public.user_access_scopes (user_id, scope_type) values ($1,'own_assigned')`, [
      eligibleUser.rows[0].id,
    ]);

    const ineligibleUser = await query<{ id: string }>(
      `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
       values ($1,$2,'غير','Ineligible',true,false,true,true) returning id`,
      [`${RUN}_in`, hash]
    );
    fixture.userIds.push(ineligibleUser.rows[0].id);
    await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [ineligibleUser.rows[0].id, salesRole.rows[0].id]);
    await query(`insert into public.user_access_scopes (user_id, scope_type) values ($1,'own_assigned')`, [
      ineligibleUser.rows[0].id,
    ]);

    const login = async (username: string) => {
      const res = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password: PASSWORD }),
      });
      const body = await json(res);
      assert.equal(res.status, 200, JSON.stringify(body));
      const token = sessionToken(res, body);
      assert.ok(token);
      return token;
    };

    const rootToken = await login(`${RUN}_root`);
    const eligibleToken = await login(`${RUN}_el`);
    const ineligibleToken = await login(`${RUN}_in`);

    const eligibleSse = collectSse(`${base}/api/sync/events`, eligibleToken);
    const ineligibleSse = collectSse(`${base}/api/sync/events`, ineligibleToken);
    await Promise.race([
      Promise.all([eligibleSse.ready, ineligibleSse.ready]),
      new Promise((_, reject) => setTimeout(() => reject(new Error(`sse hello timeout ${eligibleSse.events.join('|')} / ${ineligibleSse.events.join('|')}`)), 8000)),
    ]);
    assert.equal(
      eligibleSse.events.some((item) => item.startsWith('error:')),
      false,
      eligibleSse.events.join('\n')
    );
    assert.equal(
      ineligibleSse.events.some((item) => item.startsWith('error:')),
      false,
      ineligibleSse.events.join('\n')
    );

    const phone = `010${RUN.replace(/\D/g, '').slice(-8).padEnd(8, '6')}`;
    const create = await fetch(`${base}/api/crm/customers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${rootToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: `Asg ${RUN}`,
        phone,
        assignedUserId: eligibleUser.rows[0].id,
      }),
    });
    const customer = await json(create);
    assert.equal(create.status, 201, JSON.stringify(customer));
    if (customer.id) fixture.customerIds.push(String(customer.id));
    assert.equal(customer.assignedUserId, eligibleUser.rows[0].id);

    await new Promise((resolve) => setTimeout(resolve, 800));
    eligibleSse.stop();
    ineligibleSse.stop();

    const eligibleChange = eligibleSse.events.some(
      (block) => block.includes('event: change') && block.includes('/api/crm/customers')
    );
    const ineligibleChange = ineligibleSse.events.some(
      (block) => block.includes('event: change') && block.includes('/api/crm/customers')
    );
    assert.equal(eligibleChange, true, 'eligible restricted employee must receive live CRM change');
    assert.equal(ineligibleChange, false, 'ineligible restricted employee must not receive live CRM change');

    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    console.log('assignee dispatch sse tests passed');
  } finally {
    if (previous === undefined) delete process.env.DYAR_REMOTE_SYNC;
    else process.env.DYAR_REMOTE_SYNC = previous;
    await cleanup();
    await closeDatabase();
  }
}

void main();
