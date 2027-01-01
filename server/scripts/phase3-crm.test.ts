/**
 * Phase 3 CRM live tests against jhifebtucmakeugwophu.
 * Isolated p3_ fixtures. Does not run migrations or delete audit rows.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/password.js';
import { closeDatabase, query } from '../src/db.js';
import { normalizePhone } from '../src/phone.js';
import { assertRuntimeReady } from '../src/readiness.js';

const PASSWORD = 'Phase3Crm#2026A';
const RUN = `p3_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;
const results: string[] = [];
const fixture = {
  userIds: [] as string[],
  customerIds: [] as string[],
  leadCodes: [] as string[],
  projectCodes: [] as string[],
  campaignIds: [] as string[],
  unitIds: [] as string[],
  notificationCodes: [] as string[],
};

function record(name: string) {
  results.push(name);
}

async function json(res: Response) {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

async function cleanup() {
  if (fixture.customerIds.length) {
    await query(`update public.customers set first_conversion_lead_id = null where id = any($1::uuid[])`, [
      fixture.customerIds,
    ]);
  }
  if (fixture.leadCodes.length) {
    await query(
      `update public.leads set preliminary_project_id = null, converted_project_id = null, unit_id = null
       where code = any($1::text[])`,
      [fixture.leadCodes]
    );
  }
  if (fixture.projectCodes.length) {
    await query(`delete from public.site_surveys where project_id in (select id from public.projects where code = any($1::text[]))`, [
      fixture.projectCodes,
    ]);
    await query(
      `delete from public.lead_conversion_events where project_id in (select id from public.projects where code = any($1::text[]))`,
      [fixture.projectCodes]
    );
    await query(`update public.projects set lead_id = null, customer_id = null, unit_id = null where code = any($1::text[])`, [
      fixture.projectCodes,
    ]);
  }
  if (fixture.leadCodes.length) {
    await query(
      `delete from public.lead_follow_up_events where lead_id in (select id from public.leads where code = any($1::text[]))`,
      [fixture.leadCodes]
    );
    await query(`delete from public.lead_follow_ups where lead_id in (select id from public.leads where code = any($1::text[]))`, [
      fixture.leadCodes,
    ]);
    await query(`delete from public.lead_status_history where lead_code = any($1::text[])`, [fixture.leadCodes]);
    await query(
      `delete from public.customer_status_history where lead_id in (select id from public.leads where code = any($1::text[]))`,
      [fixture.leadCodes]
    );
    await query(`delete from public.customer_interactions where lead_code = any($1::text[])`, [fixture.leadCodes]);
    await query(`delete from public.leads where code = any($1::text[])`, [fixture.leadCodes]);
  }
  if (fixture.projectCodes.length) {
    await query(`delete from public.notifications where en_text like any($1::text[])`, [
      fixture.projectCodes.map((code) => `%${code}%`),
    ]);
    await query(`delete from public.projects where code = any($1::text[])`, [fixture.projectCodes]);
  }
  if (fixture.unitIds.length) {
    await query(`delete from public.units where id = any($1::uuid[])`, [fixture.unitIds]);
  }
  if (fixture.customerIds.length) {
    await query(`delete from public.customer_phones where customer_id = any($1::uuid[])`, [fixture.customerIds]);
    await query(`delete from public.customer_status_history where customer_id = any($1::uuid[])`, [fixture.customerIds]);
    await query(
      `delete from public.customer_merge_events where winner_customer_id = any($1::uuid[]) or loser_customer_id = any($1::uuid[])`,
      [fixture.customerIds]
    );
    await query(`delete from public.customer_interactions where customer_id = any($1::uuid[])`, [fixture.customerIds]);
    await query(`update public.customers set merged_into_id = null where id = any($1::uuid[])`, [fixture.customerIds]);
    await query(`delete from public.customers where id = any($1::uuid[])`, [fixture.customerIds]);
  }
  if (fixture.campaignIds.length) {
    await query(`delete from public.ad_campaigns where id = any($1::uuid[])`, [fixture.campaignIds]);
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

try {
  await assertRuntimeReady();
  assert.equal(normalizePhone('01012345678'), '201012345678');
  assert.equal(normalizePhone('+20 101 234 5678'), '201012345678');
  record('phone-normalize');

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
     values ($1,$2,'جذر','Root',true,true,true,true) returning id`,
    [`${RUN}_root`, hash]
  );
  fixture.userIds.push(rootUser.rows[0].id);
  await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [rootUser.rows[0].id, rootRole.rows[0].id]);
  await query(`insert into public.user_access_scopes (user_id, scope_type) values ($1,'all_resources')`, [rootUser.rows[0].id]);

  const salesUser = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1,$2,'بيع','Sales',true,false,true,true) returning id`,
    [`${RUN}_sales`, hash]
  );
  fixture.userIds.push(salesUser.rows[0].id);
  await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [salesUser.rows[0].id, salesRole.rows[0].id]);
  await query(`insert into public.user_access_scopes (user_id, scope_type) values ($1,'own_assigned')`, [salesUser.rows[0].id]);
  await query(`insert into public.user_access_scopes (user_id, scope_type) values ($1,'all_resources')`, [salesUser.rows[0].id]);

  const outsider = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1,$2,'خارج','Out',true,false,true,true) returning id`,
    [`${RUN}_out`, hash]
  );
  fixture.userIds.push(outsider.rows[0].id);
  await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [outsider.rows[0].id, salesRole.rows[0].id]);

  const login = async (username: string) => {
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: PASSWORD }),
    });
    assert.equal(res.status, 200);
    const body = await json(res);
    return String(body.token || '');
  };

  const rootToken = await login(`${RUN}_root`);
  const salesToken = await login(`${RUN}_sales`);
  const outToken = await login(`${RUN}_out`);
  const auth = (token: string) => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });

  const phoneA = `010${RUN.replace(/\D/g, '').slice(-8).padEnd(8, '1')}`;
  const createA = await fetch(`${base}/api/crm/customers`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({ fullName: `Cust ${RUN}`, phone: phoneA, source: 'direct' }),
  });
  assert.equal(createA.status, 201);
  const customerA = await json(createA);
  fixture.customerIds.push(String(customerA.id));
  const persistedA = await query<{ phone_normalized: string; status: string }>(
    `select phone_normalized, status from public.customers where id = $1`,
    [customerA.id]
  );
  assert.equal(persistedA.rows[0]?.status, 'potential');
  assert.equal(persistedA.rows[0]?.phone_normalized.startsWith('20'), true);
  record('customer-create');

  const [dup1, dup2] = await Promise.all([
    fetch(`${base}/api/crm/customers`, {
      method: 'POST',
      headers: auth(rootToken),
      body: JSON.stringify({ fullName: `Dup1 ${RUN}`, phone: phoneA }),
    }),
    fetch(`${base}/api/crm/customers`, {
      method: 'POST',
      headers: auth(rootToken),
      body: JSON.stringify({ fullName: `Dup2 ${RUN}`, phone: phoneA }),
    }),
  ]);
  const dupStatuses = [dup1.status, dup2.status].sort();
  assert.equal(dupStatuses.includes(409), true);
  const dupBody = await json(dup1.status === 409 ? dup1 : dup2);
  assert.equal(Array.isArray(dupBody.candidates), true);
  record('concurrent-duplicate-create');

  const extraPhone = `011${RUN.replace(/\D/g, '').slice(-8).padEnd(8, '2')}`;
  const createB = await fetch(`${base}/api/crm/customers`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({
      fullName: `CustB ${RUN}`,
      phone: extraPhone,
      extraPhones: [{ phone: `012${RUN.replace(/\D/g, '').slice(-8).padEnd(8, '3')}`, label: 'home' }],
      acknowledgeDuplicates: false,
    }),
  });
  assert.equal(createB.status, 201);
  const customerB = await json(createB);
  fixture.customerIds.push(String(customerB.id));
  record('customer-extra-phone');

  const unit = await fetch(`${base}/api/crm/units`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({ customerId: customerA.id, address: 'New Cairo', unitType: 'villa', areaM2: '250', finishingStatus: 'core' }),
  });
  assert.equal(unit.status, 201);
  const unitBody = await json(unit);
  fixture.unitIds.push(String(unitBody.id));
  record('unit-create');

  const campaign = await fetch(`${base}/api/crm/campaigns`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({ name: `Camp ${RUN}`, platform: 'meta', budgetAmount: '1000.00', actualSpend: '250.50' }),
  });
  assert.equal(campaign.status, 201);
  const campaignBody = await json(campaign);
  fixture.campaignIds.push(String(campaignBody.id));
  assert.equal(Number(campaignBody.budget_amount), 1000);
  record('campaign-financial-write');

  const salesCamp = await fetch(`${base}/api/crm/campaigns/${campaignBody.id}`, { headers: auth(salesToken) });
  assert.equal(salesCamp.status, 200);
  const salesCampBody = await json(salesCamp);
  assert.equal(salesCampBody.budget_amount, undefined);
  assert.equal(salesCampBody.actual_spend, undefined);
  record('campaign-financial-hidden');

  const lead = await fetch(`${base}/api/crm/leads`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({
      customerId: customerA.id,
      arLoc: 'التجمع',
      enLoc: 'Settlement',
      area: 250,
      arFinish: 'core',
      enFinish: 'core',
      campaignId: campaignBody.id,
      source: 'campaign',
      unitId: unitBody.id,
    }),
  });
  assert.equal(lead.status, 201);
  const leadBody = await json(lead);
  fixture.leadCodes.push(String(leadBody.code));
  record('lead-create');

  const lead2 = await fetch(`${base}/api/crm/leads`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({
      customerId: customerA.id,
      arLoc: 'الشيخ زايد',
      enLoc: 'Sheikh Zayed',
      area: 180,
      arFinish: 'core',
      enFinish: 'core',
      source: 'referral',
    }),
  });
  assert.equal(lead2.status, 201);
  const lead2Body = await json(lead2);
  fixture.leadCodes.push(String(lead2Body.code));
  record('multiple-leads-per-customer');

  const init = await fetch(`${base}/api/crm/leads/${leadBody.code}/initialize-project`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({ managerUserId: rootUser.rows[0].id }),
  });
  assert.equal(init.status, 201);
  const initBody = await json(init);
  const projectCode = String((initBody.project as { code?: string })?.code || '');
  fixture.projectCodes.push(projectCode);
  const afterInit = await query<{ status: string }>(`select status from public.leads where code = $1`, [leadBody.code]);
  assert.equal(afterInit.rows[0]?.status, 'new');
  const customerAfterInit = await query<{ status: string; first_converted_at: string | null }>(
    `select status, first_converted_at::text from public.customers where id = $1`,
    [customerA.id]
  );
  assert.equal(customerAfterInit.rows[0]?.status, 'potential');
  assert.equal(customerAfterInit.rows[0]?.first_converted_at, null);
  const projectRow = await query<{ commercial_status: string; contract: string | null; manager_user_id: string | null }>(
    `select commercial_status, contract::text as contract, manager_user_id::text as manager_user_id from public.projects where code = $1`,
    [projectCode]
  );
  assert.equal(projectRow.rows[0]?.commercial_status, 'preliminary');
  assert.equal(projectRow.rows[0]?.contract, null);
  assert.equal(projectRow.rows[0]?.manager_user_id, rootUser.rows[0].id);
  record('preliminary-project-not-conversion');

  const initAgain = await fetch(`${base}/api/crm/leads/${leadBody.code}/initialize-project`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({ managerUserId: rootUser.rows[0].id }),
  });
  assert.equal(initAgain.status, 201);
  const initAgainBody = await json(initAgain);
  assert.equal(initAgainBody.reused, true);
  record('repeat-initialize-idempotent');

  const confirm = await fetch(`${base}/api/crm/leads/${leadBody.code}/confirm-contract`, {
    method: 'POST',
    headers: auth(rootToken),
  });
  assert.equal(confirm.status, 200);
  const afterConfirm = await query<{ status: string }>(`select status from public.leads where code = $1`, [leadBody.code]);
  assert.equal(afterConfirm.rows[0]?.status, 'contracted');
  const customerAfter = await query<{ status: string; first_converted_at: string | null }>(
    `select status, first_converted_at::text from public.customers where id = $1`,
    [customerA.id]
  );
  assert.equal(customerAfter.rows[0]?.status, 'actual');
  assert.ok(customerAfter.rows[0]?.first_converted_at);
  record('confirm-contract-converts');

  const confirmAgain = await fetch(`${base}/api/crm/leads/${leadBody.code}/confirm-contract`, {
    method: 'POST',
    headers: auth(rootToken),
  });
  assert.equal(confirmAgain.status, 200);
  const events = await query<{ n: string }>(
    `select count(*)::text as n from public.lead_conversion_events e join public.leads l on l.id = e.lead_id where l.code = $1`,
    [leadBody.code]
  );
  assert.equal(events.rows[0]?.n, '1');
  record('duplicate-conversion-prevented');

  const fu = await fetch(`${base}/api/crm/leads/${lead2Body.code}/follow-ups`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({ date: '2020-01-01', note: 'call back' }),
  });
  assert.equal(fu.status, 201);
  const calendar = await fetch(`${base}/api/crm/follow-ups?status=overdue`, { headers: auth(rootToken) });
  assert.equal(calendar.status, 200);
  const calendarBody = await json(calendar);
  assert.equal(Number((calendarBody as { total?: number }).total) >= 1, true);
  record('follow-up-overdue');

  const analytics = await fetch(`${base}/api/crm/analytics`, { headers: auth(rootToken) });
  assert.equal(analytics.status, 200);
  const kpi = await json(analytics);
  assert.equal(typeof kpi.leadConversionRate === 'number' || kpi.leadConversionRate === null, true);
  assert.equal(kpi.funnelDenominator, kpi.totalLeadsInCohort);
  assert.equal((kpi.conversionCumulative as { captured: number } | undefined)?.captured, kpi.totalLeadsInCohort);
  assert.equal(typeof kpi.periodConversions, 'number');
  assert.equal(typeof kpi.repeatInquiries, 'number');
  assert.equal(Number(kpi.customersWithMultipleContractedProjects) >= 0, true);
  record('analytics-formulas-present');

  const scoped = await fetch(`${base}/api/crm/customers/${customerA.id}`, { headers: auth(outToken) });
  assert.equal(scoped.status, 403);
  record('record-level-denied');

  const exportDenied = await fetch(`${base}/api/crm/customers/export`, { headers: auth(outToken) });
  assert.equal(exportDenied.status, 403);
  record('export-denied-without-scope');

  const mergeTarget = await fetch(`${base}/api/crm/customers`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({ fullName: `Merge ${RUN}`, phone: `015${RUN.replace(/\D/g, '').slice(-8).padEnd(8, '4')}` }),
  });
  const mergeBody = await json(mergeTarget);
  fixture.customerIds.push(String(mergeBody.id));
  const [m1, m2] = await Promise.all([
    fetch(`${base}/api/crm/customers/${customerA.id}/merge`, {
      method: 'POST',
      headers: auth(rootToken),
      body: JSON.stringify({ loserId: mergeBody.id }),
    }),
    fetch(`${base}/api/crm/customers/${customerA.id}/merge`, {
      method: 'POST',
      headers: auth(rootToken),
      body: JSON.stringify({ loserId: mergeBody.id }),
    }),
  ]);
  assert.equal([m1.status, m2.status].includes(200), true);
  const loser = await query<{ merged_into_id: string | null; archived_at: string | null }>(
    `select merged_into_id::text, archived_at::text from public.customers where id = $1`,
    [mergeBody.id]
  );
  assert.equal(loser.rows[0]?.merged_into_id, customerA.id);
  assert.ok(loser.rows[0]?.archived_at);
  const leadKept = await query<{ n: string }>(`select count(*)::text as n from public.leads where customer_id = $1`, [customerA.id]);
  assert.equal(Number(leadKept.rows[0]?.n) >= 2, true);
  record('concurrent-merge-and-history-preserved');

  const deniedFinanceUpdate = await fetch(`${base}/api/crm/campaigns/${campaignBody.id}`, {
    method: 'PATCH',
    headers: auth(salesToken),
    body: JSON.stringify({ actualSpend: '1.00' }),
  });
  assert.equal(deniedFinanceUpdate.status, 403);
  record('campaign-financial-update-denied');

  server.close();
  await cleanup();
  await closeDatabase();
  console.log(JSON.stringify({ ok: true, run: RUN, passed: results.length, results }, null, 2));
} catch (error) {
  try {
    await cleanup();
  } catch (cleanupError) {
    console.error(String(cleanupError));
  }
  await closeDatabase().catch(() => undefined);
  console.error(String(error instanceof Error ? error.stack || error.message : error));
  process.exit(1);
}
