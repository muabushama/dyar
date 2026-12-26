/**
 * Targeted regression: quotation mutations must validate status from the locked row.
 * Requires DYAR_ISOLATED_TEST_DATABASE=1.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import '../config.js';
import type { AuthUser } from '../auth/types.js';
import { query, withTransaction } from '../db.js';
import { assertRuntimeReady } from '../readiness.js';
import {
  assertIsolatedLiveIdentity,
  attachIsolatedTestDatabase,
  detachIsolatedTestDatabase,
} from '../sync/isolated-test-database.js';
import { scopedQuotation } from './quotes-scope.ts';

const RUN = `tql_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;

function actor(id: string): AuthUser {
  const perms = ['quotations.read', 'quotations.manage'];
  return {
    id,
    username: `${RUN}_u`,
    arName: 'م',
    enName: 'T',
    email: null,
    phone: '',
    departmentId: null,
    isActive: true,
    isRoot: true,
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

  const user = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1,'x','م','T',true,true,true,true) returning id::text`,
    [`${RUN}_u`]
  );
  const project = await query<{ id: string }>(
    `insert into public.projects (
       code, ar_name, en_name, ar_client, en_client, ar_pm, en_pm,
       contract, cost, profit, completion, status, deadline, commercial_status
     ) values ($1,'م','P','ع','C','م','M',0,0,0,0,'onTrack','2026-12-31','preliminary') returning id::text`,
    [`PRJ-${RUN}`]
  );
  const quote = await query<{ id: string }>(
    `insert into public.customer_quotes (project_id, quote_code, revision_no, currency, status, selling_total)
     values ($1::bigint,$2,1,'EGP','draft','100') returning id::text`,
    [project.rows[0].id, `QT-${RUN}`]
  );
  const me = actor(user.rows[0].id);

  const stale = await scopedQuotation(me, quote.rows[0].id);
  assert.equal(stale.status, 'draft');
  await query(`update public.customer_quotes set status = 'accepted' where id = $1::uuid`, [quote.rows[0].id]);

  await withTransaction(async (client) => {
    const locked = await scopedQuotation(me, quote.rows[0].id, client, true);
    assert.equal(locked.status, 'accepted', 'must read status under FOR UPDATE, not a prior snapshot');
  });

  await query(`delete from public.customer_quotes where id = $1::uuid`, [quote.rows[0].id]);
  await query(`delete from public.projects where id = $1::bigint`, [project.rows[0].id]);
  await query(`delete from public.users where id = $1::uuid`, [user.rows[0].id]);
  await detachIsolatedTestDatabase();
  console.log('quotes-scope lock regression passed');
}

main().catch(async (error) => {
  console.error(error);
  await detachIsolatedTestDatabase().catch(() => undefined);
  process.exit(1);
});
