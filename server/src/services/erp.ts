import type { PoolClient } from 'pg';
import {
  assertPermission,
  assertResourceAccess,
  hasPermission,
  resolveProjectAccess,
  resolveWarehouseAccess,
  type ProjectAccess,
} from '../auth/authorize.js';
import { crmAccessSql, resolveCrmAccess } from '../auth/crm-access.js';
import { requireUnrestrictedResources } from '../auth/delegation.js';
import { auditUuid, writeAudit } from '../auth/audit.js';
import { currentUser } from '../auth/context.js';
import type { AuthUser } from '../auth/types.js';
import { query, withTransaction } from '../db.js';
import { badRequest, forbidden, notFound } from '../errors.js';
import { pageResult, parsePage, type PageResult } from '../paging.js';
import { moneyFromInput } from '../money.js';
import { isQuotesSchemaReady } from './quotes-schema.js';
import {
  assembleState,
  type ApprovalRow,
  type DailyRow,
  type DrawingRow,
  type FollowUpRow,
  type IrRow,
  type LeadRow,
  type MaterialRow,
  type NotificationRow,
  type ProjectRow,
  type SnagRow,
  type StaffRow,
  type TaskRow,
} from '../mappers.js';
import type { CheckVal, DyarErpState, IRStatus, Lead, NewProjectInput } from '../types.js';

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

