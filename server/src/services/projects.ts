import {
  assertPermission,
  assertResourceAccess,
  hasPermission,
  resolveProjectAccess,
  type ProjectAccess,
} from '../auth/authorize.js';
import { auditUuid, writeAudit } from '../auth/audit.js';
import { currentUser } from '../auth/context.js';
import type { AuthUser } from '../auth/types.js';
import { query, withTransaction } from '../db.js';
import { badRequest, forbidden, notFound } from '../errors.js';
import { pageResult, parsePage, type PageResult } from '../paging.js';
import { isQuotesSchemaReady } from './quotes-schema.js';
import { assertProjectManagementSchema, isProjectManagementSchemaReady } from './projects-schema.js';
import { createProject as createPreliminaryProject, redactProjectFinancials } from './erp.js';
import type { ProjectRow } from '../mappers.js';
import type { NewProjectInput } from '../types.js';

const STAGE_STATUSES = ['pending', 'in_progress', 'completed', 'blocked'] as const;
const PROJECT_STATUSES = ['onTrack', 'delayed', 'atRisk'] as const;
const MEMBER_ROLES = ['pm', 'site_eng', 'tech_mgr', 'qc_mgr'] as const;

type StageStatus = (typeof STAGE_STATUSES)[number];

function projectFilterSql(access: ProjectAccess, alias = 'p', start = 1): { sql: string; params: unknown[]; next: number } {
  if (access.kind === 'all') return { sql: 'true', params: [], next: start };
  if (access.kind === 'none') return { sql: 'false', params: [], next: start };
  return {
    sql: `(${alias}.uid::text = any($${start}) or ${alias}.id::text = any($${start}) or ${alias}.code = any($${start}))`,
    params: [access.ids],
    next: start + 1,
  };
}

function isStageStatus(value: string): value is StageStatus {
  return (STAGE_STATUSES as readonly string[]).includes(value);
}

const PAYMENT_STATUSES = ['unavailable', 'unverified', 'recorded'] as const;

async function mapPaymentStages(
  rows: Array<Record<string, unknown>>,
  flags: { selling: boolean; balances: boolean }
) {
  const redact = (row: Record<string, unknown>, status: (typeof PAYMENT_STATUSES)[number], allocated: string | null) => ({
    ...row,
    amount: flags.selling ? row.amount ?? null : null,
    payment_status: status,
    allocated,
  });
  const paymentsExist = await query(
    `select 1 from information_schema.tables where table_schema = 'public' and table_name = 'payment_allocations'`
  );
  if (!paymentsExist.rowCount) return rows.map((row) => redact(row, 'unavailable', null));
  if (!flags.balances) return rows.map((row) => redact(row, 'unverified', null));
  const stageLink = await query(
    `select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'payment_allocations' and column_name = 'payment_stage_id'`
  );
  if (!stageLink.rowCount) return rows.map((row) => redact(row, 'unverified', null));
  const allocated = await query<{ stage_id: string; total: string }>(
    `select payment_stage_id::text as stage_id, coalesce(sum(amount),0)::text as total
       from public.payment_allocations
      where payment_stage_id is not null
      group by payment_stage_id`
  ).catch(() => ({ rows: [] as Array<{ stage_id: string; total: string }> }));
  const byStage = new Map(allocated.rows.map((row) => [row.stage_id, row.total]));
  return rows.map((row) => {
    const mapped = byStage.get(String(row.id));
    return redact(row, mapped == null ? 'unverified' : 'recorded', mapped ?? null);
  });
}

type ManagedProject = ProjectRow & {
  planned_start?: string | null;
  planned_end?: string | null;
  commercial_status?: string;
  unit_id?: string | null;
  manager_user_id?: string | null;
};

async function scopedProject(user: AuthUser, id: string): Promise<ManagedProject> {
  const row = await query<ProjectRow & { planned_start: string | null; planned_end: string | null }>(
    `select * from public.projects
      where uid::text = $1 or code = $1 or id::text = $1
      limit 1`,
    [id]
  );
  const project = row.rows[0];
  if (!project) throw notFound('Project', id);
  const access = await resolveProjectAccess(user);
  if (access.kind === 'none') throw forbidden('Forbidden');
  if (access.kind === 'ids') {
    const keys = [String(project.uid || ''), String(project.id), project.code];
    const matched = keys.find((key) => access.ids.includes(key));
    assertResourceAccess(user, {
      projectId: matched || String(project.uid || project.id),
      assignedProjectIds: access.ids,
    });
  }
  return project;
}

