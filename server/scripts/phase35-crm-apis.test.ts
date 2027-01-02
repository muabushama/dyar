/**
 * Phase 3.5 CRM API gaps against jhifebtucmakeugwophu.
 * Isolated p35_ fixtures. Does not run migrations or delete audit rows.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/password.js';
import { closeDatabase, query } from '../src/db.js';
import { assertRuntimeReady } from '../src/readiness.js';

const PASSWORD = 'Phase35Crm#2026A';
const RUN = `p35_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;
const results: string[] = [];
const fixture = {
  userIds: [] as string[],
  customerIds: [] as string[],
  leadCodes: [] as string[],
  projectCodes: [] as string[],
  campaignIds: [] as string[],
  unitIds: [] as string[],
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
    await query(`delete from public.customer_interactions where customer_id = any($1::uuid[])`, [fixture.customerIds]);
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
     values ($1,$2,'جذر٣٥','Root35',true,true,true,true) returning id`,
    [`${RUN}_root`, hash]
  );
  fixture.userIds.push(rootUser.rows[0].id);
  await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [rootUser.rows[0].id, rootRole.rows[0].id]);
  await query(`insert into public.user_access_scopes (user_id, scope_type) values ($1,'all_resources')`, [rootUser.rows[0].id]);

  const outsider = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1,$2,'خارج٣٥','Out35',true,false,true,true) returning id`,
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
  const outToken = await login(`${RUN}_out`);
  const auth = (token: string) => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });

  const phone = `010${RUN.replace(/\D/g, '').slice(-8).padEnd(8, '7')}`;
  const customerRes = await fetch(`${base}/api/crm/customers`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({ fullName: `P35 ${RUN}`, phone }),
  });
  assert.equal(customerRes.status, 201);
  const customer = await json(customerRes);
  fixture.customerIds.push(String(customer.id));

  const unitRes = await fetch(`${base}/api/crm/units`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({ customerId: customer.id, address: 'Maadi', unitType: 'apartment', areaM2: '120' }),
  });
  assert.equal(unitRes.status, 201);
  const unit = await json(unitRes);
  fixture.unitIds.push(String(unit.id));

  const unitPatch = await fetch(`${base}/api/crm/units/${unit.id}`, {
    method: 'PATCH',
    headers: auth(rootToken),
    body: JSON.stringify({ address: 'Maadi Corniche', areaM2: '140' }),
  });
  assert.equal(unitPatch.status, 200);
  const unitRow = await query<{ address: string; area_m2: string }>(
    `select address, area_m2::text as area_m2 from public.units where id = $1`,
    [unit.id]
  );
  assert.equal(unitRow.rows[0]?.address, 'Maadi Corniche');
  assert.equal(Number(unitRow.rows[0]?.area_m2), 140);
  record('unit-update');

  const campaignRes = await fetch(`${base}/api/crm/campaigns`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({ name: `P35 Camp ${RUN}` }),
  });
  assert.equal(campaignRes.status, 201);
  const campaign = await json(campaignRes);
  fixture.campaignIds.push(String(campaign.id));

  const leadRes = await fetch(`${base}/api/crm/leads`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({
      customerId: customer.id,
      arLoc: 'المعادي',
      enLoc: 'Maadi',
      area: 120,
      arFinish: 'core',
      enFinish: 'core',
      unitId: unit.id,
    }),
  });
  assert.equal(leadRes.status, 201);
  const lead = await json(leadRes);
  fixture.leadCodes.push(String(lead.code));

  const deniedPatch = await fetch(`${base}/api/crm/leads/${lead.code}`, {
    method: 'PATCH',
    headers: auth(outToken),
    body: JSON.stringify({ enLoc: 'Stolen' }),
  });
  assert.equal(deniedPatch.status, 403);
  record('lead-patch-scope-denied');

  const leadPatch = await fetch(`${base}/api/crm/leads/${lead.code}`, {
    method: 'PATCH',
    headers: auth(rootToken),
    body: JSON.stringify({ enLoc: 'Maadi West', area: 130, assignedUserId: rootUser.rows[0].id }),
  });
  assert.equal(leadPatch.status, 200);
  const stageAttempt = await fetch(`${base}/api/crm/leads/${lead.code}`, {
    method: 'PATCH',
    headers: auth(rootToken),
    body: JSON.stringify({ status: 'visit' }),
  });
  assert.equal(stageAttempt.status, 400);
  const patched = await query<{ en_loc: string; area: string; assigned_user_id: string }>(
    `select en_loc, area::text as area, assigned_user_id::text as assigned_user_id from public.leads where code = $1`,
    [lead.code]
  );
  assert.equal(patched.rows[0]?.en_loc, 'Maadi West');
  assert.equal(Number(patched.rows[0]?.area), 130);
  assert.equal(patched.rows[0]?.assigned_user_id, rootUser.rows[0].id);
  record('lead-patch');

  const staged = await fetch(`${base}/api/crm/leads/${lead.code}/stage`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({ status: 'visit' }),
  });
  assert.equal(staged.status, 200);
  const stagedBody = await json(staged);
  assert.equal(stagedBody.status, 'visit');
  const listed = await fetch(`${base}/api/crm/leads?limit=100`, { headers: auth(rootToken) });
  assert.equal(listed.status, 200);
  const listedLead = (((await json(listed)).items as Array<{ code: string; status: string }>) || []).find(
    (item) => item.code === lead.code
  );
  assert.equal(listedLead?.status, 'visit');
  record('lead-stage-persists');

  const missingManager = await fetch(`${base}/api/crm/leads/${lead.code}/initialize-project`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({}),
  });
  assert.equal(missingManager.status, 400);

  const init = await fetch(`${base}/api/crm/leads/${lead.code}/initialize-project`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({ managerUserId: rootUser.rows[0].id }),
  });
  assert.equal(init.status, 201);
  const initBody = await json(init);
  const projectCode = String((initBody.project as { code?: string })?.code || '');
  fixture.projectCodes.push(projectCode);
  const managerRow = await query<{ manager_user_id: string; ar_pm: string; commercial_status: string }>(
    `select manager_user_id::text as manager_user_id, ar_pm, commercial_status from public.projects where code = $1`,
    [projectCode]
  );
  assert.equal(managerRow.rows[0]?.manager_user_id, rootUser.rows[0].id);
  assert.equal(managerRow.rows[0]?.ar_pm, 'جذر٣٥');
  assert.equal(managerRow.rows[0]?.commercial_status, 'preliminary');
  record('initialize-project-manager-id');

  const fu = await fetch(`${base}/api/crm/leads/${lead.code}/follow-ups`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({ date: '2026-01-15', note: 'first call' }),
  });
  assert.equal(fu.status, 201);
  const fuBody = await json(fu);
  const followUps = (fuBody.followUps as Array<{ id: string; follow_date: string }>) || [];
  const followUpId = followUps[0]?.id;
  assert.ok(followUpId);

  const reschedule = await fetch(`${base}/api/crm/follow-ups/${followUpId}/reschedule`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({ date: '2026-02-01', note: 'moved' }),
  });
  assert.equal(reschedule.status, 200);
  const fuRow = await query<{ follow_date: string; event_n: string }>(
    `select f.follow_date::text as follow_date,
            (select count(*)::text from public.lead_follow_up_events e where e.follow_up_id = f.id and e.event_type = 'rescheduled') as event_n
     from public.lead_follow_ups f where f.id::text = $1 or f.code = $1`,
    [followUpId]
  );
  assert.equal(fuRow.rows[0]?.follow_date, '2026-02-01');
  assert.equal(fuRow.rows[0]?.event_n, '1');
  record('follow-up-reschedule');

  const followDatePatch = await fetch(`${base}/api/crm/leads/${lead.code}`, {
    method: 'PATCH',
    headers: auth(rootToken),
    body: JSON.stringify({ followUp: '2027-07-01' }),
  });
  assert.equal(followDatePatch.status, 200);
  const upcomingList = await fetch(`${base}/api/crm/follow-ups?status=upcoming`, { headers: auth(rootToken) });
  assert.equal(upcomingList.status, 200);
  const upcomingBody = await json(upcomingList);
  assert.equal(
    ((upcomingBody.items as Array<{ follow_date: string }>) || []).some((item) => String(item.follow_date).slice(0, 10) === '2027-07-01'),
    true
  );
  const allFollow = await fetch(`${base}/api/crm/follow-ups`, { headers: auth(rootToken) });
  assert.equal(allFollow.status, 200);
  assert.equal(Number((await json(allFollow)).total) >= 1, true);
  record('lead-follow-up-date-syncs');

  const assignees = await fetch(`${base}/api/crm/users/assignees`, { headers: auth(rootToken) });
  assert.equal(assignees.status, 200);
  const assigneeBody = await json(assignees);
  const items = (assigneeBody.items as Array<{ id: string; arName?: string; email?: string }>) || [];
  assert.equal(items.some((item) => item.id === rootUser.rows[0].id), true);
  assert.equal(items.every((item) => item.email === undefined), true);
  record('assignee-directory');

  const outAssignees = await fetch(`${base}/api/crm/users/assignees`, { headers: auth(outToken) });
  assert.equal(outAssignees.status, 200);
  const outAssigneeBody = await json(outAssignees);
  assert.equal(((outAssigneeBody.items as unknown[]) || []).length, 0);
  record('assignee-directory-empty-scope');

  const stateOut = await fetch(`${base}/api/state`, { headers: auth(outToken) });
  assert.equal(stateOut.status, 200);
  const stateOutBody = await json(stateOut);
  const outLeads = (stateOutBody.leads as Array<{ id: string }>) || [];
  assert.equal(outLeads.some((item) => item.id === lead.code), false);
  assert.equal(((stateOutBody.drawingRequests as unknown[]) || []).length, 0);
  record('state-leads-unscoped-denied');

  const outProjects = await fetch(`${base}/api/projects`, { headers: auth(outToken) });
  assert.ok(outProjects.status === 200 || outProjects.status === 403);
  if (outProjects.status === 200) {
    const outProjectsBody = await json(outProjects);
    assert.equal(((outProjectsBody.items as unknown[]) || []).length, 0);
  }
  record('projects-empty-scope-denied');

  const stateRoot = await fetch(`${base}/api/state`, { headers: auth(rootToken) });
  assert.equal(stateRoot.status, 200);
  const stateRootBody = await json(stateRoot);
  const rootLeads = (stateRootBody.leads as Array<{ id: string }>) || [];
  assert.equal(rootLeads.some((item) => item.id === lead.code), true);
  record('state-leads-scoped-visible');

  const archiveLead = await fetch(`${base}/api/crm/leads/${lead.code}/archive`, {
    method: 'POST',
    headers: auth(rootToken),
  });
  assert.equal(archiveLead.status, 200);
  const archivedLead = await query<{ archived_at: string | null }>(
    `select archived_at::text from public.leads where code = $1`,
    [lead.code]
  );
  assert.ok(archivedLead.rows[0]?.archived_at);
  const listed = await fetch(`${base}/api/crm/leads?q=${encodeURIComponent(String(lead.code))}`, {
    headers: auth(rootToken),
  });
  const listedBody = await json(listed);
  const listedItems = (listedBody.items as Array<{ code: string }>) || [];
  assert.equal(listedItems.some((item) => item.code === lead.code), false);
  record('lead-archive');

  const archiveCampaign = await fetch(`${base}/api/crm/campaigns/${campaign.id}/archive`, {
    method: 'POST',
    headers: auth(rootToken),
  });
  assert.equal(archiveCampaign.status, 200);
  const archivedCampaign = await query<{ archived_at: string | null }>(
    `select archived_at::text from public.ad_campaigns where id = $1`,
    [campaign.id]
  );
  assert.ok(archivedCampaign.rows[0]?.archived_at);
  record('campaign-archive');

  const archiveUnit = await fetch(`${base}/api/crm/units/${unit.id}/archive`, {
    method: 'POST',
    headers: auth(rootToken),
  });
  assert.equal(archiveUnit.status, 200);
  const archivedUnit = await query<{ archived_at: string | null }>(
    `select archived_at::text from public.units where id = $1`,
    [unit.id]
  );
  assert.ok(archivedUnit.rows[0]?.archived_at);
  record('unit-archive');

  const gonePut = await fetch(`${base}/api/leads/${lead.code}`, {
    method: 'PUT',
    headers: auth(rootToken),
    body: JSON.stringify({ arLoc: 'x' }),
  });
  assert.equal(gonePut.status, 410);
  const goneDelete = await fetch(`${base}/api/leads/${lead.code}`, {
    method: 'DELETE',
    headers: auth(rootToken),
  });
  assert.equal(goneDelete.status, 410);
  record('legacy-leads-gone');

  const convertPmKey = await fetch(`${base}/api/leads/${lead.code}/convert`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({ pmKey: 'ahmed' }),
  });
  assert.equal(convertPmKey.status, 400);
  record('legacy-convert-rejects-pmkey');

  const projectCreate = await fetch(`${base}/api/projects`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({
      arName: `تمهيدي ${RUN}`,
      enName: `Prospect ${RUN}`,
      arClient: 'عميل',
      enClient: 'Client',
      arPm: 'اسم قديم',
      enPm: 'Old Name',
      contract: '5000.00',
      cost: '2000.00',
      profit: '9999.00',
      status: 'onTrack',
      deadline: '2027-06-01',
      managerUserId: rootUser.rows[0].id,
    }),
  });
  assert.equal(projectCreate.status, 201);
  const projectState = (await json(projectCreate)) as { projects: Array<{ id: string; enName: string }> };
  const created = projectState.projects.find((item) => item.enName === `Prospect ${RUN}`);
  assert.ok(created);
  fixture.projectCodes.push(created.id);
  const createdRow = await query<{
    commercial_status: string;
    profit: string | null;
    manager_user_id: string | null;
    ar_pm: string;
  }>(
    `select commercial_status, profit::text as profit, manager_user_id::text as manager_user_id, ar_pm
     from public.projects where code = $1`,
    [created.id]
  );
  assert.equal(createdRow.rows[0]?.commercial_status, 'preliminary');
  assert.equal(createdRow.rows[0]?.profit, null);
  assert.equal(createdRow.rows[0]?.manager_user_id, rootUser.rows[0].id);
  assert.equal(createdRow.rows[0]?.ar_pm, 'جذر٣٥');
  record('project-create-preliminary-no-profit');

  const contractedReject = await fetch(`${base}/api/projects`, {
    method: 'POST',
    headers: auth(rootToken),
    body: JSON.stringify({
      arName: 'x',
      enName: 'x',
      arClient: 'x',
      enClient: 'x',
      arPm: 'x',
      enPm: 'x',
      status: 'onTrack',
      commercialStatus: 'contracted',
    }),
  });
  assert.equal(contractedReject.status, 400);
  record('project-create-rejects-contracted');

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