async function nextCode(client: PoolClient, entity: string): Promise<string> {
  if (entity === 'notifications') {
    return `N-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
  }
  const result = await client.query<{ next_display_code: string }>(
    'select public.next_display_code($1) as next_display_code',
    [entity]
  );
  const code = result.rows[0]?.next_display_code;
  if (!code) {
    throw badRequest(`Failed to generate code for ${entity}`);
  }
  return code;
}

const LIST_LIMIT = 100;

function projectFilterSql(access: ProjectAccess, alias = 'p', start = 1): { sql: string; params: unknown[]; next: number } {
  if (access.kind === 'all') return { sql: 'true', params: [], next: start };
  if (access.kind === 'none') return { sql: 'false', params: [], next: start };
  return {
    sql: `(${alias}.uid::text = any($${start}) or ${alias}.id::text = any($${start}) or ${alias}.code = any($${start}))`,
    params: [access.ids],
    next: start + 1,
  };
}

export async function getState(user: AuthUser = currentUser()): Promise<DyarErpState> {
  assertPermission(user, 'erp.state.read');
  const limit = LIST_LIMIT;
  const access = await resolveProjectAccess(user);
  const pf = projectFilterSql(access, 'p', 1);
  const projects = await query<ProjectRow>(
    `select * from public.projects p where ${pf.sql} order by p.id desc limit $${pf.next}`,
    [...pf.params, limit]
  );
  const allowedNames = [...new Set(projects.rows.flatMap((row) => [row.ar_name, row.en_name, row.code]))];
  const relatedWhere = access.kind === 'all' ? 'true' : access.kind === 'none' ? 'false' : '(ar_proj = any($1) or en_proj = any($1))';
  const relatedParams = access.kind === 'ids' ? [allowedNames, limit] : [limit];
  const relatedLimit = access.kind === 'ids' ? '$2' : '$1';

  const canReadLeads = hasPermission(user, 'leads.read');
  const crmAccess = resolveCrmAccess(user);
  const leadAf = crmAccessSql(crmAccess, 'l.assigned_user_id', 1);
  const leadWhere = canReadLeads ? `${leadAf.sql} and l.archived_at is null` : 'false';
  const leadParams = canReadLeads ? leadAf.params : [];
  const leadLimitIdx = canReadLeads ? leadAf.next : 1;

  const [
    leads,
    followUps,
    drawings,
    approvals,
    irs,
    staff,
    tasks,
    snags,
    dailyReports,
    materialRequests,
    notifications,
  ] = await Promise.all([
    query<LeadRow>(
      `select l.* from public.leads l where ${leadWhere} order by l.id desc limit $${leadLimitIdx}`,
      [...leadParams, limit]
    ),
    query<FollowUpRow>(
      `select f.* from public.lead_follow_ups f
       join public.leads l on l.id = f.lead_id
       where ${leadWhere}
       order by f.id desc limit $${leadLimitIdx}`,
      [...leadParams, limit]
    ),
    query<DrawingRow>(
      `select d.*, l.code as lead_code
       from public.drawing_requests d
       join public.leads l on l.id = d.lead_id
       where ${leadWhere}
       order by d.id desc limit $${leadLimitIdx}`,
      [...leadParams, limit]
    ),
    query<ApprovalRow>('select * from public.approvals order by id desc limit $1', [limit]),
    query<IrRow>(`select * from public.inspection_requests where ${relatedWhere} order by id desc limit ${relatedLimit}`, relatedParams),
    query<StaffRow>(
      hasPermission(user, 'hr.read')
        ? `select * from public.staff where ${relatedWhere} order by id asc limit ${relatedLimit}`
        : 'select * from public.staff where false',
      hasPermission(user, 'hr.read') ? relatedParams : []
    ),
    query<TaskRow>(`select * from public.tasks where ${relatedWhere} order by id desc limit ${relatedLimit}`, relatedParams),
    query<SnagRow>(`select * from public.snags where ${relatedWhere} order by id desc limit ${relatedLimit}`, relatedParams),
    query<DailyRow>(`select * from public.daily_site_reports where ${relatedWhere} order by id desc limit ${relatedLimit}`, relatedParams),
    query<MaterialRow>(`select * from public.material_requests where ${relatedWhere} order by id desc limit ${relatedLimit}`, relatedParams),
    query<NotificationRow>(
      access.kind === 'all'
        ? 'select * from public.notifications order by id desc limit $1'
        : access.kind === 'none'
          ? 'select * from public.notifications where false'
          : `select * from public.notifications
             where ar_text like any($1) or en_text like any($1)
             order by id desc limit $2`,
      access.kind === 'all' ? [limit] : access.kind === 'none' ? [] : [allowedNames.map((name) => `%${name}%`), limit]
    ),
  ]);

  if (await isQuotesSchemaReady()) {
    const ids = projects.rows.map((row) => String(row.id));
    if (ids.length) {
      const amounts = await query<{ project_id: string; original: string; revised: string }>(
        `select distinct on (c.project_id)
                c.project_id::text as project_id,
                c.contractual_amount::text as original,
                (c.contractual_amount + coalesce((
                  select sum(a.selling_amount) from public.contract_addenda a
                   where a.contract_id = c.id and a.status in ('accepted', 'signed')
                ), 0))::text as revised
           from public.contracts c
          where c.project_id = any($1::bigint[])
            and c.status = 'confirmed'
          order by c.project_id, c.confirmed_at desc nulls last, c.updated_at desc`,
        [ids]
      );
      const byProject = new Map(amounts.rows.map((row) => [row.project_id, row]));
      for (const row of projects.rows) {
        const hit = byProject.get(String(row.id));
        row.contract = hit ? hit.original : null;
        row.revised_contract = hit ? hit.revised : null;
      }
    }
  }

  const state = assembleState({
    projects: projects.rows,
    leads: leads.rows,
    followUps: followUps.rows,
    drawings: drawings.rows,
    approvals:
      access.kind === 'all' && (hasPermission(user, 'approvals.decide') || hasPermission(user, 'overview.read'))
        ? approvals.rows
        : [],
    irs: irs.rows,
    staff: staff.rows,
    tasks: tasks.rows,
    snags: snags.rows,
    dailyReports: dailyReports.rows,
    materialRequests: materialRequests.rows,
    notifications: notifications.rows,
  });
  return redactFinancials(state, user);
}

export async function listProjectsPage(
  raw: Record<string, unknown> = {},
  user: AuthUser = currentUser()
): Promise<PageResult<ProjectRow>> {
  assertPermission(user, 'projects.read');
  const page = parsePage(raw, ['id', 'code', 'deadline', 'status'], 'id');
  const access = await resolveProjectAccess(user);
  const pf = projectFilterSql(access, 'p', 1);
  const searchSql = page.q ? ` and (p.code ilike $${pf.next} or p.ar_name ilike $${pf.next} or p.en_name ilike $${pf.next})` : '';
  const params = [...pf.params, ...(page.q ? [`%${page.q}%`] : [])];
  const sort = ['id', 'code', 'deadline', 'status'].includes(page.sort) ? page.sort : 'id';
  const total = await query<{ n: string }>(
    `select count(*)::text as n from public.projects p where ${pf.sql}${searchSql}`,
    params
  );
  const limitIdx = params.length + 1;
  const offsetIdx = params.length + 2;
  const rows = await query<ProjectRow>(
    `select * from public.projects p where ${pf.sql}${searchSql} order by p.${sort} ${page.dir} limit $${limitIdx} offset $${offsetIdx}`,
    [...params, page.limit, page.offset]
  );
  return pageResult(
    rows.rows.map((row) => redactProjectFinancials(row, user)),
    Number(total.rows[0]?.n || 0),
    page
  );
}

export async function getProjectByCode(code: string, user: AuthUser = currentUser()): Promise<ProjectRow> {
  assertPermission(user, 'projects.read');
  const row = await query<ProjectRow>(
    `select * from public.projects where uid::text = $1 or code = $1 or id::text = $1 limit 1`,
    [code]
  );
  const project = row.rows[0];
  if (!project) throw notFound('Project', code);
  const access = await resolveProjectAccess(user);
  const keys = [String(project.uid || project.id), String(project.id), project.code];
  const matched = keys.find((key) => access.kind === 'ids' && access.ids.includes(key));
  assertResourceAccess(user, {
    projectId: matched || String(project.uid || project.id),
    assignedProjectIds: access.kind === 'ids' ? access.ids : [],
  });
  return redactProjectFinancials(project, user);
}

export async function getWarehouseById(id: string, user: AuthUser = currentUser()) {
  assertPermission(user, 'inventory.read');
  const row = await query<{ id: string; code: string; name: string; location_type: string }>(
    `select id::text as id, code, name, location_type from public.stock_locations where id::text = $1 or code = $1`,
    [id]
  );
  const warehouse = row.rows[0];
  if (!warehouse) throw notFound('Warehouse', id);
  const access = await resolveWarehouseAccess(user);
  if (access.kind === 'none') throw forbidden('Forbidden');
  if (access.kind === 'ids' && !access.ids.includes(warehouse.id) && !access.ids.includes(warehouse.code)) {
    throw forbidden('Forbidden');
  }
  return warehouse;
}

async function assertNamedProjectAccess(user: AuthUser, arProj?: string, enProj?: string, code?: string): Promise<void> {
  const access = await resolveProjectAccess(user);
  if (access.kind === 'all') return;
  if (access.kind === 'none') throw forbidden('Forbidden');
  const row = await query<ProjectRow>(
    `select * from public.projects
     where ($1 <> '' and code = $1)
        or ($2 <> '' and ar_name = $2)
        or ($3 <> '' and en_name = $3)
     limit 1`,
    [code || '', arProj || '', enProj || '']
  );
  const project = row.rows[0];
  if (!project) throw forbidden('Forbidden');
  assertResourceAccess(user, { projectId: String(project.uid || project.id), assignedProjectIds: access.ids });
}

async function assertRowProjectAccess(table: string, code: string, label: string): Promise<void> {
  const user = currentUser();
  const row = await query<{ ar_proj: string; en_proj: string }>(
    `select ar_proj, en_proj from public.${table} where code = $1`,
    [code]
  );
  if (!row.rows[0]) throw notFound(label, code);
  await assertNamedProjectAccess(user, row.rows[0].ar_proj, row.rows[0].en_proj);
}

export async function getReportSummary(user: AuthUser = currentUser()) {
  assertPermission(user, 'reports.read');
  const canCosts = hasPermission(user, 'finance.costs.read');
  const canSelling = hasPermission(user, 'finance.selling.read');
  const canProfits = hasPermission(user, 'finance.profits.read');
  const access = await resolveProjectAccess(user);
  const pf = projectFilterSql(access, 'p', 1);
  const projects = await query<{ n: string; contract: string; cost: string; profit: string }>(
    `select count(*)::text as n,
            coalesce(sum(contract),0)::text as contract,
            coalesce(sum(cost),0)::text as cost,
            coalesce(sum(profit),0)::text as profit
     from public.projects p
     where ${pf.sql}`,
    pf.params
  );
  let confirmedContractTotal = projects.rows[0]?.contract || '0';
  if (canSelling && (await isQuotesSchemaReady())) {
    const confirmed = await query<{ contract: string }>(
      `select coalesce(sum(x.original), 0)::text as contract
         from (
           select distinct on (c.project_id) c.contractual_amount as original
             from public.contracts c
             join public.projects p on p.id = c.project_id
            where ${pf.sql}
              and c.status = 'confirmed'
            order by c.project_id, c.confirmed_at desc nulls last, c.updated_at desc
         ) x`,
      pf.params
    );
    confirmedContractTotal = confirmed.rows[0]?.contract || '0';
  }
  const canReadLeads = hasPermission(user, 'leads.read');
  const crmAccess = resolveCrmAccess(user);
  const leadAf = crmAccessSql(crmAccess, 'l.assigned_user_id', 1);
  const leads = await query<{ n: string }>(
    `select count(*)::text as n from public.leads l where ${canReadLeads ? `${leadAf.sql} and l.archived_at is null` : 'false'}`,
    canReadLeads ? leadAf.params : []
  );
  return {
    projectCount: Number(projects.rows[0]?.n || 0),
    leadCount: Number(leads.rows[0]?.n || 0),
    contractTotal: canSelling ? confirmedContractTotal : null,
    costTotal: canCosts ? projects.rows[0]?.cost || '0' : null,
    profitTotal: canProfits ? projects.rows[0]?.profit || '0' : null,
  };
}

export function redactProjectFinancials<T extends { contract?: unknown; revised_contract?: unknown; revisedContract?: unknown; cost?: unknown; profit?: unknown }>(
  row: T,
  user: AuthUser
): T {
  const costs = hasPermission(user, 'finance.costs.read');
  const selling = hasPermission(user, 'finance.selling.read');
  const profits = hasPermission(user, 'finance.profits.read');
  return {
    ...row,
    contract: selling ? row.contract ?? null : null,
    revised_contract: selling ? row.revised_contract ?? null : null,
    revisedContract: selling ? row.revisedContract ?? null : null,
    cost: costs ? row.cost ?? null : null,
    profit: profits ? row.profit ?? null : null,
  };
}

function redactFinancials(state: DyarErpState, user: AuthUser): DyarErpState {
  const costs = hasPermission(user, 'finance.costs.read');
  const payroll = hasPermission(user, 'hr.payroll.approve');
  return {
    ...state,
    projects: state.projects.map((project) => redactProjectFinancials(project, user)),
    approvals: state.approvals.map((item) => ({
      ...item,
      amount: costs ? item.amount : null,
    })),
    staff: state.staff.map((member) => ({
      ...member,
      basic: payroll ? member.basic : null,
      siteAllow: payroll ? member.siteAllow : null,
      incentive: payroll ? member.incentive : null,
      bonus: payroll ? member.bonus : null,
      deduct: payroll ? member.deduct : null,
    })),
  };
}

export type ApprovalAction = 'approve' | 'modify' | 'reject' | 'info';

export interface ProjectRefInput {
  projectId?: string;
  arProj?: string;
  enProj?: string;
}

async function resolveScopedProject(user: AuthUser, input: ProjectRefInput): Promise<ProjectRow> {
  const access = await resolveProjectAccess(user);
  if (access.kind === 'none') throw forbidden('Forbidden');
  const projectId = input.projectId?.trim() || '';
  const arProj = input.arProj?.trim() || '';
  const enProj = input.enProj?.trim() || '';
  if (!projectId && !arProj && !enProj) {
    throw badRequest('projectId is required');
  }
  const row = await query<ProjectRow>(
    `select * from public.projects
     where ($1 <> '' and (code = $1 or uid::text = $1 or id::text = $1))
        or ($2 <> '' and ar_name = $2)
        or ($3 <> '' and en_name = $3)
     limit 1`,
    [projectId, arProj, enProj]
  );
  const project = row.rows[0];
  if (!project) {
    if (projectId) throw notFound('Project', projectId);
    throw forbidden('Forbidden');
  }
  if (access.kind === 'ids') {
    assertResourceAccess(user, {
      projectId: String(project.uid || project.id),
      assignedProjectIds: access.ids,
    });
  }
  return project;
}

export async function decideApproval(code: string, action: ApprovalAction): Promise<DyarErpState> {
  const user = currentUser();
  const existing = await query<{ code: string }>('select code from public.approvals where code = $1', [code]);
  if (!existing.rowCount) {
    throw notFound('Approval', code);
  }
  await writeAudit({
    actorUserId: user.id,
    action: `approvals.${action}`,
    module: 'approvals',
    entityType: 'approval',
    entityId: code,
    redactedChanges: { action },
  });
  if (action !== 'info') {
    await query('delete from public.approvals where code = $1', [code]);
  }
  return getState();
}

export async function addLead(lead: Omit<Lead, 'id' | 'followUps'>): Promise<DyarErpState> {
  const { createLead } = await import('./crm-leads.js');
  await createLead({
    fullName: lead.arName || lead.enName,
    phone: lead.phone,
    arLoc: lead.arLoc,
    enLoc: lead.enLoc,
    area: lead.area,
    arFinish: lead.arFinish,
    enFinish: lead.enFinish,
    followUp: lead.followUp,
  });
  return getState();
}

export async function sendDrawingRequest(leadCode: string, types: string[]): Promise<DyarErpState> {
  await withTransaction(async (client) => {
    const lead = await client.query<
      LeadRow & { preliminary_project_id: string | null; converted_project_id: string | null }
    >(
      `select *, preliminary_project_id::text as preliminary_project_id, converted_project_id::text as converted_project_id
       from public.leads where code = $1 or id::text = $1`,
      [leadCode]
    );
    const row = lead.rows[0];
    if (!row) {
      throw notFound('Lead', leadCode);
    }
    const code = await nextCode(client, 'drawing_requests');
    const title = (types || []).filter(Boolean).join(', ') || 'Drawing request';
    await client.query(
      `insert into public.drawing_requests (
        code, lead_id, project_id, title, drawing_kind, ar_client, en_client, ar_loc, en_loc, types, requested_at, status
      ) values ($1,$2,$3::bigint,$4,'2d',$5,$6,$7,$8,$9,$10,'pending')`,
      [
        code,
        row.id,
        row.preliminary_project_id || row.converted_project_id || null,
        title,
        row.ar_name,
        row.en_name,
        row.ar_loc,
        row.en_loc,
        types,
        todayISO(),
      ]
    );
    if (row.status === 'visit') {
      await client.query(`update public.leads set status = 'drawings' where id = $1`, [row.id]);
    }
  });
  return getState();
}

export async function addLeadFollowUp(leadCode: string, note: string): Promise<DyarErpState> {
  const trimmed = note.trim();
  if (!trimmed) {
    throw badRequest('Follow-up note is required');
  }
  const { scheduleFollowUp } = await import('./crm-leads.js');
  await scheduleFollowUp(leadCode, { date: todayISO(), note: trimmed });
  return getState();
}

function optionalMoney(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  return moneyFromInput(value);
}

export async function createProject(input: NewProjectInput): Promise<DyarErpState> {
  const user = currentUser();
  if (input.leadId) {
    const { initializeProject } = await import('./crm-leads.js');
    if (!input.managerUserId) throw badRequest('managerUserId is required');
    await initializeProject(String(input.leadId), { managerUserId: input.managerUserId }, user);
    return getState();
  }
  if (!input.customerId) throw badRequest('customerId is required');
  if (!input.managerUserId) throw badRequest('managerUserId is required');
  await withTransaction(async (client) => {
    const customer = await client.query<{ id: string; full_name: string; assigned_user_id: string | null }>(
      `select id::text, full_name, assigned_user_id::text from public.customers where id = $1::uuid and archived_at is null`,
      [input.customerId]
    );
    if (!customer.rows[0]) throw badRequest('customerId must be an existing customer');
    const { assertAssignedVisible } = await import('../auth/crm-access.js');
    await assertAssignedVisible(client, user, customer.rows[0].assigned_user_id);
    let unitId: string | null = input.unitId || null;
    let unitLabel = '';
    if (unitId) {
      const unit = await client.query<{ id: string; address: string; unit_type: string; customer_id: string }>(
        `select id::text, address, unit_type, customer_id::text from public.units where id = $1::uuid and archived_at is null`,
        [unitId]
      );
      if (!unit.rows[0] || unit.rows[0].customer_id !== customer.rows[0].id) {
        throw badRequest('unitId must belong to the selected customer');
      }
      unitLabel = `${unit.rows[0].unit_type} — ${unit.rows[0].address}`;
    }
    const manager = await client.query<{ id: string; ar_name: string; en_name: string; is_active: boolean; is_root: boolean; is_synthetic: boolean }>(
      `select id::text, ar_name, en_name, is_active, is_root, is_synthetic from public.users where id = $1::uuid`,
      [input.managerUserId]
    );
    const row = manager.rows[0];
    if (!row || !row.is_active || row.is_root || row.is_synthetic) throw badRequest('managerUserId must be an eligible active employee');
    const name = (input.name || input.arName || input.enName || unitLabel || customer.rows[0].full_name).trim();
    const code = await nextCode(client, 'projects');
    const created = await client.query<{ id: string }>(
      `insert into public.projects (
        code, ar_name, en_name, ar_client, en_client, ar_pm, en_pm,
        contract, cost, profit, completion, status, deadline, commercial_status, manager_user_id,
        customer_id, unit_id, lead_id
      ) values ($1,$2,$2,$3,$3,$4,$5,null,null,null,0,'onTrack',null,'preliminary',$6::uuid,$7::uuid,$8::uuid,null)
      returning id::text`,
      [code, name, customer.rows[0].full_name, row.ar_name, row.en_name, row.id, customer.rows[0].id, unitId]
    );
    const role = await client.query<{ id: string }>(`select id from public.roles where code = 'pm'`);
    if (!role.rowCount) throw badRequest('Unknown role');
    await client.query(
      `insert into public.project_members (project_id, user_id, role_id)
       values ($1::bigint, $2::uuid, $3::uuid)
       on conflict (project_id, user_id, role_id) do nothing`,
      [created.rows[0].id, row.id, role.rows[0].id]
    );
    const notif = await nextCode(client, 'notifications');
    await client.query(
      `insert into public.notifications (code, ar_text, en_text, time_ar, time_en, module, is_read)
       values ($1,$2,$3,'الآن','just now','projects', false)`,
      [
        notif,
        `تم إنشاء مشروع تمهيدي ${code} — ${name}`,
        `Preliminary project created ${code} — ${name}`,
      ]
    );
  });
  return getState();
}

export async function convertLeadToProject(leadCode: string, managerUserId: string): Promise<DyarErpState> {
  const { initializeProject } = await import('./crm-leads.js');
  await initializeProject(leadCode, { managerUserId });
  return getState();
}

export async function updateIRChecklist(
  irCode: string,
  index: number,
  val: CheckVal
): Promise<DyarErpState> {
  await assertRowProjectAccess('inspection_requests', irCode, 'Inspection request');
  const current = await query<IrRow>(
    'select * from public.inspection_requests where code = $1',
    [irCode]
  );
  const row = current.rows[0];
  if (!row) {
    throw notFound('Inspection request', irCode);
  }
  const checklist = Array.isArray(row.checklist) ? [...row.checklist] : [];
  if (index < 0 || index >= checklist.length) {
    throw badRequest('Checklist index is out of range');
  }
  checklist[index] = val;
  await query('update public.inspection_requests set checklist = $2::jsonb where code = $1', [
    irCode,
    JSON.stringify(checklist),
  ]);
  return getState();
}

export async function decideIR(
  irCode: string,
  decision: IRStatus,
  snagReason?: string,
  reinspectionDate?: string
): Promise<DyarErpState> {
  await assertRowProjectAccess('inspection_requests', irCode, 'Inspection request');
  const signed = decision === 'approved' || decision === 'comments';
  const result = await query(
    `update public.inspection_requests
     set status = $2,
         signed_scan = $3,
         snag_reason = case when $2 = 'rejected' then $4 else snag_reason end,
         reinspection_date = case when $2 = 'rejected' then $5::date else reinspection_date end
     where code = $1`,
    [irCode, decision, signed, snagReason ?? null, reinspectionDate ?? null]
  );
  if (!result.rowCount) {
    throw notFound('Inspection request', irCode);
  }
  return getState();
}

export async function toggleIRSignedScan(irCode: string): Promise<DyarErpState> {
  await assertRowProjectAccess('inspection_requests', irCode, 'Inspection request');
  const result = await query(
    'update public.inspection_requests set signed_scan = not signed_scan where code = $1',
    [irCode]
  );
  if (!result.rowCount) {
    throw notFound('Inspection request', irCode);
  }
  return getState();
}

export async function toggleAttendance(staffCode: string): Promise<DyarErpState> {
  await assertRowProjectAccess('staff', staffCode, 'Staff');
  const result = await query(
    `update public.staff set att_status = 'present', check_in = '08:00' where code = $1`,
    [staffCode]
  );
  if (!result.rowCount) {
    throw notFound('Staff', staffCode);
  }
  return getState();
}

export async function approvePayroll(staffCode: string): Promise<DyarErpState> {
  await assertRowProjectAccess('staff', staffCode, 'Staff');
  const result = await query(`update public.staff set pay_status = 'paid' where code = $1`, [
    staffCode,
  ]);
  if (!result.rowCount) {
    throw notFound('Staff', staffCode);
  }
  return getState();
}

export interface NewStaffInput extends ProjectRefInput {
  arName: string;
  enName: string;
  arTitle: string;
  enTitle: string;
  dept: 'site' | 'tech' | 'qc' | 'sales';
  status?: 'active' | 'onLeave';
  basic?: string | number;
  siteAllow?: string | number;
  incentive?: string | number;
  bonus?: string | number;
  deduct?: string | number;
}

export async function createStaff(input: NewStaffInput): Promise<DyarErpState> {
  const user = currentUser();
  assertPermission(user, 'hr.create');
  const scoped = await resolveScopedProject(user, input);
  const payrollAllowed = hasPermission(user, 'hr.payroll.approve');
  const payroll = {
    basic: optionalMoney(input.basic),
    siteAllow: optionalMoney(input.siteAllow),
    incentive: optionalMoney(input.incentive),
    bonus: optionalMoney(input.bonus),
    deduct: optionalMoney(input.deduct),
  };
  if (!payrollAllowed && Object.values(payroll).some((value) => value !== null)) {
    throw forbidden('Forbidden');
  }

  const arName = input.arName.trim();
  const enName = input.enName.trim();
  const arTitle = input.arTitle.trim();
  const enTitle = input.enTitle.trim();
  if (!arName || !enName || !arTitle || !enTitle) {
    throw badRequest('Staff name and title are required');
  }
  const status = input.status === 'onLeave' ? 'onLeave' : 'active';

  const inserted = await withTransaction(async (client) => {
    const code = await nextCode(client, 'staff');
    await client.query(
      `insert into public.staff (
         code, ar_name, en_name, ar_title, en_title, dept, ar_proj, en_proj, status,
         check_in, check_out, hours, att_status, basic, site_allow, incentive, bonus, deduct,
         pay_status, kpi_att, kpi_qc, kpi_task
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'','',0,'late',$10,$11,$12,$13,$14,'pending',0,0,0)`,
      [
        code,
        arName,
        enName,
        arTitle,
        enTitle,
        input.dept,
        scoped.ar_name,
        scoped.en_name,
        status,
        payroll.basic ?? '0',
        payroll.siteAllow ?? '0',
        payroll.incentive ?? '0',
        payroll.bonus ?? '0',
        payroll.deduct ?? '0',
      ]
    );
    return code;
  });

  await writeAudit({
    actorUserId: user.id,
    action: 'hr.create',
    module: 'hr',
    entityType: 'staff',
    entityId: inserted,
    projectId: auditUuid(String(scoped.uid || '')),
    redactedChanges: { code: inserted, dept: input.dept, status },
  });
  return getState();
}

export async function assignTask(
  empCode: string,
  title: string,
  project: ProjectRefInput
): Promise<DyarErpState> {
  const user = currentUser();
  const scoped = await resolveScopedProject(user, project);
  await withTransaction(async (client) => {
    const staff = await client.query<{ id: string }>(
      'select id from public.staff where code = $1',
      [empCode]
    );
    const staffRow = staff.rows[0];
    if (!staffRow) {
      throw notFound('Staff', empCode);
    }
    const code = await nextCode(client, 'tasks');
    await client.query(
      `insert into public.tasks (
        code, ar_title, en_title, emp_code, staff_id, ar_proj, en_proj, deadline, status
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,'inProgress')`,
      [code, title, title, empCode, staffRow.id, scoped.ar_name, scoped.en_name, todayISO()]
    );
  });
  return getState();
}

export async function completeTask(taskCode: string): Promise<DyarErpState> {
  await assertRowProjectAccess('tasks', taskCode, 'Task');
  const result = await query(`update public.tasks set status = 'done' where code = $1`, [taskCode]);
  if (!result.rowCount) {
    throw notFound('Task', taskCode);
  }
  return getState();
}

export async function submitFieldIR(
  workItem: string,
  drawingRef: string,
  project: ProjectRefInput
): Promise<DyarErpState> {
  const user = currentUser();
  const scoped = await resolveScopedProject(user, project);
  await withTransaction(async (client) => {
    const code = await nextCode(client, 'irs');
    await client.query(
      `insert into public.inspection_requests (
        code, ar_proj, en_proj, ar_item, en_item, ar_eng, en_eng, status, signed_scan, drawing_ref, checklist
      ) values (
        $1, $4, $5, $2, $2, $6, $7,
        'pending', false, $3, '["pass","pass","pass","pass","pass","pass","pass"]'::jsonb
      )`,
      [code, workItem, drawingRef, scoped.ar_name, scoped.en_name, user.arName, user.enName]
    );
  });
  return getState();
}

export async function submitDailyReport(
  workers: number,
  weather: string,
  activities: string,
  project: ProjectRefInput
): Promise<DyarErpState> {
  const scoped = await resolveScopedProject(currentUser(), project);
  await withTransaction(async (client) => {
    const code = await nextCode(client, 'daily_reports');
    await client.query(
      `insert into public.daily_site_reports (
        code, ar_proj, en_proj, workers, weather, activities, report_date
      ) values ($1, $6, $7, $2, $3, $4, $5)`,
      [code, workers, weather, activities, todayISO(), scoped.ar_name, scoped.en_name]
    );
  });
  return getState();
}

export async function resolveSnag(snagCode: string): Promise<DyarErpState> {
  await assertRowProjectAccess('snags', snagCode, 'Snag');
  const result = await query(`update public.snags set status = 'resolved' where code = $1`, [
    snagCode,
  ]);
  if (!result.rowCount) {
    throw notFound('Snag', snagCode);
  }
  return getState();
}

export async function submitMaterialRequest(
  material: string,
  qty: number,
  project: ProjectRefInput
): Promise<DyarErpState> {
  const scoped = await resolveScopedProject(currentUser(), project);
  await withTransaction(async (client) => {
    const code = await nextCode(client, 'material_requests');
    await client.query(
      `insert into public.material_requests (
        code, ar_proj, en_proj, material, qty, request_date, status
      ) values ($1, $5, $6, $2, $3, $4, 'pending')`,
      [code, material, qty, todayISO(), scoped.ar_name, scoped.en_name]
    );
  });
  return getState();
}

export async function markAllNotificationsRead(): Promise<DyarErpState> {
  const user = currentUser();
  const access = await resolveProjectAccess(user);
  if (access.kind === 'none') return getState();
  if (access.kind === 'all') {
    await query('update public.notifications set is_read = true where is_read = false');
    return getState();
  }
  const projects = await query<ProjectRow>(
    `select * from public.projects p where ${projectFilterSql(access, 'p', 1).sql}`,
    projectFilterSql(access, 'p', 1).params
  );
  const names = [...new Set(projects.rows.flatMap((row) => [row.ar_name, row.en_name, row.code]))];
  if (names.length) {
    await query(
      `update public.notifications
       set is_read = true
       where is_read = false
         and (ar_text like any($1) or en_text like any($1))`,
      [names.map((name) => `%${name}%`)]
    );
  }
  return getState();
}

export async function resetDemoData(): Promise<DyarErpState> {
  requireUnrestrictedResources(currentUser());
  await query('select public.reset_dyar_demo()');
  return getState();
}