function durationDays(start: string | null | undefined, end: string | null | undefined): number {
  if (!start || !end) return 0;
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.floor((b - a) / 86_400_000) + 1;
}

function stageProgress(status: string, stored: unknown): number {
  if (status === 'completed') return 100;
  const value = Number(stored ?? 0);
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function isContracted(project: ManagedProject): boolean {
  return project.commercial_status === 'contracted';
}

function assertContractedExecution(project: ManagedProject): void {
  if (!isContracted(project)) {
    throw badRequest('Execution updates require a confirmed commercial contract. Confirm the contract first.');
  }
}

function isExecutionStagePatch(input: {
  progress?: number;
  status?: string;
  blockerNote?: string | null;
}): boolean {
  return (
    input.progress != null ||
    input.status === 'in_progress' ||
    input.status === 'blocked' ||
    input.blockerNote !== undefined
  );
}

async function ensureProjectMember(projectId: string | number, userId: string, roleCode: string): Promise<void> {
  const role = await query<{ id: string }>(`select id from public.roles where code = $1`, [roleCode]);
  if (!role.rowCount) throw badRequest('Unknown role');
  await query(
    `insert into public.project_members (project_id, user_id, role_id)
     values ($1::bigint, $2::uuid, $3::uuid)
     on conflict (project_id, user_id, role_id) do nothing`,
    [projectId, userId, role.rows[0].id]
  );
}

async function assertProjectMember(projectId: string | number, userId: string): Promise<void> {
  const row = await query(
    `select 1 from public.project_members where project_id = $1::bigint and user_id = $2::uuid limit 1`,
    [projectId, userId]
  );
  if (!row.rowCount) throw badRequest('Assignee must be an assigned project member');
}

function normalizeStage(row: Record<string, unknown>, schemaReady: boolean) {
  const raw = String(row.status || 'pending');
  const status = isStageStatus(raw) ? raw : 'pending';
  return {
    ...row,
    ar_name: row.ar_name || row.name,
    en_name: row.en_name || row.name,
    status,
    progress: schemaReady ? stageProgress(status, row.progress) : null,
    blocker_note: row.blocker_note ?? null,
    notes: row.notes ?? null,
    completed_at: row.completed_at ?? null,
    handed_over_at: row.handed_over_at ?? null,
    responsible_user_id: row.responsible_user_id ?? null,
  };
}

async function loadStages(projectId: string | number) {
  const ready = await isProjectManagementSchemaReady();
  const rows = ready
    ? await query(
        `select s.*, u.ar_name as responsible_ar, u.en_name as responsible_en
           from public.project_stages s
           left join public.users u on u.id = s.responsible_user_id
          where s.project_id = $1::bigint
          order by s.sequence_no`,
        [projectId]
      )
    : await query(
        `select s.id, s.project_id, s.sequence_no, s.name,
                s.name as ar_name, s.name as en_name, s.status,
                s.planned_start, s.planned_end,
                null::numeric as progress, null::text as blocker_note, null::text as notes,
                null::timestamptz as completed_at, null::timestamptz as handed_over_at,
                null::uuid as responsible_user_id, null::text as responsible_ar, null::text as responsible_en
           from public.project_stages s
          where s.project_id = $1::bigint
          order by s.sequence_no`,
        [projectId]
      );
  return rows.rows.map((row) => normalizeStage(row as Record<string, unknown>, ready));
}

async function loadProjectTasks(project: ManagedProject) {
  const ready = await isProjectManagementSchemaReady();
  const rows = ready
    ? await query(
        `select t.id::text, t.code, t.ar_title, t.en_title, t.deadline::text, t.status,
                t.assignee_user_id::text as assignee_user_id,
                coalesce(u.ar_name, s.ar_name) as assignee_ar,
                coalesce(u.en_name, s.en_name) as assignee_en
           from public.tasks t
           left join public.users u on u.id = t.assignee_user_id
           left join public.staff s on s.id = t.staff_id
          where t.project_id = $1::bigint
             or (t.project_id is null and (t.ar_proj = $2 or t.en_proj = $3))
          order by t.deadline, t.id`,
        [project.id, project.ar_name, project.en_name]
      )
    : await query(
        `select t.id::text, t.code, t.ar_title, t.en_title, t.deadline::text, t.status,
                null::text as assignee_user_id,
                coalesce(u.ar_name, s.ar_name) as assignee_ar,
                coalesce(u.en_name, s.en_name) as assignee_en
           from public.tasks t
           left join public.staff s on s.id = t.staff_id
           left join public.users u on lower(u.username) = lower(t.emp_code)
          where t.ar_proj = $1 or t.en_proj = $2
          order by t.deadline, t.id`,
        [project.ar_name, project.en_name]
      );
  return rows.rows;
}

async function recomputeCompletion(projectId: string): Promise<number> {
  const ready = await isProjectManagementSchemaReady();
  if (!ready) {
    const current = await query<{ completion: string }>(
      `select completion::text from public.projects where id = $1::bigint`,
      [projectId]
    );
    return Number(current.rows[0]?.completion || 0);
  }
  const stages = await query<{ progress: string; status: string; planned_start: string | null; planned_end: string | null }>(
    `select progress::text, status, planned_start::text, planned_end::text
       from public.project_stages where project_id = $1::bigint`,
    [projectId]
  );
  if (!stages.rowCount) {
    await query(`update public.projects set completion = 0, updated_at = now() where id = $1::bigint`, [projectId]);
    return 0;
  }
  let weighted = 0;
  let weight = 0;
  for (const stage of stages.rows) {
    const days = durationDays(stage.planned_start, stage.planned_end) || 1;
    weighted += stageProgress(stage.status, stage.progress) * days;
    weight += days;
  }
  const completion = Math.max(0, Math.min(100, Math.round(weight ? weighted / weight : 0)));
  await query(`update public.projects set completion = $2, updated_at = now() where id = $1::bigint`, [projectId, completion]);
  return completion;
}

export async function listProjectsPage(
  raw: Record<string, unknown> = {},
  user: AuthUser = currentUser()
): Promise<
  PageResult<ProjectRow> & {
    totals: Record<string, number | string | null>;
    kpis: Record<string, number>;
    schemaReady: boolean;
  }
> {
  assertPermission(user, 'projects.read');
  const page = parsePage(raw, ['id', 'code', 'deadline', 'status', 'completion'], 'id');
  const access = await resolveProjectAccess(user);
  const pf = projectFilterSql(access, 'p', 1);
  const params: unknown[] = [...pf.params];
  const filters: string[] = [pf.sql];
  const q = page.q;
  if (q) {
    params.push(`%${q}%`);
    filters.push(
      `(p.code ilike $${params.length} or p.ar_name ilike $${params.length} or p.en_name ilike $${params.length} or p.ar_client ilike $${params.length} or p.en_client ilike $${params.length})`
    );
  }
  const status = String(raw.status || '').trim();
  if (status && (PROJECT_STATUSES as readonly string[]).includes(status)) {
    params.push(status);
    filters.push(`p.status = $${params.length}`);
  }
  const commercial = String(raw.commercialStatus || raw.commercial_status || '').trim();
  if (commercial === 'preliminary' || commercial === 'contracted') {
    params.push(commercial);
    filters.push(`p.commercial_status = $${params.length}`);
  }
  const manager = String(raw.managerUserId || raw.manager_user_id || '').trim();
  if (manager) {
    params.push(manager);
    filters.push(`p.manager_user_id::text = $${params.length}`);
  }
  const customer = String(raw.customerId || raw.customer_id || '').trim();
  if (customer) {
    params.push(customer);
    filters.push(`p.customer_id::text = $${params.length}`);
  }
  const bucket = String(raw.bucket || '').trim();
  if (bucket === 'completed') filters.push(`p.completion >= 100`);
  if (bucket === 'active') filters.push(`p.completion < 100`);
  if (bucket === 'delayed') filters.push(`p.status = 'delayed' and p.completion < 100`);
  const where = filters.join(' and ');
  const sort = ['id', 'code', 'deadline', 'status', 'completion'].includes(page.sort) ? page.sort : 'id';
  const stagesReady = await isProjectManagementSchemaReady();
  const stageName = stagesReady ? 'ps.ar_name' : 'ps.name';
  const stageNameEn = stagesReady ? 'ps.en_name' : 'ps.name';
  const stageOrder = `case ps.status when 'in_progress' then 0 when 'blocked' then 1 when 'pending' then 2 when 'planned' then 2 else 3 end, ps.sequence_no`;
  const total = await query<{ n: string }>(`select count(*)::text as n from public.projects p where ${where}`, params);
  const kpi = await query<{ total: string; active: string; delayed: string; completed: string }>(
    `select count(*)::text as total,
            count(*) filter (where p.completion < 100)::text as active,
            count(*) filter (where p.status = 'delayed' and p.completion < 100)::text as delayed,
            count(*) filter (where p.completion >= 100)::text as completed
       from public.projects p where ${pf.sql}`,
    pf.params
  );
  const selling = hasPermission(user, 'finance.selling.read');
  let contractValue: string | null = null;
  if (selling) {
    if (await isQuotesSchemaReady()) {
      const money = await query<{ n: string }>(
        `select coalesce(sum(x.amount), 0)::text as n
           from (
             select c.contractual_amount
                    + coalesce((
                        select sum(a.selling_amount)
                          from public.contract_addenda a
                         where a.contract_id = c.id
                           and a.status in ('accepted', 'signed')
                      ), 0) as amount
               from public.contracts c
               join public.projects p on p.id = c.project_id
              where ${pf.sql}
                and c.status in ('approved', 'confirmed', 'signed')
           ) x`,
        pf.params
      );
      contractValue = money.rows[0]?.n || '0';
    } else {
      const money = await query<{ n: string }>(
        `select coalesce(sum(p.contract), 0)::text as n from public.projects p where ${pf.sql}`,
        pf.params
      );
      contractValue = money.rows[0]?.n || '0';
    }
  }
  const rows = await query(
    `select p.*,
            (select ${stageName} from public.project_stages ps
              where ps.project_id = p.id
              order by ${stageOrder}
              limit 1) as current_stage_ar,
            (select ${stageNameEn} from public.project_stages ps
              where ps.project_id = p.id
              order by ${stageOrder}
              limit 1) as current_stage_en
       from public.projects p
      where ${where}
      order by p.${sort} ${page.dir}
      limit $${params.length + 1} offset $${params.length + 2}`,
    [...params, page.limit, page.offset]
  );
  return {
    ...pageResult(
      rows.rows.map((row) => redactProjectFinancials(row as ProjectRow, user)),
      Number(total.rows[0]?.n || 0),
      page
    ),
    totals: {
      total: Number(kpi.rows[0]?.total || 0),
      active: Number(kpi.rows[0]?.active || 0),
      delayed: Number(kpi.rows[0]?.delayed || 0),
      completed: Number(kpi.rows[0]?.completed || 0),
      contractValue,
    },
    kpis: {
      total: Number(kpi.rows[0]?.total || 0),
      active: Number(kpi.rows[0]?.active || 0),
      delayed: Number(kpi.rows[0]?.delayed || 0),
      completed: Number(kpi.rows[0]?.completed || 0),
    },
    schemaReady: stagesReady,
  };
}

async function commercialLinks(projectId: string, user: AuthUser) {
  const selling = hasPermission(user, 'finance.selling.read');
  if (!(await isQuotesSchemaReady())) {
    return { approvedContract: null, addenda: [], boq: null, paymentStages: [] as unknown[] };
  }
  const contract = await query(
    `select c.id, c.status, c.contractual_amount, c.confirmed_at, c.approved_at
       from public.contracts c
      where c.project_id = $1::bigint
        and c.status in ('approved', 'confirmed', 'signed')
      order by c.confirmed_at desc nulls last, c.updated_at desc
      limit 1`,
    [projectId]
  );
  const row = contract.rows[0] as
    | { id: string; status: string; contractual_amount: string; confirmed_at: string | null; approved_at: string | null }
    | undefined;
  if (!row) {
    const boqOnly = await query(
      `select id, version_no, status from public.boq_versions
        where project_id = $1::bigint and status in ('approved', 'accepted')
        order by version_no desc limit 1`,
      [projectId]
    );
    return { approvedContract: null, addenda: [], boq: boqOnly.rows[0] || null, paymentStages: [] };
  }
  const addenda = await query(
    `select id, status, selling_amount from public.contract_addenda
      where contract_id = $1::uuid and status in ('accepted', 'signed')
      order by created_at`,
    [row.id]
  );
  const boq = await query(
    `select id, version_no, status from public.boq_versions
      where project_id = $1::bigint and status in ('approved', 'accepted')
      order by version_no desc limit 1`,
    [projectId]
  );
  const stages = await query(
    `select id, sequence_no, name, due_on, amount, percent, conditions
       from public.contract_payment_stages
      where contract_id = $1::uuid
      order by sequence_no`,
    [row.id]
  );
  const balances = hasPermission(user, 'finance.balances.read');
  const paymentStages = await mapPaymentStages(stages.rows, { selling, balances });
  const addendaAmount = addenda.rows.reduce((sum, item) => sum + Number(item.selling_amount || 0), 0);
  const original = Number(row.contractual_amount || 0);
  return {
    approvedContract: {
      id: row.id,
      status: row.status,
      contractualAmount: selling ? row.contractual_amount : null,
      revisedAmount: selling ? String(original + addendaAmount) : null,
    },
    addenda: addenda.rows.map((item) => ({
      id: item.id,
      status: item.status,
      sellingAmount: selling ? item.selling_amount : null,
    })),
    boq: boq.rows[0] || null,
    paymentStages,
  };
}

export async function getProject(id: string, user: AuthUser = currentUser()) {
  assertPermission(user, 'projects.read');
  const project = await scopedProject(user, id);
  const links = await commercialLinks(String(project.id), user);
  const stages = await loadStages(project.id);
  const members = await query(
    `select pm.id, pm.user_id, pm.role_id, r.code as role_code, u.ar_name, u.en_name, u.username
       from public.project_members pm
       join public.users u on u.id = pm.user_id
       join public.roles r on r.id = pm.role_id
      where pm.project_id = $1::bigint
      order by r.code, u.ar_name`,
    [project.id]
  );
  const unit = project.unit_id
    ? await query(
        `select id::text, address as address_line, unit_type, area_m2::text
           from public.units where id = $1::uuid`,
        [project.unit_id]
      )
    : { rows: [] };
  return redactProjectFinancials(
    {
      ...project,
      ...links,
      stages,
      members: members.rows,
      unit: unit.rows[0] || null,
      schemaReady: await isProjectManagementSchemaReady(),
    } as ProjectRow & Record<string, unknown>,
    user
  );
}

export async function createProjectRecord(input: NewProjectInput) {
  assertPermission(currentUser(), 'projects.create');
  const created = await createPreliminaryProject(input);
  if (input.managerUserId) {
    const row = await query<{ id: string }>(
      `select id::text from public.projects
        where manager_user_id = $1::uuid
        order by created_at desc nulls last, id desc
        limit 1`,
      [input.managerUserId]
    );
    if (row.rows[0]) await ensureProjectMember(row.rows[0].id, input.managerUserId, 'pm');
  }
  return created;
}

export async function patchProject(
  id: string,
  input: {
    managerUserId?: string;
    plannedStart?: string | null;
    plannedEnd?: string | null;
    status?: string;
    deadline?: string | null;
  },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'projects.update');
  const project = await scopedProject(user, id);
  if (input.status && !(PROJECT_STATUSES as readonly string[]).includes(input.status)) {
    throw badRequest('Invalid project status');
  }
  let managerAr: string | undefined;
  let managerEn: string | undefined;
  if (input.managerUserId) {
    const manager = await query<{ id: string; ar_name: string; en_name: string }>(
      `select id::text, ar_name, en_name from public.users where id = $1::uuid and is_active = true`,
      [input.managerUserId]
    );
    if (!manager.rowCount) throw badRequest('Project manager must be an active user');
    managerAr = manager.rows[0].ar_name;
    managerEn = manager.rows[0].en_name;
  }
  if (input.plannedStart !== undefined || input.plannedEnd !== undefined) {
    await assertProjectManagementSchema();
  }
  const sets = ['updated_at = now()'];
  const params: unknown[] = [project.id];
  const add = (sql: string, value: unknown) => {
    params.push(value);
    sets.push(sql.replace('?', `$${params.length}`));
  };
  if (input.managerUserId) {
    add('manager_user_id = ?::uuid', input.managerUserId);
    add('ar_pm = ?', managerAr);
    add('en_pm = ?', managerEn);
  }
  if (input.plannedStart !== undefined) add('planned_start = ?::date', input.plannedStart);
  if (input.plannedEnd !== undefined) add('planned_end = ?::date', input.plannedEnd);
  if (input.status) add('status = ?', input.status);
  if (input.deadline !== undefined) add('deadline = ?::date', input.deadline);
  await query(`update public.projects set ${sets.join(', ')} where id = $1::bigint`, params);
  const managerId = input.managerUserId || String(project.manager_user_id || '');
  if (managerId) await ensureProjectMember(project.id, managerId, 'pm');
  await writeAudit({
    actorUserId: user.id,
    action: 'projects.update',
    module: 'projects',
    entityType: 'projects',
    entityId: String(project.uid || project.id),
    projectId: auditUuid(String(project.uid || '')),
    redactedChanges: { managerUserId: input.managerUserId, status: input.status },
  });
  return getProject(String(project.uid || project.id), user);
}

