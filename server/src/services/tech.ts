import type pg from 'pg';
import { writeAudit } from '../auth/audit.js';
import {
  assertPermission,
  resolveProjectAccess,
  type ProjectAccess,
} from '../auth/authorize.js';
import { currentUser } from '../auth/context.js';
import { canReadTechnicalFinancials, projectAccessSql, assertTechnicalOfficeRead } from '../auth/tech-access.js';
import type { AuthUser } from '../auth/types.js';
import { datetimeLocalToIso } from '../business-time.js';
import { query, withTransaction } from '../db.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';
import { pageResult, parsePage } from '../paging.js';
import { noteCommittedSync } from '../sync/context.js';
import { nextCode } from './crm.js';
import { initializeProject } from './crm-leads.js';
import { assertTechnicalOfficeSchema } from './tech-schema.js';
import { discardStoredFile, isPreviewableMime, openStoredFile, storeAuthorizedFile } from '../files/storage.js';
import { assertTechMutationsAllowed } from '../preview-guard.js';
import { quantityAdd, quantityFromInput } from '../quantity.js';

type Client = pg.PoolClient;

const SURVEY_STATUSES = ['proposed', 'pending_approval', 'scheduled', 'completed', 'cancelled'] as const;
const DRAWING_STATUSES = ['draft', 'in_review', 'revision_requested', 'approved'] as const;
const BOQ_STATUSES = ['draft', 'in_review', 'approved', 'handed_off'] as const;

function financialOk(user: AuthUser) {
  return canReadTechnicalFinancials(user);
}

function redactProjectFinancials<T extends Record<string, unknown>>(row: T, user: AuthUser): T {
  if (financialOk(user)) return row;
  const copy = { ...row };
  delete copy.contract;
  delete copy.cost;
  delete copy.profit;
  delete copy.unitPrice;
  delete copy.lineTotal;
  delete copy.financialTotal;
  return copy;
}

async function access(user: AuthUser): Promise<ProjectAccess> {
  assertTechnicalOfficeRead(user);
  const resolved = await resolveProjectAccess(user);
  if (resolved.kind === 'none') throw forbidden('Forbidden');
  return resolved;
}

function committed(projectId: unknown, resourceId?: unknown, assignee?: unknown) {
  noteCommittedSync({
    projectId: projectId == null ? null : String(projectId),
    resourceId: resourceId == null ? null : String(resourceId),
    assigneeUserId: assignee == null ? null : String(assignee),
  });
}

type QueryFn = (text: string, params?: unknown[]) => Promise<pg.QueryResult>;

function recountWhere(sql: string, drop: number) {
  return sql.replace(/\$(\d+)/g, (_match, n: string) => `$${Number(n) - drop}`);
}

async function loadProject(exec: QueryFn, _user: AuthUser, id: string, acc: ProjectAccess) {
  const pf = projectAccessSql(acc, 'p', 2);
  const result = await exec(
    `select p.id::text, p.uid::text, p.code, p.ar_name, p.en_name, p.ar_client, p.en_client,
            p.ar_pm, p.en_pm, p.contract::text, p.cost::text, p.profit::text, p.status,
            p.commercial_status, p.unit_id::text, p.lead_id::text, p.customer_id::text,
            p.manager_user_id::text, c.full_name as customer_name, c.code as customer_code,
            u.address as unit_code, u.area_name as unit_ar_loc, u.area_name as unit_en_loc,
            l.code as lead_code, l.ar_finish, l.en_finish, l.area
       from public.projects p
       left join public.customers c on c.id = p.customer_id
       left join public.units u on u.id = p.unit_id
       left join public.leads l on l.id = p.lead_id
      where (p.uid::text = $1 or p.id::text = $1 or p.code = $1) and ${pf.sql}`,
    [id, ...pf.params]
  );
  const row = result.rows[0];
  if (!row) throw notFound('Project', id);
  return row as Record<string, string | null>;
}

export async function techOverview(user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  const acc = await access(user);
  const pf = projectAccessSql(acc, 'p', 1);
  const counts = await query<{
    workspaces: string;
    upcoming_surveys: string;
    surveys_awaiting: string;
    drawings_pending: string;
    drawings_review: string;
    incomplete_requirements: string;
    draft_boqs: string;
    boqs_review: string;
  }>(
    `select
       (select count(*)::text from public.projects p where ${pf.sql}) as workspaces,
       (select count(*)::text from public.site_surveys s join public.projects p on p.id = s.project_id
         where s.status in ('proposed','scheduled') and s.scheduled_at >= now() and ${pf.sql}) as upcoming_surveys,
       (select count(*)::text from public.site_surveys s join public.projects p on p.id = s.project_id
         where s.status = 'pending_approval' and ${pf.sql}) as surveys_awaiting,
       (select count(*)::text from public.drawing_requests d join public.projects p on p.id = d.project_id
         where d.status in ('draft','revision_requested') and ${pf.sql}) as drawings_pending,
       (select count(*)::text from public.drawing_requests d join public.projects p on p.id = d.project_id
         where d.status = 'in_review' and ${pf.sql}) as drawings_review,
       (select count(*)::text from public.room_requirements r
         join public.rooms rm on rm.id = r.room_id
         join public.projects p on p.id = rm.project_id
         where r.status = 'draft' and ${pf.sql}) as incomplete_requirements,
       (select count(*)::text from public.boq_versions b join public.projects p on p.id = b.project_id
         where b.status = 'draft' and ${pf.sql}) as draft_boqs,
       (select count(*)::text from public.boq_versions b join public.projects p on p.id = b.project_id
         where b.status = 'in_review' and ${pf.sql}) as boqs_review`,
    pf.params
  );
  const incoming = await query(
    `select p.uid::text as id, p.code, p.ar_name, p.en_name, p.commercial_status, p.created_at::text,
            c.full_name as customer_name
       from public.projects p
       left join public.customers c on c.id = p.customer_id
      where p.commercial_status = 'preliminary' and ${pf.sql}
      order by p.created_at desc
      limit 8`,
    pf.params
  );
  const upcomingSurveys = await query(
    `select s.id::text, s.code, s.status, s.scheduled_at::text as "scheduledAt",
            p.uid::text as "projectId", p.code as "projectCode", c.full_name as "customerName",
            u.ar_name as "engineerAr", u.en_name as "engineerEn"
       from public.site_surveys s
       join public.projects p on p.id = s.project_id
       left join public.customers c on c.id = p.customer_id
       left join public.users u on u.id = s.engineer_user_id
      where s.status in ('proposed','scheduled','pending_approval') and ${pf.sql}
      order by s.scheduled_at nulls last
      limit 6`,
    pf.params
  );
  const recentDrawings = await query(
    `select d.id::text, d.code, d.title, d.drawing_kind, d.status, d.current_revision_no,
            p.uid::text as project_id, p.code as project_code
       from public.drawing_requests d
       join public.projects p on p.id = d.project_id
      where ${pf.sql}
      order by d.created_at desc
      limit 6`,
    pf.params
  );
  const recentBoqs = await query(
    `select b.id::text, b.code, b.version_no, b.status, b.title, p.uid::text as project_id, p.code as project_code
       from public.boq_versions b
       join public.projects p on p.id = b.project_id
      where b.status in ('draft','in_review') and ${pf.sql}
      order by b.created_at desc
      limit 6`,
    pf.params
  );
  const row = counts.rows[0];
  return {
    counts: {
      workspaces: Number(row?.workspaces || 0),
      upcomingSurveys: Number(row?.upcoming_surveys || 0),
      surveysAwaitingApproval: Number(row?.surveys_awaiting || 0),
      pendingDrawings: Number(row?.drawings_pending || 0),
      drawingsAwaitingReview: Number(row?.drawings_review || 0),
      incompleteRequirements: Number(row?.incomplete_requirements || 0),
      draftBoqs: Number(row?.draft_boqs || 0),
      boqsAwaitingReview: Number(row?.boqs_review || 0),
    },
    incoming: incoming.rows,
    upcomingSurveys: upcomingSurveys.rows,
    recentDrawings: recentDrawings.rows,
    recentBoqs: recentBoqs.rows,
  };
}

