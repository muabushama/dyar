/**
 * CRM lead stage and follow-up calendar sync. Isolated unique-run fixtures only.
 * Requires DYAR_ISOLATED_TEST_DATABASE=1. Does not migrate production.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import '../config.js';
import { hashPassword } from '../auth/password.js';
import type { AuthUser } from '../auth/types.js';
import { query } from '../db.js';
import { assertRuntimeReady } from '../readiness.js';
import {
  assertIsolatedLiveIdentity,
  attachIsolatedTestDatabase,
  detachIsolatedTestDatabase,
} from '../sync/isolated-test-database.js';
import { listFollowUps, listLeads, updateLead, updateLeadStage } from './crm-leads.ts';

const RUN = `tls_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;

function actor(id: string): AuthUser {
  const perms = ['leads.read', 'leads.update', 'leads.create', 'leads.follow_up', 'customers.read'];
  return {
    id,
    username: `${RUN}_u`,
    arName: 'م',
    enName: 'T',
    email: null,
    phone: '',
    departmentId: null,
    isActive: true,
    isRoot: false,
    loginEnabled: true,
    mustResetPassword: false,
    lastLoginAt: null,
    roles: [],
    grants: perms,
    denials: [],
    effectivePermissions: perms,
    scopes: [{ id: `${RUN}-scope`, scopeType: 'all_resources', resourceId: null }],
    sessionId: `${RUN}-session`,
  };
}

async function main() {
  process.env.DYAR_ISOLATED_TEST_DATABASE = '1';
  attachIsolatedTestDatabase();
  await assertRuntimeReady();
  const identity = await query<{ db_name: string; db_user: string; server_addr: string | null }>(
    `select current_database() as db_name, current_user as db_user, inet_server_addr()::text as server_addr`
  );
  assertIsolatedLiveIdentity(identity.rows[0] || {});

  const password = hashPassword('Iso@2026Crm');
  const user = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1,$2,'م','T',true,false,true,true) returning id::text`,
    [`${RUN}_u`, password]
  );
  const userId = user.rows[0].id;
  const me = actor(userId);
  const customer = await query<{ id: string }>(
    `insert into public.customers (code, full_name, phone, phone_normalized, status, assigned_user_id)
     values ($1,$2,$3,$3,'potential',$4::uuid) returning id::text`,
    [`CUS-${RUN}`, `Cust ${RUN}`, `010${RUN.replace(/\D/g, '').slice(-8).padEnd(8, '8')}`, userId]
  );
  const lead = await query<{ id: string; code: string }>(
    `insert into public.leads (
       code, ar_name, en_name, phone, phone_normalized, ar_loc, en_loc, area, ar_finish, en_finish,
       ar_emp, en_emp, status, follow_up, customer_id, assigned_user_id
     ) values ($1,'عميل','Lead',$2,$2,'موقع','Site',80,'تشطيب','finishing','موظف','Staff','new','2027-07-01',$3::uuid,$4::uuid)
     returning id::text, code`,
    [`LED-${RUN}`, `010${RUN.replace(/\D/g, '').slice(-8).padEnd(8, '8')}`, customer.rows[0].id, userId]
  );

  try {
    const staged = await updateLeadStage(lead.rows[0].id, { status: 'visit' }, me);
    assert.equal(staged.status, 'visit');
    const listed = await listLeads({ limit: 50, q: lead.rows[0].code }, me);
    const listedLead = listed.items.find((item) => item.id === lead.rows[0].id || item.code === lead.rows[0].code);
    assert.equal(listedLead?.status, 'visit');

    const fromLeadDate = await listFollowUps({ status: 'upcoming', limit: 50 }, me);
    assert.equal(
      fromLeadDate.items.some(
        (item) =>
          String(item.follow_date).slice(0, 10) === '2027-07-01' &&
          (item.lead_code === lead.rows[0].code || String(item.id).includes(lead.rows[0].id))
      ),
      true
    );

    const patched = await updateLead(lead.rows[0].id, { followUp: '2027-08-15' }, me);
    assert.equal(String(patched.follow_up).slice(0, 10), '2027-08-15');
    const upcoming = await listFollowUps({ status: 'upcoming', limit: 50 }, me);
    assert.equal(
      upcoming.items.some(
        (item) => item.lead_code === lead.rows[0].code && String(item.follow_date).slice(0, 10) === '2027-08-15'
      ),
      true
    );
    const stored = await query<{ n: string }>(
      `select count(*)::text as n from public.lead_follow_ups where lead_id = $1::bigint and status = 'scheduled' and follow_date = '2027-08-15'`,
      [lead.rows[0].id]
    );
    assert.equal(stored.rows[0]?.n, '1');
    console.log('crm lead stage and follow-up sync tests passed');
  } finally {
    await query(`delete from public.lead_follow_up_events where lead_id = $1::bigint`, [lead.rows[0].id]);
    await query(`delete from public.lead_follow_ups where lead_id = $1::bigint`, [lead.rows[0].id]);
    await query(`delete from public.lead_status_history where lead_id = $1::bigint`, [lead.rows[0].id]);
    await query(`delete from public.leads where id = $1::bigint`, [lead.rows[0].id]);
    await query(`delete from public.customers where id = $1::uuid`, [customer.rows[0].id]);
    await query(
      `update public.users set is_active = false, login_enabled = false, is_synthetic = true, updated_at = now() where id = $1::uuid`,
      [userId]
    );
    detachIsolatedTestDatabase();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