export async function listStages(projectId: string, user: AuthUser = currentUser()) {
  assertPermission(user, 'projects.read');
  const project = await scopedProject(user, projectId);
  return { items: await loadStages(project.id), projectId: String(project.uid || project.id) };
}

export async function createStage(
  projectId: string,
  input: {
    arName: string;
    enName: string;
    responsibleUserId?: string;
    plannedStart?: string;
    plannedEnd?: string;
    notes?: string;
  },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'projects.update');
  await assertProjectManagementSchema();
  const project = await scopedProject(user, projectId);
  const arName = input.arName.trim();
  const enName = input.enName.trim();
  if (!arName || !enName) throw badRequest('Stage name is required');
  if (input.responsibleUserId) {
    const owner = await query(`select id from public.users where id = $1::uuid and is_active = true`, [
      input.responsibleUserId,
    ]);
    if (!owner.rowCount) throw badRequest('Responsible engineer must be an active user');
    await assertProjectMember(project.id, input.responsibleUserId);
  }
  const seq = await query<{ n: string }>(
    `select coalesce(max(sequence_no), 0) + 1 as n from public.project_stages where project_id = $1::bigint`,
    [project.id]
  );
  const inserted = await query<{ id: string }>(
    `insert into public.project_stages (
       project_id, sequence_no, name, ar_name, en_name, status, planned_start, planned_end,
       responsible_user_id, notes, progress
     ) values ($1::bigint, $2, $3, $3, $4, 'pending', $5::date, $6::date, $7::uuid, $8, 0)
     returning id`,
    [
      project.id,
      Number(seq.rows[0]?.n || 1),
      arName,
      enName,
      input.plannedStart || null,
      input.plannedEnd || null,
      input.responsibleUserId || null,
      input.notes || null,
    ]
  );
  await recomputeCompletion(String(project.id));
  await writeAudit({
    actorUserId: user.id,
    action: 'projects.stage.create',
    module: 'projects',
    entityType: 'project_stages',
    entityId: inserted.rows[0].id,
    projectId: auditUuid(String(project.uid || '')),
    redactedChanges: { arName },
  });
  return listStages(String(project.uid || project.id), user);
}