export async function listWorkspaces(raw: Record<string, unknown>, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  const acc = await access(user);
  const page = parsePage(raw, ['created_at', 'code', 'status'], 'created_at');
  const pf = projectAccessSql(acc, 'p', 3);
  const q = page.q ? `%${page.q}%` : null;
  const where = [`${pf.sql}`];
  const params: unknown[] = [page.limit, page.offset, ...pf.params];
  if (q) {
    params.push(q);
    where.push(`(p.code ilike $${params.length} or p.ar_name ilike $${params.length} or p.en_name ilike $${params.length} or c.full_name ilike $${params.length})`);
  }
  const sqlWhere = where.join(' and ');
  const total = await query<{ n: string }>(`select count(*)::text as n from public.projects p left join public.customers c on c.id = p.customer_id where ${recountWhere(sqlWhere, 2)}`, params.slice(2));
  const rows = await query(
    `select p.uid::text as id, p.id::text as project_id, p.code, p.ar_name, p.en_name, p.status, p.commercial_status,
            p.created_at::text, c.full_name as customer_name, c.code as customer_code, u.address as unit_code,
            p.contract::text, p.cost::text, p.profit::text
       from public.projects p
       left join public.customers c on c.id = p.customer_id
       left join public.units u on u.id = p.unit_id
      where ${sqlWhere}
      order by p.${page.sort} ${page.dir}
      limit $1 offset $2`,
    params
  );
  return pageResult(
    rows.rows.map((row) => redactProjectFinancials(row as Record<string, unknown>, user)),
    Number(total.rows[0]?.n || 0),
    page
  );
}

export async function getWorkspace(id: string, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  const acc = await access(user);
  const project = redactProjectFinancials(await loadProject(query, user, id, acc), user);
  const [surveys, drawings, rooms, boqs] = await Promise.all([
    query(`select id::text, code, status, scheduled_at::text from public.site_surveys where project_id = $1::bigint order by scheduled_at desc limit 20`, [project.id]),
    query(`select id::text, code, title, drawing_kind, status, current_revision_no from public.drawing_requests where project_id = $1::bigint order by created_at desc limit 20`, [project.id]),
    query(`select id::text, name, room_type, area_m2::text from public.rooms where project_id = $1::bigint order by name limit 50`, [project.id]),
    query(`select id::text, code, version_no, status from public.boq_versions where project_id = $1::bigint order by version_no desc limit 20`, [project.id]),
  ]);
  return {
    project,
    surveys: surveys.rows,
    drawings: drawings.rows,
    rooms: rooms.rows,
    boqs: boqs.rows,
  };
}