export async function patchStage(
  projectId: string,
  stageId: string,
  input: {
    arName?: string;
    enName?: string;
    responsibleUserId?: string | null;
    plannedStart?: string | null;
    plannedEnd?: string | null;
    progress?: number;
    status?: string;
    blockerNote?: string | null;
    notes?: string | null;
  },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'projects.update');
  await assertProjectManagementSchema();
  const project = await scopedProject(user, projectId);
  const existing = await query<{ id: string; status: string }>(
    `select id, status from public.project_stages where id = $1::uuid and project_id = $2::bigint`,
    [stageId, project.id]
  );
  if (!existing.rowCount) throw notFound('Stage', stageId);
  if (existing.rows[0].status === 'completed') {
    throw badRequest('Completed stages are historical and cannot be updated');
  }
  if (input.status && !isStageStatus(input.status)) throw badRequest('Invalid stage status');
  if (input.status === 'blocked' && !String(input.blockerNote || '').trim()) {
    throw badRequest('A blocker note is required when a stage is blocked');
  }
  if (input.status === 'completed') {
    throw badRequest('Use the complete endpoint to finish a stage');
  }
  const progress = input.progress;
  if (progress != null && (!Number.isFinite(progress) || progress < 0 || progress > 100)) {
    throw badRequest('Progress must be between 0 and 100');
  }
  if (isExecutionStagePatch(input)) assertContractedExecution(project);
  if (input.responsibleUserId) {
    const owner = await query(`select id from public.users where id = $1::uuid and is_active = true`, [
      input.responsibleUserId,
    ]);
    if (!owner.rowCount) throw badRequest('Responsible engineer must be an active user');
    await assertProjectMember(project.id, input.responsibleUserId);
  }
  const nextStatus = input.status === 'in_progress' ? 'in_progress' : input.status || null;
  const nextBlocker =
    input.status === 'in_progress' ? null : input.blockerNote === undefined ? '' : input.blockerNote;
  await query(
    `update public.project_stages
        set ar_name = coalesce($3::text, ar_name),
            en_name = coalesce($4::text, en_name),
            name = coalesce($3::text, name),
            responsible_user_id = case when $5::text = '' then responsible_user_id when $5 is null then null else $5::uuid end,
            planned_start = coalesce($6::date, planned_start),
            planned_end = coalesce($7::date, planned_end),
            progress = coalesce($8::numeric, progress),
            status = coalesce($9::text, status),
            blocker_note = case when $10::text = '' then blocker_note when $10 is null then null else $10 end,
            notes = coalesce($11::text, notes),
            updated_at = now()
      where id = $1::uuid and project_id = $2::bigint`,
    [
      stageId,
      project.id,
      input.arName?.trim() || null,
      input.enName?.trim() || null,
      input.responsibleUserId === undefined ? '' : input.responsibleUserId,
      input.plannedStart === undefined ? null : input.plannedStart,
      input.plannedEnd === undefined ? null : input.plannedEnd,
      progress ?? null,
      nextStatus,
      nextBlocker,
      input.notes === undefined ? null : input.notes,
    ]
  );
  await recomputeCompletion(String(project.id));
  await writeAudit({
    actorUserId: user.id,
    action: 'projects.stage.update',
    module: 'projects',
    entityType: 'project_stages',
    entityId: stageId,
    projectId: auditUuid(String(project.uid || '')),
    redactedChanges: { status: input.status, progress },
  });
  return listStages(String(project.uid || project.id), user);
}