export async function requestTechnicalWork(
  input: {
    leadId: string;
    managerUserId: string;
    notes?: string;
    requestSurvey?: boolean;
    engineerUserId?: string;
    scheduledAt?: string;
    requestDrawing?: boolean;
    drawingTitle?: string;
    drawingKind?: '2d' | '3d';
  },
  user: AuthUser = currentUser()
) {
  await assertTechnicalOfficeSchema();
  assertTechMutationsAllowed();
  assertPermission(user, 'projects.create');
  const result = await initializeProject(input.leadId, { managerUserId: input.managerUserId }, user);
  const project = result.project as { id: string | number; uid?: string };
  committed(project.uid ? String(project.uid) : String(project.id), project.uid ? String(project.uid) : String(project.id));
  const created: Record<string, unknown> = {};
  if (input.requestSurvey) {
    if (!input.engineerUserId || !input.scheduledAt) {
      throw badRequest('engineerUserId and scheduledAt are required when requestSurvey is true');
    }
    created.survey = await scheduleSurvey({
      projectId: String(project.uid || project.id),
      engineerUserId: input.engineerUserId,
      scheduledAt: input.scheduledAt,
      notes: input.notes,
    }, user);
  }
  if (input.requestDrawing) {
    if (!input.drawingTitle) throw badRequest('drawingTitle is required when requestDrawing is true');
    created.drawing = await createDrawing(
      {
        projectId: String(project.uid || project.id),
        title: input.drawingTitle,
        drawingKind: input.drawingKind || '2d',
      },
      user
    );
  }
  await writeAudit({
    actorUserId: user.id,
    action: 'tech.workspace.request',
    module: 'technical_office',
    entityType: 'projects',
    entityId: String(project.uid || project.id),
    projectId: project.uid ? String(project.uid) : null,
    redactedChanges: { reused: Boolean(result.reused), notes: input.notes || null, requestSurvey: Boolean(input.requestSurvey) },
  });
  await query(
    `insert into public.notifications (code, ar_text, en_text, time_ar, time_en, module, is_read)
     values ($1,$2,$3,'الآن','just now','tech',false)`,
    [
      `N-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      `طلب عمل فني للمشروع ${String(project.id)}`,
      `Technical work requested for project ${String(project.id)}`,
    ]
  );
  return { ...result, reused: Boolean(result.reused), created };
}

function mapSurvey(row: Record<string, unknown>) {
  return {
    id: row.id,
    code: row.code,
    projectId: row.project_uid || row.project_id,
    projectCode: row.project_code,
    customerName: row.customer_name,
    engineerUserId: row.engineer_user_id,
    engineerAr: row.engineer_ar,
    engineerEn: row.engineer_en,
    scheduledAt: row.scheduled_at,
    status: row.status,
    notes: row.notes,
    registeredAreaM2: row.registered_area_m2,
    measuredAreaM2: row.measured_area_m2,
    floorNotes: row.floor_notes,
    wallNotes: row.wall_notes,
    electricalNotes: row.electrical_notes,
    plumbingNotes: row.plumbing_notes,
    generalNotes: row.general_notes,
    completedAt: row.completed_at,
    cancelledAt: row.cancelled_at,
  };
}

export async function listSurveys(raw: Record<string, unknown>, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  const acc = await access(user);
  const page = parsePage(raw, ['scheduled_at', 'status', 'code'], 'scheduled_at');
  const pf = projectAccessSql(acc, 'p', 3);
  const params: unknown[] = [page.limit, page.offset, ...pf.params];
  const where = [pf.sql];
  if (raw.status) {
    params.push(String(raw.status));
    where.push(`s.status = $${params.length}`);
  }
  if (raw.projectId) {
    params.push(String(raw.projectId));
    where.push(`(p.uid::text = $${params.length}::text or p.id::text = $${params.length}::text or p.code = $${params.length}::text)`);
  }
  if (raw.from) {
    params.push(String(raw.from));
    where.push(`s.scheduled_at >= $${params.length}::date`);
  }
  if (raw.to) {
    params.push(String(raw.to));
    where.push(`s.scheduled_at < $${params.length}::date`);
  }
  if (page.q) {
    params.push(`%${page.q}%`);
    where.push(`(s.code ilike $${params.length} or p.code ilike $${params.length})`);
  }
  const sqlWhere = where.join(' and ');
  const total = await query<{ n: string }>(
    `select count(*)::text as n from public.site_surveys s join public.projects p on p.id = s.project_id where ${recountWhere(sqlWhere, 2)}`,
    params.slice(2)
  );
  const rows = await query(
    `select s.id::text, s.code, s.status, s.scheduled_at::text, s.notes, s.completed_at::text, s.cancelled_at::text,
            s.registered_area_m2::text, s.measured_area_m2::text,
            p.uid::text as project_uid, p.code as project_code, c.full_name as customer_name,
            s.engineer_user_id::text, u.ar_name as engineer_ar, u.en_name as engineer_en
       from public.site_surveys s
       join public.projects p on p.id = s.project_id
       left join public.customers c on c.id = p.customer_id
       left join public.users u on u.id = s.engineer_user_id
      where ${sqlWhere}
      order by s.${page.sort} ${page.dir}
      limit $1 offset $2`,
    params
  );
  return pageResult(rows.rows.map((row) => mapSurvey(row as Record<string, unknown>)), Number(total.rows[0]?.n || 0), page);
}

export async function getSurvey(id: string, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  const acc = await access(user);
  const pf = projectAccessSql(acc, 'p', 2);
  const result = await query(
    `select s.*, s.id::text, s.engineer_user_id::text, s.registered_area_m2::text, s.measured_area_m2::text,
            s.scheduled_at::text, s.completed_at::text, s.cancelled_at::text,
            p.uid::text as project_uid, p.code as project_code, u.ar_name as engineer_ar, u.en_name as engineer_en
       from public.site_surveys s
       join public.projects p on p.id = s.project_id
       left join public.users u on u.id = s.engineer_user_id
      where (s.id::text = $1 or s.code = $1) and ${pf.sql}`,
    [id, ...pf.params]
  );
  const row = result.rows[0];
  if (!row) throw notFound('Survey', id);
  const documents = await query(
    `select f.id::text as file_id, f.original_name, f.mime_type, f.byte_size::text
       from public.survey_documents sd
       join public.document_versions dv on dv.id = sd.document_version_id
       join public.files f on f.id = dv.file_id
      where sd.survey_id = $1::uuid
      order by sd.created_at`,
    [row.id]
  );
  const history = await query(
    `select proposed_at::text, status, request_source
       from public.survey_schedule_history
      where survey_id = $1::uuid
      order by proposed_at`,
    [row.id]
  );
  return { ...mapSurvey(row as Record<string, unknown>), documents: documents.rows, history: history.rows };
}

export async function scheduleSurvey(
  input: { projectId: string; engineerUserId: string; scheduledAt: string; notes?: string },
  user: AuthUser = currentUser()
) {
  await assertTechnicalOfficeSchema();
  assertPermission(user, 'surveys.schedule');
  const acc = await access(user);
  if (!input.scheduledAt) throw badRequest('scheduledAt is required');
  const scheduledAt = datetimeLocalToIso(input.scheduledAt);
  return withTransaction(async (client) => {
    const project = await loadProject(client.query.bind(client), user, input.projectId, acc);
    const engineer = await client.query(`select id::text from public.users where id = $1::uuid and is_active = true`, [
      input.engineerUserId,
    ]);
    if (!engineer.rows[0]) throw badRequest('Assigned engineer is not eligible');
    const code = await nextCode(client, 'site_surveys');
    const inserted = await client.query(
      `insert into public.site_surveys (code, project_id, engineer_user_id, scheduled_at, status, notes)
       values ($1,$2::bigint,$3::uuid,$4::timestamptz,'pending_approval',$5)
       returning id::text, code, status, scheduled_at::text, engineer_user_id::text`,
      [code, project.id, input.engineerUserId, scheduledAt, input.notes || null]
    );
    await client.query(
      `insert into public.survey_schedule_history (survey_id, proposed_at, requested_by_user_id, request_source, status)
       values ($1::uuid, $2::timestamptz, $3::uuid, 'technical_office', 'pending')`,
      [inserted.rows[0].id, scheduledAt, user.id]
    );
    committed(project.uid || project.id, inserted.rows[0].id, input.engineerUserId);
    await writeAudit({
      actorUserId: user.id,
      action: 'surveys.schedule',
      module: 'technical_office',
      entityType: 'site_surveys',
      entityId: inserted.rows[0].id,
      projectId: project.uid ? String(project.uid) : null,
    });
    return inserted.rows[0];
  });
}

export async function updateSurveySchedule(
  id: string,
  input: { scheduledAt: string; notes?: string },
  user: AuthUser = currentUser()
) {
  await assertTechnicalOfficeSchema();
  assertPermission(user, 'surveys.schedule');
  const current = await getSurvey(id, user);
  if (current.status === 'completed' || current.status === 'cancelled') throw conflict('Survey cannot be rescheduled');
  const scheduledAt = datetimeLocalToIso(input.scheduledAt);
  return withTransaction(async (client) => {
    const updated = await client.query(
      `update public.site_surveys set scheduled_at = $2::timestamptz, notes = coalesce($3, notes),
              status = case when status = 'scheduled' then 'pending_approval' else status end,
              updated_at = now()
        where id = $1::uuid
        returning id::text, code, status, scheduled_at::text`,
      [current.id, scheduledAt, input.notes ?? null]
    );
    await client.query(
      `update public.survey_schedule_history
          set status = 'superseded', decided_at = now()
        where survey_id = $1::uuid and status = 'pending'`,
      [current.id]
    );
    await client.query(
      `insert into public.survey_schedule_history (survey_id, proposed_at, requested_by_user_id, request_source, status)
       values ($1::uuid, $2::timestamptz, $3::uuid, 'technical_office', 'pending')`,
      [current.id, scheduledAt, user.id]
    );
    committed(current.projectId, current.id, current.engineerUserId as string | null);
    return updated.rows[0];
  });
}

export async function approveSurvey(id: string, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  assertTechMutationsAllowed();
  assertPermission(user, 'surveys.approve');
  return withTransaction(async (client) => {
    const acc = await access(user);
    const pf = projectAccessSql(acc, 'p', 2);
    const locked = await client.query(
      `select s.id::text, s.status, s.engineer_user_id::text, p.uid::text as project_uid
         from public.site_surveys s join public.projects p on p.id = s.project_id
        where (s.id::text = $1 or s.code = $1) and ${pf.sql}
        for update of s`,
      [id, ...pf.params]
    );
    const current = locked.rows[0];
    if (!current) throw notFound('Survey', id);
    if (current.status !== 'pending_approval' && current.status !== 'proposed') throw conflict('Survey is not awaiting approval');
    const updated = await client.query(
      `update public.site_surveys set status = 'scheduled', approved_by_user_id = $2::uuid, approved_at = now(), updated_at = now()
        where id = $1::uuid returning id::text, code, status`,
      [current.id, user.id]
    );
    await client.query(
      `update public.survey_schedule_history h
          set status = 'approved', decided_by_user_id = $2::uuid, decided_at = now()
        from (
          select id
            from public.survey_schedule_history
           where survey_id = $1::uuid and status = 'pending'
           order by proposed_at desc, created_at desc
           limit 1
        ) latest
       where h.id = latest.id`,
      [current.id, user.id]
    );
    committed(current.project_uid, current.id, current.engineer_user_id);
    return updated.rows[0];
  });
}

export async function completeSurvey(
  id: string,
  input: Record<string, unknown>,
  user: AuthUser = currentUser()
) {
  await assertTechnicalOfficeSchema();
  assertPermission(user, 'surveys.complete');
  const current = await getSurvey(id, user);
  if (current.status !== 'scheduled') throw conflict('Only an approved scheduled survey can be completed');
  const updated = await query(
    `update public.site_surveys set
        status = 'completed', completed_at = now(), updated_at = now(),
        registered_area_m2 = $2, measured_area_m2 = $3,
        floor_notes = $4, wall_notes = $5, electrical_notes = $6, plumbing_notes = $7, general_notes = $8, notes = coalesce($9, notes)
      where id = $1::uuid
      returning id::text, code, status`,
    [
      current.id,
      input.registeredAreaM2 ?? null,
      input.measuredAreaM2 ?? null,
      input.floorNotes ?? null,
      input.wallNotes ?? null,
      input.electricalNotes ?? null,
      input.plumbingNotes ?? null,
      input.generalNotes ?? null,
      input.notes ?? null,
    ]
  );
  committed(current.projectId, current.id, current.engineerUserId as string | null);
  return updated.rows[0];
}

export async function cancelSurvey(id: string, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  assertPermission(user, 'surveys.schedule');
  const current = await getSurvey(id, user);
  if (current.status === 'completed') throw conflict('Completed surveys cannot be cancelled');
  const updated = await query(
    `update public.site_surveys set status = 'cancelled', cancelled_at = now(), updated_at = now()
      where id = $1::uuid returning id::text, code, status`,
    [current.id]
  );
  committed(current.projectId, current.id, current.engineerUserId as string | null);
  return updated.rows[0];
}

export async function listDrawings(raw: Record<string, unknown>, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  const acc = await access(user);
  const page = parsePage(raw, ['created_at', 'code', 'status'], 'created_at');
  const pf = projectAccessSql(acc, 'p', 3);
  const params: unknown[] = [page.limit, page.offset, ...pf.params];
  const where = [pf.sql];
  if (raw.projectId) {
    params.push(String(raw.projectId));
    where.push(`(p.uid::text = $${params.length}::text or p.id::text = $${params.length}::text)`);
  }
  if (raw.kind) {
    params.push(String(raw.kind));
    where.push(`d.drawing_kind = $${params.length}`);
  }
  if (page.q) {
    params.push(`%${page.q}%`);
    where.push(`(d.code ilike $${params.length} or d.title ilike $${params.length} or p.code ilike $${params.length})`);
  }
  const sqlWhere = where.join(' and ');
  const total = await query<{ n: string }>(
    `select count(*)::text as n from public.drawing_requests d join public.projects p on p.id = d.project_id where ${recountWhere(sqlWhere, 2)}`,
    params.slice(2)
  );
  const rows = await query(
    `select d.id::text, d.code, d.title, d.drawing_kind, d.status, d.current_revision_no,
            p.uid::text as project_id, p.code as project_code
       from public.drawing_requests d
       join public.projects p on p.id = d.project_id
      where ${sqlWhere}
      order by d.${page.sort} ${page.dir}
      limit $1 offset $2`,
    params
  );
  return pageResult(rows.rows, Number(total.rows[0]?.n || 0), page);
}

export async function getDrawing(id: string, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  const acc = await access(user);
  const pf = projectAccessSql(acc, 'p', 2);
  const drawing = await query(
    `select d.*, d.id::text, d.assigned_user_id::text, d.created_by_user_id::text, d.reviewed_by_user_id::text,
            p.uid::text as project_uid, p.code as project_code
       from public.drawing_requests d
       join public.projects p on p.id = d.project_id
      where (d.id::text = $1 or d.code = $1) and ${pf.sql}`,
    [id, ...pf.params]
  );
  const row = drawing.rows[0];
  if (!row) throw notFound('Drawing', id);
  const revisions = await query(
    `select r.id::text, r.revision_no, r.status, r.notes, r.created_at::text, dv.file_id::text, f.original_name, f.mime_type, f.byte_size
       from public.drawing_revisions r
       join public.document_versions dv on dv.id = r.document_version_id
       join public.files f on f.id = dv.file_id
      where r.drawing_request_id = $1::bigint
      order by r.revision_no`,
    [row.id]
  );
  return { drawing: row, revisions: revisions.rows };
}

export async function createDrawing(
  input: {
    projectId: string;
    title: string;
    drawingKind: '2d' | '3d';
    discipline?: string;
    assignedUserId?: string;
  },
  user: AuthUser = currentUser()
) {
  await assertTechnicalOfficeSchema();
  assertPermission(user, 'drawings.upload');
  assertTechMutationsAllowed();
  if (input.drawingKind !== '2d' && input.drawingKind !== '3d') throw badRequest('drawingKind must be 2d or 3d');
  const acc = await access(user);
  return withTransaction(async (client) => {
    const project = await loadProject(client.query.bind(client), user, input.projectId, acc);
    const code = await nextCode(client, 'drawing_requests');
    const inserted = await client.query(
      `insert into public.drawing_requests (
          code, lead_id, ar_client, en_client, ar_loc, en_loc, types, requested_at, status,
          project_id, title, drawing_kind, assigned_user_id, created_by_user_id, current_revision_no
        ) values ($1,$2::bigint,$3,$4,$5,$6,ARRAY[$7::text],current_date,'draft',$8::bigint,$9,$10,$11::uuid,$12::uuid,0)
        returning id::text, code, title, drawing_kind, status`,
      [
        code,
        project.lead_id,
        project.ar_client || project.customer_name || '—',
        project.en_client || project.customer_name || '—',
        project.unit_ar_loc || project.ar_name || '—',
        project.unit_en_loc || project.en_name || '—',
        input.drawingKind,
        project.id,
        input.title,
        input.drawingKind,
        input.assignedUserId || null,
        user.id,
      ]
    );
    committed(project.uid || project.id, inserted.rows[0].id, input.assignedUserId || null);
    return inserted.rows[0];
  });
}

export async function addDrawingRevision(
  drawingId: string,
  file: { originalName: string; declaredMime: string; body: Buffer; notes?: string },
  user: AuthUser = currentUser()
) {
  await assertTechnicalOfficeSchema();
  assertTechMutationsAllowed();
  assertPermission(user, 'drawings.upload');
  const stored = await storeAuthorizedFile(file);
  try {
    return await withTransaction(async (client) => {
      const acc = await access(user);
      const pf = projectAccessSql(acc, 'p', 2);
      const locked = await client.query(
        `select d.id::text, d.code, d.title, d.drawing_kind, d.status, d.current_revision_no, d.assigned_user_id::text,
                d.project_id::text, p.uid::text as project_uid
           from public.drawing_requests d
           join public.projects p on p.id = d.project_id
          where (d.id::text = $1 or d.code = $1) and ${pf.sql}
          for update of d`,
        [drawingId, ...pf.params]
      );
      const drawing = locked.rows[0];
      if (!drawing) throw notFound('Drawing', drawingId);
      const fileRow = await client.query<{ id: string }>(
        `insert into public.files (storage_key, original_name, mime_type, byte_size, sha256, uploaded_by_user_id, scan_status)
         values ($1,$2,$3,$4,$5,$6::uuid,'stored') returning id::text`,
        [stored.storageKey, stored.originalName, stored.mimeType, stored.byteSize, stored.sha256, user.id]
      );
      const existingDoc = await client.query<{ id: string }>(
        `select pd.id::text
           from public.drawing_revisions r
           join public.document_versions dv on dv.id = r.document_version_id
           join public.project_documents pd on pd.id = dv.document_id
          where r.drawing_request_id = $1::bigint
          order by r.revision_no
          limit 1`,
        [drawing.id]
      );
      const docId = existingDoc.rows[0]?.id
        ? existingDoc.rows[0].id
        : (
            await client.query<{ id: string }>(
              `insert into public.project_documents (project_id, document_type, title, status)
               values ($1::bigint,$2,$3,'active') returning id::text`,
              [drawing.project_id, `drawing_${drawing.drawing_kind || '2d'}`, drawing.title]
            )
          ).rows[0].id;
      const revNo = Number(drawing.current_revision_no || 0) + 1;
      const version = await client.query<{ id: string }>(
        `insert into public.document_versions (document_id, file_id, revision_no, created_by_user_id, notes)
         values ($1::uuid,$2::uuid,$3,$4::uuid,$5) returning id::text`,
        [docId, fileRow.rows[0].id, revNo, user.id, file.notes || null]
      );
      await client.query(
        `insert into public.drawing_revisions (drawing_request_id, document_version_id, revision_no, status, notes, created_by_user_id)
         values ($1::bigint,$2::uuid,$3,'draft',$4,$5::uuid)`,
        [drawing.id, version.rows[0].id, revNo, file.notes || null, user.id]
      );
      await client.query(
        `update public.drawing_requests set current_revision_no = $2, status = 'in_review', updated_at = now() where id = $1::bigint`,
        [drawing.id, revNo]
      );
      committed(drawing.project_uid, drawing.id, drawing.assigned_user_id);
      return { revisionNo: revNo, fileId: fileRow.rows[0].id, previewable: isPreviewableMime(stored.mimeType) };
    });
  } catch (error) {
    await discardStoredFile(stored.absolutePath);
    throw error;
  }
}

export async function reviewDrawing(
  id: string,
  input: { action: 'approve' | 'request_revision'; notes?: string },
  user: AuthUser = currentUser()
) {
  await assertTechnicalOfficeSchema();
  assertTechMutationsAllowed();
  if (input.action === 'approve') assertPermission(user, 'drawings.approve');
  else assertPermission(user, 'drawings.review');
  return withTransaction(async (client) => {
    const acc = await access(user);
    const pf = projectAccessSql(acc, 'p', 2);
    const locked = await client.query(
      `select d.id::text, d.status, d.assigned_user_id::text, p.uid::text as project_uid
         from public.drawing_requests d join public.projects p on p.id = d.project_id
        where (d.id::text = $1 or d.code = $1) and ${pf.sql}
        for update of d`,
      [id, ...pf.params]
    );
    const drawing = locked.rows[0];
    if (!drawing) throw notFound('Drawing', id);
    if (input.action === 'approve') {
      const files = await client.query<{ n: string }>(
        `select count(*)::text as n
           from public.drawing_revisions r
           join public.document_versions dv on dv.id = r.document_version_id
           join public.files f on f.id = dv.file_id
          where r.drawing_request_id = $1::bigint`,
        [drawing.id]
      );
      if (Number(files.rows[0]?.n || 0) < 1) {
        throw badRequest('Drawing approval requires an uploaded document');
      }
    }
    const status = input.action === 'approve' ? 'approved' : 'revision_requested';
    await client.query(
      `update public.drawing_requests set status = $2, reviewed_by_user_id = $3::uuid, reviewed_at = now(), updated_at = now()
        where id = $1::bigint`,
      [drawing.id, status, user.id]
    );
    committed(drawing.project_uid, drawing.id, drawing.assigned_user_id);
    return { id: drawing.id, status };
  });
}

export async function downloadFile(fileId: string, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  assertPermission(user, 'files.read');
  const acc = await access(user);
  const pf = projectAccessSql(acc, 'p', 2);
  const row = await query<{ storage_key: string; mime_type: string; original_name: string }>(
    `select f.storage_key, f.mime_type, f.original_name
       from public.files f
       join public.document_versions dv on dv.file_id = f.id
       join public.project_documents pd on pd.id = dv.document_id
       join public.projects p on p.id = pd.project_id
      where f.id = $1::uuid and ${pf.sql}
      limit 1`,
    [fileId, ...pf.params]
  );
  if (!row.rows[0]) throw notFound('File', fileId);
  return { ...row.rows[0], stream: openStoredFile(row.rows[0].storage_key), previewable: isPreviewableMime(row.rows[0].mime_type) };
}

export async function listRooms(raw: Record<string, unknown>, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  const acc = await access(user);
  const page = parsePage(raw, ['name', 'created_at'], 'name');
  const pf = projectAccessSql(acc, 'p', 3);
  const params: unknown[] = [page.limit, page.offset, ...pf.params];
  const where = [pf.sql];
  if (raw.projectId) {
    params.push(String(raw.projectId));
    where.push(`(p.uid::text = $${params.length}::text or p.id::text = $${params.length}::text)`);
  }
  if (page.q) {
    params.push(`%${page.q}%`);
    where.push(`(r.name ilike $${params.length} or p.code ilike $${params.length})`);
  }
  const sqlWhere = where.join(' and ');
  const total = await query<{ n: string }>(
    `select count(*)::text as n from public.rooms r join public.projects p on p.id = r.project_id where ${recountWhere(sqlWhere, 2)}`,
    params.slice(2)
  );
  const rows = await query(
    `select r.id::text, r.name, r.room_type, r.area_m2::text, r.notes, p.uid::text as project_id, p.code as project_code
       from public.rooms r join public.projects p on p.id = r.project_id
      where ${sqlWhere}
      order by r.${page.sort} ${page.dir}
      limit $1 offset $2`,
    params
  );
  return pageResult(rows.rows, Number(total.rows[0]?.n || 0), page);
}

export async function getRoom(id: string, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  const acc = await access(user);
  const pf = projectAccessSql(acc, 'p', 2);
  const room = await query(
    `select r.*, r.id::text, r.area_m2::text, p.uid::text as project_uid, p.code as project_code
       from public.rooms r join public.projects p on p.id = r.project_id
      where r.id::text = $1 and ${pf.sql}`,
    [id, ...pf.params]
  );
  if (!room.rows[0]) throw notFound('Room', id);
  const reqs = await query(
    `select rq.id::text, rq.trade, rq.category, rq.description, rq.quantity::text, rq.status, rq.notes,
            rq.product_id::text, pr.name as product_name, uom.code as uom_code, rq.drawing_request_id::text as drawing_id
       from public.room_requirements rq
       left join public.products pr on pr.id = rq.product_id
       left join public.units_of_measure uom on uom.id = rq.uom_id
      where rq.room_id = $1::uuid order by rq.created_at`,
    [id]
  );
  return { room: room.rows[0], requirements: reqs.rows };
}

export async function upsertRoom(
  input: { id?: string; projectId: string; name: string; roomType?: string; areaM2?: string; notes?: string; unitId?: string },
  user: AuthUser = currentUser()
) {
  await assertTechnicalOfficeSchema();
  assertPermission(user, 'technical_office.manage');
  const acc = await access(user);
  return withTransaction(async (client) => {
    const project = await loadProject(client.query.bind(client), user, input.projectId, acc);
    if (input.unitId) {
      const unit = await client.query<{ customer_id: string }>(
        `select customer_id::text from public.units where id = $1::uuid`,
        [input.unitId]
      );
      if (!unit.rows[0]) throw badRequest('Unit is not available');
      if (project.customer_id && unit.rows[0].customer_id !== project.customer_id) {
        throw badRequest('Unit does not belong to this project customer');
      }
    }
    if (input.id) {
      const updated = await client.query(
        `update public.rooms set name = $2, room_type = $3, area_m2 = $4, notes = $5, unit_id = $6::uuid, updated_at = now()
          where id = $1::uuid and project_id = $7::bigint returning id::text, name`,
        [input.id, input.name, input.roomType || null, input.areaM2 || null, input.notes || null, input.unitId || null, project.id]
      );
      if (!updated.rows[0]) throw notFound('Room', input.id);
      committed(project.uid || project.id, updated.rows[0].id);
      return updated.rows[0];
    }
    const inserted = await client.query(
      `insert into public.rooms (project_id, name, room_type, area_m2, notes, unit_id)
       values ($1::bigint,$2,$3,$4,$5,$6::uuid) returning id::text, name`,
      [project.id, input.name, input.roomType || null, input.areaM2 || null, input.notes || null, input.unitId || null]
    );
    committed(project.uid || project.id, inserted.rows[0].id);
    return inserted.rows[0];
  });
}

export async function addRequirement(
  input: {
    roomId: string;
    description: string;
    trade?: string;
    category?: string;
    productId?: string;
    quantity?: string;
    uomId?: string;
    drawingId?: string;
    notes?: string;
  },
  user: AuthUser = currentUser()
) {
  await assertTechnicalOfficeSchema();
  assertPermission(user, 'technical_office.manage');
  assertTechMutationsAllowed();
  const room = await getRoom(input.roomId, user);
  if (input.quantity) quantityFromInput(input.quantity);
  if (input.drawingId) {
    const drawing = await query<{ project_id: string }>(
      `select project_id::text from public.drawing_requests where id::text = $1 or code = $1`,
      [input.drawingId]
    );
    if (!drawing.rows[0] || drawing.rows[0].project_id !== String((room.room as { project_id: string }).project_id)) {
      throw badRequest('Drawing does not belong to this project');
    }
  }
  const inserted = await query(
    `insert into public.room_requirements (room_id, product_id, trade, description, quantity, uom_id, status, notes, category, drawing_request_id)
     values ($1::uuid,$2::uuid,$3,$4,$5,$6::uuid,'draft',$7,$8,$9::bigint)
     returning id::text`,
    [
      input.roomId,
      input.productId || null,
      input.trade || input.category || 'other',
      input.description,
      input.quantity || null,
      input.uomId || null,
      input.notes || null,
      input.category || null,
      input.drawingId || null,
    ]
  );
  committed((room.room as { project_uid?: string; project_id?: string }).project_uid || (room.room as { project_id?: string }).project_id, inserted.rows[0].id);
  return inserted.rows[0];
}

export async function listBoqs(raw: Record<string, unknown>, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  const acc = await access(user);
  const page = parsePage(raw, ['created_at', 'version_no', 'code'], 'created_at');
  const pf = projectAccessSql(acc, 'p', 3);
  const params: unknown[] = [page.limit, page.offset, ...pf.params];
  const where = [pf.sql];
  if (raw.projectId) {
    params.push(String(raw.projectId));
    where.push(`(p.uid::text = $${params.length}::text or p.id::text = $${params.length}::text)`);
  }
  if (page.q) {
    params.push(`%${page.q}%`);
    where.push(`(b.code ilike $${params.length} or b.title ilike $${params.length} or p.code ilike $${params.length})`);
  }
  const sqlWhere = where.join(' and ');
  const total = await query<{ n: string }>(
    `select count(*)::text as n from public.boq_versions b join public.projects p on p.id = b.project_id where ${recountWhere(sqlWhere, 2)}`,
    params.slice(2)
  );
  const rows = await query(
    `select b.id::text, b.code, b.version_no, b.status, b.title, p.uid::text as project_id, p.code as project_code
       from public.boq_versions b join public.projects p on p.id = b.project_id
      where ${sqlWhere}
      order by b.${page.sort} ${page.dir}
      limit $1 offset $2`,
    params
  );
  return pageResult(rows.rows, Number(total.rows[0]?.n || 0), page);
}

function totalsByUom(lines: Array<{ quantity: string; uom_code: string }>) {
  const map = new Map<string, string>();
  for (const line of lines) {
    const prev = map.get(line.uom_code) || '0';
    map.set(line.uom_code, quantityAdd(quantityFromInput(prev), quantityFromInput(line.quantity)));
  }
  return [...map.entries()].map(([uom, quantity]) => ({ uom, quantity }));
}

export async function getBoq(id: string, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  const acc = await access(user);
  const pf = projectAccessSql(acc, 'p', 2);
  const header = await query(
    `select b.*, b.id::text, p.uid::text as project_uid, p.code as project_code, p.contract::text, p.cost::text, p.profit::text
       from public.boq_versions b join public.projects p on p.id = b.project_id
      where (b.id::text = $1 or b.code = $1) and ${pf.sql}`,
    [id, ...pf.params]
  );
  const row = header.rows[0];
  if (!row) throw notFound('BOQ', id);
  const lines = await query(
    `select l.id::text, l.item_code, l.work_category, l.description, l.quantity::text, l.measurement_basis,
            l.notes, l.drawing_request_id::text as drawing_id, l.room_requirement_id::text, l.product_id::text,
            l.uom_id::text as uom_id, uom.code as uom_code, uom.name as uom_name, pr.name as product_name
       from public.boq_lines l
       join public.units_of_measure uom on uom.id = l.uom_id
       left join public.products pr on pr.id = l.product_id
      where l.boq_version_id = $1::uuid
      order by l.work_category, l.created_at`,
    [row.id]
  );
  const versions = await query(
    `select id::text, code, version_no, status, created_at::text from public.boq_versions
      where project_id = $1::bigint order by version_no`,
    [row.project_id]
  );
  return {
    boq: redactProjectFinancials(row as Record<string, unknown>, user),
    lines: lines.rows,
    quantityTotals: totalsByUom(lines.rows as Array<{ quantity: string; uom_code: string }>),
    versions: versions.rows,
    financialsVisible: financialOk(user),
  };
}

export async function createBoq(
  input: { projectId: string; title?: string },
  user: AuthUser = currentUser()
) {
  await assertTechnicalOfficeSchema();
  assertPermission(user, 'boq.update');
  const acc = await access(user);
  return withTransaction(async (client) => {
    const project = await loadProject(client.query.bind(client), user, input.projectId, acc);
    const version = await client.query<{ n: string }>(
      `select coalesce(max(version_no),0)::text as n from public.boq_versions where project_id = $1::bigint`,
      [project.id]
    );
    const code = await nextCode(client, 'boq_documents');
    const inserted = await client.query(
      `insert into public.boq_versions (project_id, version_no, status, code, title)
       values ($1::bigint,$2,'draft',$3,$4) returning id::text, code, version_no, status`,
      [project.id, Number(version.rows[0]?.n || 0) + 1, code, input.title || null]
    );
    committed(project.uid || project.id, inserted.rows[0].id);
    return inserted.rows[0];
  });
}

function fieldPresent<T>(value: T | undefined): value is T {
  return value !== undefined;
}

function optionalText(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  return trimmed === '' ? null : trimmed;
}

export async function upsertBoqLine(
  boqId: string,
  input: {
    id?: string;
    description?: string;
    uomId?: string;
    quantity?: string;
    workCategory?: string;
    itemCode?: string;
    quantitySource?: string;
    drawingId?: string;
    productId?: string;
    roomRequirementId?: string;
    notes?: string;
  },
  user: AuthUser = currentUser()
) {
  await assertTechnicalOfficeSchema();
  assertTechMutationsAllowed();
  assertPermission(user, 'boq.update');
  return withTransaction(async (client) => {
    const boq = await lockBoq(client, boqId, user);
    if (boq.status !== 'draft') throw conflict('Only draft BOQs can be edited');
    const qty = fieldPresent(input.quantity) ? quantityFromInput(input.quantity) : null;
    let drawingPk: string | null = null;
    if (fieldPresent(input.drawingId)) {
      if (input.drawingId) {
        const drawing = await client.query<{ id: string; project_id: string }>(
          `select id::text, project_id::text from public.drawing_requests where id::text = $1 or code = $1`,
          [input.drawingId]
        );
        if (!drawing.rows[0] || drawing.rows[0].project_id !== String(boq.project_id)) {
          throw badRequest('Drawing does not belong to this BOQ project');
        }
        drawingPk = drawing.rows[0].id;
      }
    }
    let requirementPk: string | null = null;
    if (fieldPresent(input.roomRequirementId)) {
      if (input.roomRequirementId) {
        const requirement = await client.query<{ id: string; project_id: string }>(
          `select rq.id::text, r.project_id::text
             from public.room_requirements rq
             join public.rooms r on r.id = rq.room_id
            where rq.id::text = $1`,
          [input.roomRequirementId]
        );
        if (!requirement.rows[0] || requirement.rows[0].project_id !== String(boq.project_id)) {
          throw badRequest('Room requirement does not belong to this BOQ project');
        }
        requirementPk = requirement.rows[0].id;
      }
    }
    if (input.id) {
      const updated = await client.query(
        `update public.boq_lines set
            description = case when $2::boolean then $3 else description end,
            uom_id = case when $4::boolean then $5::uuid else uom_id end,
            quantity = case when $6::boolean then $7 else quantity end,
            work_category = case when $8::boolean then $9 else work_category end,
            item_code = case when $10::boolean then $11 else item_code end,
            measurement_basis = case when $12::boolean then $13 else measurement_basis end,
            drawing_request_id = case when $14::boolean then $15::bigint else drawing_request_id end,
            product_id = case when $16::boolean then $17::uuid else product_id end,
            room_requirement_id = case when $18::boolean then $19::uuid else room_requirement_id end,
            notes = case when $20::boolean then $21 else notes end,
            updated_at = now()
          where id = $1::uuid and boq_version_id = $22::uuid
          returning id::text`,
        [
          input.id,
          fieldPresent(input.description),
          fieldPresent(input.description) ? input.description : null,
          fieldPresent(input.uomId),
          fieldPresent(input.uomId) ? input.uomId : null,
          fieldPresent(input.quantity),
          qty,
          fieldPresent(input.workCategory),
          fieldPresent(input.workCategory) ? optionalText(input.workCategory) : null,
          fieldPresent(input.itemCode),
          fieldPresent(input.itemCode) ? optionalText(input.itemCode) : null,
          fieldPresent(input.quantitySource),
          fieldPresent(input.quantitySource) ? optionalText(input.quantitySource) : null,
          fieldPresent(input.drawingId),
          drawingPk,
          fieldPresent(input.productId),
          fieldPresent(input.productId) ? input.productId || null : null,
          fieldPresent(input.roomRequirementId),
          fieldPresent(input.roomRequirementId) ? requirementPk : null,
          fieldPresent(input.notes),
          fieldPresent(input.notes) ? optionalText(input.notes) : null,
          boq.id,
        ]
      );
      if (!updated.rows[0]) throw notFound('BOQ line', input.id);
      committed(boq.project_uid, updated.rows[0].id);
      return updated.rows[0];
    }
    if (!fieldPresent(input.description) || !fieldPresent(input.uomId) || !fieldPresent(input.quantity) || !qty) {
      throw badRequest('description, uomId, and quantity are required for a new BOQ line');
    }
    const inserted = await client.query(
      `insert into public.boq_lines (boq_version_id, description, uom_id, quantity, work_category, item_code, measurement_basis, drawing_request_id, product_id, room_requirement_id, notes)
       values ($1::uuid,$2,$3::uuid,$4,$5,$6,$7,$8::bigint,$9::uuid,$10::uuid,$11) returning id::text`,
      [
        boq.id,
        input.description,
        input.uomId,
        qty,
        optionalText(input.workCategory),
        optionalText(input.itemCode),
        optionalText(input.quantitySource),
        drawingPk,
        input.productId || null,
        requirementPk,
        optionalText(input.notes),
      ]
    );
    committed(boq.project_uid, inserted.rows[0].id);
    return inserted.rows[0];
  });
}

export async function deleteBoqLine(boqId: string, lineId: string, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  assertTechMutationsAllowed();
  assertPermission(user, 'boq.update');
  return withTransaction(async (client) => {
    const boq = await lockBoq(client, boqId, user);
    if (boq.status !== 'draft') throw conflict('Only draft BOQ lines can be removed');
    const deleted = await client.query(
      `delete from public.boq_lines where id = $1::uuid and boq_version_id = $2::uuid returning id::text`,
      [lineId, boq.id]
    );
    if (!deleted.rows[0]) throw notFound('BOQ line', lineId);
    committed(boq.project_uid, deleted.rows[0].id);
    return { ok: true };
  });
}

async function lockBoq(client: Client, id: string, user: AuthUser) {
  const acc = await access(user);
  const pf = projectAccessSql(acc, 'p', 2);
  const locked = await client.query(
    `select b.id::text, b.status, b.project_id::text, b.code, b.version_no, b.title, p.uid::text as project_uid
       from public.boq_versions b join public.projects p on p.id = b.project_id
      where (b.id::text = $1 or b.code = $1) and ${pf.sql}
      for update of b`,
    [id, ...pf.params]
  );
  const row = locked.rows[0];
  if (!row) throw notFound('BOQ', id);
  return row;
}

export async function submitBoq(id: string, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  assertTechMutationsAllowed();
  assertPermission(user, 'boq.update');
  return withTransaction(async (client) => {
    const boq = await lockBoq(client, id, user);
    if (boq.status !== 'draft') throw conflict('Only draft BOQs can be submitted');
    await client.query(`update public.boq_versions set status = 'in_review', updated_at = now() where id = $1::uuid`, [boq.id]);
    committed(boq.project_uid, boq.id);
    return { id: boq.id, status: 'in_review' };
  });
}

export async function approveBoq(id: string, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  assertTechMutationsAllowed();
  assertPermission(user, 'boq.approve');
  return withTransaction(async (client) => {
    const boq = await lockBoq(client, id, user);
    if (boq.status !== 'in_review') throw conflict('BOQ is not awaiting review');
    await client.query(
      `update public.boq_versions set status = 'approved', approved_by_user_id = $2::uuid, approved_at = now(), updated_at = now()
        where id = $1::uuid`,
      [boq.id, user.id]
    );
    committed(boq.project_uid, boq.id);
    return { id: boq.id, status: 'approved' };
  });
}

export async function handoffBoq(id: string, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  assertTechMutationsAllowed();
  assertPermission(user, 'boq.approve');
  return withTransaction(async (client) => {
    const boq = await lockBoq(client, id, user);
    if (boq.status !== 'approved') throw conflict('Only approved BOQs can be handed off for quotation');
    await client.query(
      `update public.boq_versions set status = 'handed_off', handed_off_at = now(), handed_off_by_user_id = $2::uuid, updated_at = now()
        where id = $1::uuid`,
      [boq.id, user.id]
    );
    committed(boq.project_uid, boq.id);
    return { id: boq.id, status: 'handed_off', contractConfirmed: false };
  });
}

export async function cloneBoq(id: string, user: AuthUser = currentUser()) {
  await assertTechnicalOfficeSchema();
  assertTechMutationsAllowed();
  assertPermission(user, 'boq.update');
  return withTransaction(async (client) => {
    const source = await lockBoq(client, id, user);
    const next = await client.query<{ n: string }>(
      `select coalesce(max(version_no),0)::text as n from public.boq_versions where project_id = $1::bigint`,
      [source.project_id]
    );
    const code = await nextCode(client, 'boq_documents');
    const inserted = await client.query(
      `insert into public.boq_versions (project_id, version_no, status, code, title)
       values ($1::bigint,$2,'draft',$3,$4) returning id::text, code, version_no, status`,
      [source.project_id, Number(next.rows[0]?.n || 0) + 1, code, source.title]
    );
    await client.query(
      `insert into public.boq_lines (
          boq_version_id, room_requirement_id, product_id, description, uom_id, quantity,
          measurement_basis, item_code, work_category, drawing_request_id, notes
        )
       select $2::uuid, room_requirement_id, product_id, description, uom_id, quantity,
              measurement_basis, item_code, work_category, drawing_request_id, notes
         from public.boq_lines where boq_version_id = $1::uuid`,
      [source.id, inserted.rows[0].id]
    );
    committed(source.project_uid, inserted.rows[0].id);
    return inserted.rows[0];
  });
}

export async function updateRequirement(
  id: string,
  input: { description?: string; quantity?: string; uomId?: string; notes?: string; status?: string },
  user: AuthUser = currentUser()
) {
  await assertTechnicalOfficeSchema();
  assertTechMutationsAllowed();
  assertPermission(user, 'technical_office.manage');
  if (input.quantity) quantityFromInput(input.quantity);
  const acc = await access(user);
  const pf = projectAccessSql(acc, 'p', 2);
  const existing = await query(
    `select rq.id::text, p.uid::text as project_uid
       from public.room_requirements rq
       join public.rooms r on r.id = rq.room_id
       join public.projects p on p.id = r.project_id
      where rq.id::text = $1 and ${pf.sql}`,
    [id, ...pf.params]
  );
  if (!existing.rows[0]) throw notFound('Requirement', id);
  const updated = await query(
    `update public.room_requirements
        set description = coalesce($2, description),
            quantity = coalesce($3, quantity),
            uom_id = coalesce($4::uuid, uom_id),
            notes = coalesce($5, notes),
            status = coalesce($6, status),
            updated_at = now()
      where id = $1::uuid returning id::text`,
    [id, input.description ?? null, input.quantity ?? null, input.uomId ?? null, input.notes ?? null, input.status ?? null]
  );
  committed(existing.rows[0].project_uid, id);
  return updated.rows[0];
}

export async function addSurveyDocument(
  surveyId: string,
  file: { originalName: string; declaredMime: string; body: Buffer; notes?: string },
  user: AuthUser = currentUser()
) {
  await assertTechnicalOfficeSchema();
  assertTechMutationsAllowed();
  assertPermission(user, 'surveys.complete');
  const stored = await storeAuthorizedFile(file);
  try {
    return await withTransaction(async (client) => {
      const acc = await access(user);
      const pf = projectAccessSql(acc, 'p', 2);
      const locked = await client.query(
        `select s.id::text, s.project_id::text, p.uid::text as project_uid
           from public.site_surveys s join public.projects p on p.id = s.project_id
          where (s.id::text = $1 or s.code = $1) and ${pf.sql}
          for update of s`,
        [surveyId, ...pf.params]
      );
      const survey = locked.rows[0];
      if (!survey) throw notFound('Survey', surveyId);
      const fileRow = await client.query<{ id: string }>(
        `insert into public.files (storage_key, original_name, mime_type, byte_size, sha256, uploaded_by_user_id, scan_status)
         values ($1,$2,$3,$4,$5,$6::uuid,'stored') returning id::text`,
        [stored.storageKey, stored.originalName, stored.mimeType, stored.byteSize, stored.sha256, user.id]
      );
      const doc = await client.query<{ id: string }>(
        `insert into public.project_documents (project_id, document_type, title, status)
         values ($1::bigint,'survey_attachment',$2,'active') returning id::text`,
        [survey.project_id, stored.originalName]
      );
      const version = await client.query<{ id: string }>(
        `insert into public.document_versions (document_id, file_id, revision_no, created_by_user_id, notes)
         values ($1::uuid,$2::uuid,1,$3::uuid,$4) returning id::text`,
        [doc.rows[0].id, fileRow.rows[0].id, user.id, file.notes || null]
      );
      await client.query(
        `insert into public.survey_documents (survey_id, document_version_id) values ($1::uuid,$2::uuid)`,
        [survey.id, version.rows[0].id]
      );
      committed(survey.project_uid, survey.id);
      return { fileId: fileRow.rows[0].id, previewable: isPreviewableMime(stored.mimeType) };
    });
  } catch (error) {
    await discardStoredFile(stored.absolutePath);
    throw error;
  }
}

export async function listProducts(raw: Record<string, unknown>, user: AuthUser = currentUser()) {
  assertTechnicalOfficeRead(user);
  const page = parsePage(raw, ['name', 'sku'], 'name');
  const q = page.q ? `%${page.q}%` : '%';
  const rows = await query(
    `select p.id::text, p.sku, p.name, p.brand, u.code as uom_code, p.base_uom_id::text
       from public.products p join public.units_of_measure u on u.id = p.base_uom_id
      where p.status = 'active' and (p.name ilike $3 or p.sku ilike $3)
      order by p.name
      limit $1 offset $2`,
    [page.limit, page.offset, q]
  );
  const total = await query<{ n: string }>(
    `select count(*)::text as n from public.products p where p.status = 'active' and (p.name ilike $1 or p.sku ilike $1)`,
    [q]
  );
  return pageResult(
    rows.rows.map((row) => ({ ...row, unitPrice: undefined })),
    Number(total.rows[0]?.n || 0),
    page
  );
}

export async function listUom(user: AuthUser = currentUser()) {
  assertTechnicalOfficeRead(user);
  const rows = await query(`select id::text, code, name from public.units_of_measure order by code`);
  return { items: rows.rows };
}

void SURVEY_STATUSES;
void DRAWING_STATUSES;
void BOQ_STATUSES;