export async function completeStage(projectId: string, stageId: string, user: AuthUser = currentUser()) {
  assertPermission(user, 'projects.update');
  await assertProjectManagementSchema();
  const project = await scopedProject(user, projectId);
  assertContractedExecution(project);
  const existing = await query<{ id: string; status: string }>(
    `select id, status from public.project_stages where id = $1::uuid and project_id = $2::bigint`,
    [stageId, project.id]
  );
  if (!existing.rowCount) throw notFound('Stage', stageId);
  if (existing.rows[0].status === 'completed') return listStages(String(project.uid || project.id), user);
  if (existing.rows[0].status === 'blocked') throw badRequest('Clear the blocker before completing the stage');
  if (existing.rows[0].status !== 'in_progress') {
    throw badRequest('Start the stage before completing it');
  }
  await query(
    `update public.project_stages
        set status = 'completed', progress = 100, completed_at = now(), blocker_note = null, updated_at = now()
      where id = $1::uuid`,
    [stageId]
  );
  await recomputeCompletion(String(project.id));
  await writeAudit({
    actorUserId: user.id,
    action: 'projects.stage.complete',
    module: 'projects',
    entityType: 'project_stages',
    entityId: stageId,
    projectId: auditUuid(String(project.uid || '')),
  });
  return listStages(String(project.uid || project.id), user);
}

export async function handoverStage(projectId: string, stageId: string, user: AuthUser = currentUser()) {
  assertPermission(user, 'projects.approve');
  await assertProjectManagementSchema();
  const project = await scopedProject(user, projectId);
  if (project.commercial_status !== 'contracted') {
    throw badRequest('Handover requires a confirmed commercial contract. Confirm the contract first.');
  }
  const existing = await query<{ id: string; status: string; completed_at: string | null; handed_over_at: string | null }>(
    `select id, status, completed_at::text, handed_over_at::text
       from public.project_stages where id = $1::uuid and project_id = $2::bigint`,
    [stageId, project.id]
  );
  const stage = existing.rows[0];
  if (!stage) throw notFound('Stage', stageId);
  if (stage.status !== 'completed') {
    throw badRequest('Complete the execution stage before handover');
  }
  if (stage.handed_over_at) return listStages(String(project.uid || project.id), user);
  await query(
    `update public.project_stages
        set handed_over_at = now(), handed_over_by_user_id = $2::uuid, updated_at = now()
      where id = $1::uuid`,
    [stageId, user.id]
  );
  await writeAudit({
    actorUserId: user.id,
    action: 'projects.stage.handover',
    module: 'projects',
    entityType: 'project_stages',
    entityId: stageId,
    projectId: auditUuid(String(project.uid || '')),
    redactedChanges: { payment: 'not_confirmed' },
  });
  return listStages(String(project.uid || project.id), user);
}

export async function addMember(
  projectId: string,
  input: { userId: string; roleCode: string },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'projects.update');
  const project = await scopedProject(user, projectId);
  if (!(MEMBER_ROLES as readonly string[]).includes(input.roleCode)) throw badRequest('Invalid member role');
  const member = await query(`select id from public.users where id = $1::uuid and is_active = true`, [input.userId]);
  if (!member.rowCount) throw badRequest('Member must be an active user');
  await ensureProjectMember(project.id, input.userId, input.roleCode);
  await writeAudit({
    actorUserId: user.id,
    action: 'projects.member.add',
    module: 'projects',
    entityType: 'project_members',
    entityId: input.userId,
    projectId: auditUuid(String(project.uid || '')),
    redactedChanges: { roleCode: input.roleCode },
  });
  return getProject(String(project.uid || project.id), user);
}

export async function removeMember(projectId: string, memberId: string, user: AuthUser = currentUser()) {
  assertPermission(user, 'projects.update');
  const project = await scopedProject(user, projectId);
  const member = await query<{ id: string; user_id: string }>(
    `select id::text, user_id::text from public.project_members where id = $1::uuid and project_id = $2::bigint`,
    [memberId, project.id]
  );
  if (!member.rowCount) throw notFound('Member', memberId);
  const ready = await isProjectManagementSchemaReady();
  if (ready) {
    const active = await query<{ n: string }>(
      `select count(*)::text as n from public.tasks
        where project_id = $1::bigint and assignee_user_id = $2::uuid and status = 'inProgress'`,
      [project.id, member.rows[0].user_id]
    );
    if (Number(active.rows[0]?.n || 0) > 0) {
      throw badRequest('Cannot remove a member who still owns an in-progress task');
    }
    const owning = await query<{ n: string }>(
      `select count(*)::text as n from public.project_stages
        where project_id = $1::bigint and responsible_user_id = $2::uuid and status <> 'completed'`,
      [project.id, member.rows[0].user_id]
    );
    if (Number(owning.rows[0]?.n || 0) > 0) {
      throw badRequest('Cannot remove a member who is still responsible for an open stage');
    }
  }
  const deleted = await query(
    `delete from public.project_members where id = $1::uuid and project_id = $2::bigint`,
    [memberId, project.id]
  );
  if (!deleted.rowCount) throw notFound('Member', memberId);
  await writeAudit({
    actorUserId: user.id,
    action: 'projects.member.remove',
    module: 'projects',
    entityType: 'project_members',
    entityId: memberId,
    projectId: auditUuid(String(project.uid || '')),
  });
  return getProject(String(project.uid || project.id), user);
}

export async function listProjectTasks(projectId: string, user: AuthUser = currentUser()) {
  assertPermission(user, 'projects.read');
  const project = await scopedProject(user, projectId);
  return { items: await loadProjectTasks(project) };
}

export async function createProjectTask(
  projectId: string,
  input: { title: string; assigneeUserId: string; deadline: string },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'tasks.assign');
  await assertProjectManagementSchema();
  const project = await scopedProject(user, projectId);
  const title = input.title.trim();
  if (!title) throw badRequest('Task title is required');
  if (!input.deadline) throw badRequest('Deadline is required');
  if (!input.assigneeUserId) throw badRequest('Task assignee is required');
  await assertProjectMember(project.id, input.assigneeUserId);
  const inserted = await withTransaction(async (client) => {
    const code = await client.query<{ next_display_code: string }>(
      `select public.next_display_code('tasks') as next_display_code`
    );
    const taskCode = code.rows[0]?.next_display_code;
    if (!taskCode) throw badRequest('Failed to generate task code');
    const staff = await client.query<{ code: string }>(`select username as code from public.users where id = $1::uuid`, [
      input.assigneeUserId,
    ]);
    const empCode = staff.rows[0]?.code || 'unassigned';
    const created = await client.query<{ id: string; code: string }>(
      `insert into public.tasks (
         code, ar_title, en_title, emp_code, ar_proj, en_proj, deadline, status, project_id, assignee_user_id
       ) values ($1,$2,$2,$3,$4,$5,$6::date,'inProgress',$7::bigint,$8::uuid)
       returning id::text, code`,
      [taskCode, title, empCode, project.ar_name, project.en_name, input.deadline, project.id, input.assigneeUserId]
    );
    return created.rows[0];
  });
  await writeAudit({
    actorUserId: user.id,
    action: 'tasks.assign',
    module: 'projects',
    entityType: 'tasks',
    entityId: inserted.code,
    projectId: auditUuid(String(project.uid || '')),
  });
  return listProjectTasks(String(project.uid || project.id), user);
}

export async function completeProjectTask(projectId: string, taskId: string, user: AuthUser = currentUser()) {
  assertPermission(user, 'tasks.update');
  const project = await scopedProject(user, projectId);
  const ready = await isProjectManagementSchemaReady();
  const updated = ready
    ? await query(
        `update public.tasks
            set status = 'done', updated_at = now()
          where (id::text = $1 or code = $1)
            and (project_id = $2::bigint or (project_id is null and (ar_proj = $3 or en_proj = $4)))`,
        [taskId, project.id, project.ar_name, project.en_name]
      )
    : await query(
        `update public.tasks
            set status = 'done', updated_at = now()
          where (id::text = $1 or code = $1)
            and (ar_proj = $2 or en_proj = $3)`,
        [taskId, project.ar_name, project.en_name]
      );
  if (!updated.rowCount) throw notFound('Task', taskId);
  await writeAudit({
    actorUserId: user.id,
    action: 'tasks.complete',
    module: 'projects',
    entityType: 'tasks',
    entityId: taskId,
    projectId: auditUuid(String(project.uid || '')),
  });
  return listProjectTasks(String(project.uid || project.id), user);
}
