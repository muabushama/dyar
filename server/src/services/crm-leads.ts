import type pg from 'pg';
import { writeAudit } from '../auth/audit.js';
import { assertPermission, hasPermission } from '../auth/authorize.js';
import { currentUser } from '../auth/context.js';
import { assertAssignedVisible, crmAccessSql, resolveCrmAccess } from '../auth/crm-access.js';
import type { AuthUser } from '../auth/types.js';
import { query, withTransaction } from '../db.js';
import { datetimeLocalToIso } from '../business-time.js';
import { badRequest, forbidden, notFound } from '../errors.js';
import { parsePage, pageResult, type PageResult } from '../paging.js';
import { normalizePhone } from '../phone.js';
import { assertEligibleCampaign, nextCode, resolveLookupCode } from './crm.js';
import { noteCommittedSync } from '../sync/context.js';

type Client = pg.PoolClient;
const LEAD_SORT = ['created_at', 'code', 'status', 'follow_up'];
const PIPELINE = ['new', 'visit', 'drawings', 'negotiation', 'lost', 'contracted'] as const;

const LEAD_DATE_FOLLOW_PREFIX = 'lead:';
const FOLLOW_UP_LIST_SELECT = `f.id::text as id, f.code, f.follow_date::text as follow_date, f.follow_time::text as follow_time, f.channel, f.status, f.ar_note, f.en_note,
            l.code as lead_code, l.ar_name, l.en_name, l.customer_id::text, c.full_name as customer_name, c.code as customer_code,
            au.ar_name as assigned_ar, au.en_name as assigned_en`;
const NEXT_FOLLOW_UP_SQL = `coalesce(
              (select min(nf.follow_date)::text from public.lead_follow_ups nf where nf.lead_id = l.id and nf.status = 'scheduled'),
              l.follow_up::text
            )`;

function followUpState(status: string, followDate: string): string {
  if (status === 'scheduled' && followDate < new Date().toISOString().slice(0, 10)) return 'overdue';
  return status;
}

function parseLeadDateFollowId(id: string): string | null {
  return id.startsWith(LEAD_DATE_FOLLOW_PREFIX) ? id.slice(LEAD_DATE_FOLLOW_PREFIX.length) : null;
}

async function insertScheduledFollowUp(
  client: Client,
  input: {
    leadId: string;
    date: string;
    note: string;
    time?: string | null;
    channel?: string;
    assignedUserId: string | null;
    user: AuthUser;
  }
): Promise<string> {
  const code = await nextCode(client, 'follow_ups');
  const note = input.note.trim() || 'متابعة';
  const inserted = await client.query<{ id: string }>(
    `insert into public.lead_follow_ups (code, lead_id, follow_date, follow_time, channel, assigned_user_id, ar_note, en_note, by_ar, by_en, status, actor_user_id)
     values ($1,$2::bigint,$3,$4::time,$5,$6::uuid,$7,$7,$8,$9,'scheduled',$10)
     returning id::text`,
    [
      code,
      input.leadId,
      input.date,
      normalizeClockTime(input.time),
      input.channel || 'call',
      input.assignedUserId,
      note,
      input.user.arName || input.user.enName || '—',
      input.user.enName || input.user.arName || '—',
      input.user.id,
    ]
  );
  const id = inserted.rows[0].id;
  await client.query(`update public.leads set follow_up = $2::date, updated_at = now() where id = $1::bigint`, [
    input.leadId,
    input.date,
  ]);
  await client.query(
    `insert into public.lead_follow_up_events (follow_up_id, lead_id, actor_user_id, event_type, new_status, new_scheduled_for, notes)
     values ($1::bigint,$2::bigint,$3,'scheduled','scheduled',$4,$5)`,
    [id, input.leadId, input.user.id, input.date, note]
  );
  return id;
}

async function syncNextFollowUp(
  client: Client,
  lead: { id: string; assigned_user_id: string | null },
  date: string,
  user: AuthUser,
  note?: string
): Promise<void> {
  const existing = await client.query<{ id: string }>(
    `select id::text from public.lead_follow_ups
     where lead_id = $1::bigint and status = 'scheduled'
     order by follow_date, id
     limit 1`,
    [lead.id]
  );
  if (existing.rows[0]) {
    await client.query(`update public.lead_follow_ups set follow_date = $2::date where id = $1::bigint`, [
      existing.rows[0].id,
      date,
    ]);
    await client.query(`update public.leads set follow_up = $2::date, updated_at = now() where id = $1::bigint`, [
      lead.id,
      date,
    ]);
    return;
  }
  await insertScheduledFollowUp(client, {
    leadId: lead.id,
    date,
    note: note || 'متابعة',
    assignedUserId: lead.assigned_user_id,
    user,
  });
}

async function loadFollowUpForUpdate(
  client: Client,
  followUpId: string,
  user: AuthUser
): Promise<{
  id: string;
  lead_id: string;
  status: string;
  follow_date: string;
  assigned_user_id: string | null;
  lead_code: string;
}> {
  const leadKey = parseLeadDateFollowId(followUpId);
  let targetId = followUpId;
  if (leadKey) {
    const lead = await client.query<{
      id: string;
      assigned_user_id: string | null;
      follow_up: string | null;
    }>(
      `select id::text, assigned_user_id::text, follow_up::text
       from public.leads where id::text = $1 or code = $1 for update`,
      [leadKey]
    );
    const leadRow = lead.rows[0];
    if (!leadRow?.follow_up) throw notFound('Follow-up', followUpId);
    await assertAssignedVisible(client, user, leadRow.assigned_user_id);
    const existing = await client.query<{ id: string }>(
      `select id::text from public.lead_follow_ups
       where lead_id = $1::bigint and status = 'scheduled'
       order by follow_date, id
       limit 1`,
      [leadRow.id]
    );
    targetId =
      existing.rows[0]?.id ||
      (await insertScheduledFollowUp(client, {
        leadId: leadRow.id,
        date: leadRow.follow_up,
        note: 'متابعة',
        assignedUserId: leadRow.assigned_user_id,
        user,
      }));
  }
  const row = await client.query<{
    id: string;
    lead_id: string;
    status: string;
    follow_date: string;
    assigned_user_id: string | null;
    lead_code: string;
  }>(
    `select f.id::text, f.lead_id::text, f.status, f.follow_date::text, l.assigned_user_id::text, l.code as lead_code
     from public.lead_follow_ups f
     join public.leads l on l.id = f.lead_id
     where f.id::text = $1 or f.code = $1 for update of f`,
    [targetId]
  );
  const item = row.rows[0];
  if (!item) throw notFound('Follow-up', followUpId);
  await assertAssignedVisible(client, user, item.assigned_user_id);
  return item;
}

function normalizeClockTime(value: string | null | undefined): string | null {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const match = /^(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?$/.exec(raw);
  if (!match) throw badRequest('Enter the time as HH:MM, for example 12:00');
  const hours = Number(match[1]);
  const minutes = Number(match[2] ?? '0');
  const seconds = Number(match[3] ?? '0');
  if (hours > 23 || minutes > 59 || seconds > 59) {
    throw badRequest('Enter the time as HH:MM, for example 12:00');
  }
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

async function loadActiveUser(client: Client, userId: string) {
  const row = await client.query<{ id: string; ar_name: string; en_name: string; is_active: boolean; is_root: boolean; is_synthetic: boolean }>(
    `select id::text, ar_name, en_name, is_active, is_root, is_synthetic from public.users where id = $1::uuid`,
    [userId]
  );
  const user = row.rows[0];
  if (!user || !user.is_active || user.is_root || user.is_synthetic) throw badRequest('User is not an eligible active employee');
  return user;
}

async function notify(
  client: Client,
  module: string,
  arText: string,
  enText: string
): Promise<string> {
  const code = `N-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
  await client.query(
    `insert into public.notifications (code, ar_text, en_text, time_ar, time_en, module, is_read)
     values ($1,$2,$3,'الآن','just now',$4,false)`,
    [code, arText, enText, module]
  );
  return code;
}

async function writeLeadHistory(
  client: Client,
  leadId: string,
  leadCode: string,
  oldStatus: string | null,
  newStatus: string,
  userId: string,
  reason?: string
) {
  await client.query(
    `insert into public.lead_status_history (lead_id, lead_code, old_status, new_status, changed_by_user_id, reason)
     values ($1,$2,$3,$4,$5,$6)`,
    [leadId, leadCode, oldStatus, newStatus, userId, reason || null]
  );
}

export async function createUnit(
  input: {
    customerId: string;
    address: string;
    areaName?: string | null;
    unitType: string;
    areaM2?: string | number | null;
    finishingStatus?: string | null;
    requestedWork?: string | null;
    surveyNotes?: string | null;
  },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'customers.update');
  return withTransaction(async (client) => {
    const customer = await client.query<{ id: string; assigned_user_id: string | null }>(
      `select id::text, assigned_user_id::text from public.customers where id::text = $1 or code = $1`,
      [input.customerId]
    );
    const row = customer.rows[0];
    if (!row) throw notFound('Customer', input.customerId);
    await assertAssignedVisible(client, user, row.assigned_user_id);
    const unitType = await resolveLookupCode(client, 'unit_type', input.unitType, input.unitType, input.unitType);
    const finishing = await resolveLookupCode(
      client,
      'finishing_condition',
      input.finishingStatus,
      input.finishingStatus || undefined,
      input.finishingStatus || undefined
    );
    const code = await nextCode(client, 'units');
    const inserted = await client.query(
      `insert into public.units (customer_id, address, area_name, unit_type, area_m2, finishing_status, requested_work, survey_notes)
       values ($1::uuid,$2,$3,$4,$5,$6,$7,$8)
       returning id::text, customer_id::text, address, area_name, unit_type, area_m2::text, finishing_status, requested_work, survey_notes, created_at::text`,
      [
        row.id,
        input.address.trim(),
        input.areaName?.trim() || null,
        unitType || input.unitType.trim(),
        input.areaM2 == null || input.areaM2 === '' ? null : String(input.areaM2),
        finishing,
        input.requestedWork?.trim() || null,
        input.surveyNotes?.trim() || null,
      ]
    );
    void code;
    await writeAudit({
      actorUserId: user.id,
      action: 'units.create',
      module: 'customers',
      entityType: 'units',
      entityId: inserted.rows[0].id,
    });
    return inserted.rows[0];
  });
}

export async function listUnits(raw: Record<string, unknown> = {}, user: AuthUser = currentUser()) {
  assertPermission(user, 'customers.read');
  const page = parsePage(raw, ['created_at', 'unit_type', 'area_m2'], 'created_at');
  const access = resolveCrmAccess(user);
  if (access.kind === 'none') return pageResult([], 0, page);
  const af = crmAccessSql(access, 'c.assigned_user_id', 1);
  const clauses = [`u.archived_at is null`, af.sql];
  const params: unknown[] = [...af.params];
  let i = af.next;
  if (raw.customerId) {
    clauses.push(`(u.customer_id::text = $${i} or c.code = $${i})`);
    params.push(String(raw.customerId));
    i += 1;
  }
  if (raw.unitType) {
    clauses.push(`u.unit_type = $${i}`);
    params.push(String(raw.unitType));
    i += 1;
  }
  if (raw.location) {
    clauses.push(`(u.address ilike $${i} or u.area_name ilike $${i})`);
    params.push(`%${String(raw.location)}%`);
    i += 1;
  }
  if (raw.areaMin) {
    clauses.push(`u.area_m2 >= $${i}`);
    params.push(String(raw.areaMin));
    i += 1;
  }
  if (raw.areaMax) {
    clauses.push(`u.area_m2 <= $${i}`);
    params.push(String(raw.areaMax));
    i += 1;
  }
  if (raw.finishingStatus) {
    clauses.push(`u.finishing_status = $${i}`);
    params.push(String(raw.finishingStatus));
    i += 1;
  }
  if (page.q) {
    clauses.push(`(u.address ilike $${i} or u.area_name ilike $${i} or u.unit_type ilike $${i} or c.full_name ilike $${i} or c.code ilike $${i})`);
    params.push(`%${page.q}%`);
    i += 1;
  }
  const where = clauses.join(' and ');
  const total = await query<{ n: string }>(
    `select count(*)::text as n from public.units u join public.customers c on c.id = u.customer_id where ${where}`,
    params
  );
  const sort = ['created_at', 'unit_type', 'area_m2'].includes(page.sort) ? page.sort : 'created_at';
  const rows = await query(
    `select u.id::text, u.customer_id::text, u.address, u.area_name, u.unit_type, u.area_m2::text,
            u.finishing_status, u.requested_work, u.survey_notes, u.created_at::text, c.code as customer_code,
            c.full_name as customer_name,
            (select count(*)::text from public.leads l where l.unit_id = u.id and l.archived_at is null) as lead_count,
            (select count(*)::text from public.projects p
              join public.leads l on l.id = p.lead_id
              where l.unit_id = u.id) as project_count
     from public.units u
     join public.customers c on c.id = u.customer_id
     where ${where}
     order by u.${sort} ${page.dir}
     limit $${i} offset $${i + 1}`,
    [...params, page.limit, page.offset]
  );
  return pageResult(rows.rows, Number(total.rows[0]?.n || 0), page);
}

export async function getUnit(id: string, user: AuthUser = currentUser()) {
  assertPermission(user, 'customers.read');
  const access = resolveCrmAccess(user);
  if (access.kind === 'none') throw forbidden('Forbidden');
  const af = crmAccessSql(access, 'c.assigned_user_id', 2);
  const row = await query(
    `select u.id::text, u.customer_id::text, u.address, u.area_name, u.unit_type, u.area_m2::text,
            u.finishing_status, u.requested_work, u.survey_notes, u.archived_at::text, u.created_at::text,
            c.code as customer_code, c.assigned_user_id::text as assigned_user_id
     from public.units u
     join public.customers c on c.id = u.customer_id
     where (u.id::text = $1) and ${af.sql}`,
    [id, ...af.params]
  );
  if (!row.rows[0]) {
    const exists = await query(`select 1 from public.units where id::text = $1`, [id]);
    if (exists.rowCount) throw forbidden('Forbidden');
    throw notFound('Unit', id);
  }
  return row.rows[0];
}

export async function updateUnit(
  id: string,
  input: {
    address?: string;
    areaName?: string | null;
    unitType?: string;
    areaM2?: string | number | null;
    finishingStatus?: string | null;
    requestedWork?: string | null;
    surveyNotes?: string | null;
  },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'customers.update');
  return withTransaction(async (client) => {
    const current = await client.query<{
      id: string;
      assigned_user_id: string | null;
      archived_at: string | null;
    }>(
      `select u.id::text, c.assigned_user_id::text, u.archived_at::text
       from public.units u
       join public.customers c on c.id = u.customer_id
       where u.id::text = $1 for update of u`,
      [id]
    );
    const row = current.rows[0];
    if (!row) throw notFound('Unit', id);
    await assertAssignedVisible(client, user, row.assigned_user_id);
    if (row.archived_at) throw badRequest('Unit is archived');
    const unitType =
      input.unitType === undefined
        ? undefined
        : await resolveLookupCode(client, 'unit_type', input.unitType, input.unitType, input.unitType);
    const finishing =
      input.finishingStatus === undefined
        ? undefined
        : await resolveLookupCode(
            client,
            'finishing_condition',
            input.finishingStatus,
            input.finishingStatus || undefined,
            input.finishingStatus || undefined
          );
    await client.query(
      `update public.units set
         address = coalesce($2, address),
         area_name = case when $3 then $4 else area_name end,
         unit_type = coalesce($5, unit_type),
         area_m2 = case when $6 then $7::numeric else area_m2 end,
         finishing_status = case when $8 then $9 else finishing_status end,
         requested_work = case when $10 then $11 else requested_work end,
         survey_notes = case when $12 then $13 else survey_notes end,
         updated_at = now()
       where id = $1::uuid`,
      [
        row.id,
        input.address?.trim() ?? null,
        input.areaName !== undefined,
        input.areaName?.trim() || null,
        unitType ?? null,
        input.areaM2 !== undefined,
        input.areaM2 == null || input.areaM2 === '' ? null : String(input.areaM2),
        input.finishingStatus !== undefined,
        finishing ?? null,
        input.requestedWork !== undefined,
        input.requestedWork?.trim() || null,
        input.surveyNotes !== undefined,
        input.surveyNotes?.trim() || null,
      ]
    );
    await writeAudit({
      actorUserId: user.id,
      action: 'units.update',
      module: 'customers',
      entityType: 'units',
      entityId: row.id,
    });
  }).then(() => getUnit(id, user));
}

export async function archiveUnit(id: string, user: AuthUser = currentUser()): Promise<{ ok: true }> {
  assertPermission(user, 'customers.update');
  await withTransaction(async (client) => {
    const current = await client.query<{ id: string; assigned_user_id: string | null }>(
      `select u.id::text, c.assigned_user_id::text
       from public.units u
       join public.customers c on c.id = u.customer_id
       where u.id::text = $1 for update of u`,
      [id]
    );
    const row = current.rows[0];
    if (!row) throw notFound('Unit', id);
    await assertAssignedVisible(client, user, row.assigned_user_id);
    await client.query(`update public.units set archived_at = now(), updated_at = now() where id = $1::uuid`, [row.id]);
    await writeAudit({
      actorUserId: user.id,
      action: 'units.archive',
      module: 'customers',
      entityType: 'units',
      entityId: row.id,
    });
  });
  return { ok: true };
}

export async function listLeads(raw: Record<string, unknown> = {}, user: AuthUser = currentUser()) {
  assertPermission(user, 'leads.read');
  const page = parsePage(raw, LEAD_SORT, 'created_at');
  const access = resolveCrmAccess(user);
  if (access.kind === 'none') return pageResult([], 0, page);
  const af = crmAccessSql(access, 'l.assigned_user_id', 1);
  const clauses = [af.sql];
  if (raw.includeArchived !== '1' && raw.includeArchived !== true) {
    clauses.push('l.archived_at is null');
  }
  const params: unknown[] = [...af.params];
  let i = af.next;
  if (raw.status) {
    clauses.push(`l.status = $${i}`);
    params.push(String(raw.status));
    i += 1;
  }
  if (raw.customerId) {
    clauses.push(`l.customer_id::text = $${i}`);
    params.push(String(raw.customerId));
    i += 1;
  }
  if (raw.campaignId) {
    clauses.push(`l.campaign_id::text = $${i}`);
    params.push(String(raw.campaignId));
    i += 1;
  }
  if (raw.source) {
    clauses.push(`l.source = $${i}`);
    params.push(String(raw.source));
    i += 1;
  }
  if (raw.assignedUserId) {
    clauses.push(`l.assigned_user_id::text = $${i}`);
    params.push(String(raw.assignedUserId));
    i += 1;
  }
  if (raw.convertedFrom) {
    clauses.push(`l.converted_at >= $${i}::timestamptz`);
    params.push(String(raw.convertedFrom));
    i += 1;
  }
  if (raw.convertedTo) {
    clauses.push(`l.converted_at < $${i}::timestamptz`);
    params.push(String(raw.convertedTo));
    i += 1;
  }
  if (raw.lost === '1' || raw.lost === true) clauses.push(`l.status = 'lost'`);
  if (raw.followUpStatus === 'overdue') {
    clauses.push(`exists (select 1 from public.lead_follow_ups f where f.lead_id = l.id and f.status = 'scheduled' and f.follow_date < current_date)`);
  } else if (raw.followUpStatus === 'scheduled') {
    clauses.push(`exists (select 1 from public.lead_follow_ups f where f.lead_id = l.id and f.status = 'scheduled' and f.follow_date >= current_date)`);
  }
  if (raw.unitType) {
    clauses.push(`exists (select 1 from public.units u where u.id = l.unit_id and u.unit_type = $${i})`);
    params.push(String(raw.unitType));
    i += 1;
  }
  if (raw.location) {
    clauses.push(`(l.ar_loc ilike $${i} or l.en_loc ilike $${i})`);
    params.push(`%${String(raw.location)}%`);
    i += 1;
  }
  if (raw.areaMin) {
    clauses.push(`l.area >= $${i}`);
    params.push(String(raw.areaMin));
    i += 1;
  }
  if (raw.areaMax) {
    clauses.push(`l.area <= $${i}`);
    params.push(String(raw.areaMax));
    i += 1;
  }
  if (raw.finishingStatus) {
    clauses.push(`(l.ar_finish = $${i} or l.en_finish = $${i})`);
    params.push(String(raw.finishingStatus));
    i += 1;
  }
  if (page.q) {
    clauses.push(
      `(l.code ilike $${i} or l.ar_name ilike $${i} or l.en_name ilike $${i} or l.phone ilike $${i} or l.phone_normalized ilike $${i})`
    );
    params.push(`%${page.q}%`);
    i += 1;
  }
  const where = clauses.join(' and ');
  const total = await query<{ n: string }>(`select count(*)::text as n from public.leads l where ${where}`, params);
  const sort = LEAD_SORT.includes(page.sort) ? page.sort : 'created_at';
  const rows = await query(
    `select l.id::text, l.code, l.ar_name, l.en_name, l.phone, l.phone_normalized, l.ar_loc, l.en_loc,
            l.area::text, l.ar_finish, l.en_finish, l.ar_emp, l.en_emp, l.status, ${NEXT_FOLLOW_UP_SQL} as follow_up,
            l.customer_id::text, l.unit_id::text, l.campaign_id::text, l.assigned_user_id::text,
            l.source, l.lost_reason, l.converted_at::text, l.converted_project_id::text,
            l.preliminary_project_id::text, l.archived_at::text, l.created_at::text,
            c.code as customer_code, pre.code as preliminary_project_code, conv.code as converted_project_code
     from public.leads l
     left join public.customers c on c.id = l.customer_id
     left join public.projects pre on pre.id = l.preliminary_project_id
     left join public.projects conv on conv.id = l.converted_project_id
     where ${where}
     order by l.${sort} ${page.dir}
     limit $${i} offset $${i + 1}`,
    [...params, page.limit, page.offset]
  );
  return pageResult(rows.rows, Number(total.rows[0]?.n || 0), page);
}

export async function getLead(id: string, user: AuthUser = currentUser()) {
  assertPermission(user, 'leads.read');
  const access = resolveCrmAccess(user);
  if (access.kind === 'none') throw forbidden('Forbidden');
  const af = crmAccessSql(access, 'l.assigned_user_id', 2);
  const row = await query(
    `select l.id::text, l.code, l.ar_name, l.en_name, l.phone, l.phone_normalized, l.ar_loc, l.en_loc,
            l.area::text, l.ar_finish, l.en_finish, l.ar_emp, l.en_emp, l.status, ${NEXT_FOLLOW_UP_SQL} as follow_up,
            l.customer_id::text, l.unit_id::text, l.campaign_id::text, l.assigned_user_id::text,
            l.source, l.lost_reason, l.converted_at::text, l.converted_project_id::text,
            l.preliminary_project_id::text, l.archived_at::text, l.created_at::text,
            c.code as customer_code, pre.code as preliminary_project_code, conv.code as converted_project_code
     from public.leads l
     left join public.customers c on c.id = l.customer_id
     left join public.projects pre on pre.id = l.preliminary_project_id
     left join public.projects conv on conv.id = l.converted_project_id
     where (l.id::text = $1 or l.code = $1) and ${af.sql}`,
    [id, ...af.params]
  );
  if (!row.rows[0]) {
    const exists = await query(`select 1 from public.leads where id::text = $1 or code = $1`, [id]);
    if (exists.rowCount) throw forbidden('Forbidden');
    throw notFound('Lead', id);
  }
  const history = await query(
    `select id::text, old_status, new_status, reason, occurred_at::text
     from public.lead_status_history where lead_id = $1::bigint order by occurred_at`,
    [row.rows[0].id]
  );
  const followUps = await query(
    `select id::text, code, follow_date::text, status, ar_note, en_note, completed_at::text, cancelled_at::text, cancelled_reason
     from public.lead_follow_ups where lead_id = $1::bigint order by follow_date`,
    [row.rows[0].id]
  );
  return {
    ...row.rows[0],
    history: history.rows,
    followUps: followUps.rows.map((item) => ({
      ...item,
      state: followUpState(item.status as string, item.follow_date as string),
    })),
  };
}

export async function createLead(
  input: {
    customerId?: string;
    fullName?: string;
    phone?: string;
    acknowledgeDuplicates?: boolean;
    arLoc: string;
    enLoc: string;
    area: number | string;
    arFinish: string;
    enFinish: string;
    assignedUserId?: string | null;
    campaignId?: string | null;
    source?: string | null;
    unitId?: string | null;
    followUp?: string;
    notes?: string;
  },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'leads.create');
  const assignedUserId = input.assignedUserId || user.id;
  let customerId = input.customerId || null;
  if (!customerId) {
    if (!input.fullName || !input.phone) throw badRequest('Customer or name and phone are required');
    const { createCustomer } = await import('./crm.js');
    const created = await createCustomer(
      {
        fullName: input.fullName,
        phone: input.phone,
        source: input.source,
        assignedUserId,
        acknowledgeDuplicates: input.acknowledgeDuplicates,
      },
      user
    );
    customerId = created.id;
  }
  return withTransaction(async (client) => {
    await assertAssignedVisible(client, user, assignedUserId);
    const customer = await client.query<{ id: string; assigned_user_id: string | null; full_name: string; phone: string }>(
      `select id::text, assigned_user_id::text, full_name, phone from public.customers where id::text = $1 or code = $1`,
      [customerId]
    );
    if (!customer.rows[0]) throw notFound('Customer', customerId || '');
    await assertAssignedVisible(client, user, customer.rows[0].assigned_user_id);
    customerId = customer.rows[0].id;
    const source = await resolveLookupCode(client, 'acquisition_source', input.source, input.source || undefined, input.source || undefined);
    if (source === 'campaign') {
      if (!input.campaignId) throw badRequest('Advertising campaign is required when the acquisition source is a campaign');
      await assertEligibleCampaign(client, input.campaignId, user);
    }
    if (input.unitId) {
      const unit = await client.query(`select 1 from public.units where id = $1::uuid and customer_id = $2::uuid and archived_at is null`, [
        input.unitId,
        customerId,
      ]);
      if (!unit.rowCount) throw badRequest('Unit does not belong to the selected customer');
    }
    const finishing = await resolveLookupCode(client, 'finishing_condition', input.arFinish, input.arFinish, input.enFinish);
    const code = await nextCode(client, 'leads');
    const phone = customer.rows[0].phone;
    const inserted = await client.query(
      `insert into public.leads (
         code, ar_name, en_name, phone, phone_normalized, ar_loc, en_loc, area, ar_finish, en_finish,
         ar_emp, en_emp, status, follow_up, customer_id, unit_id, campaign_id, assigned_user_id,
         created_by_user_id, source
       ) values ($1,$2,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,'new',$11,$12::uuid,$13::uuid,$14::uuid,$15::uuid,$16::uuid,$17)
       returning id::text, code`,
      [
        code,
        customer.rows[0].full_name,
        phone,
        normalizePhone(phone),
        input.arLoc.trim(),
        input.enLoc.trim(),
        String(input.area),
        finishing || input.arFinish,
        input.enFinish,
        user.arName || user.enName,
        input.followUp || new Date().toISOString().slice(0, 10),
        customerId,
        input.unitId || null,
        input.campaignId || null,
        assignedUserId,
        user.id,
        source,
      ]
    );
    await writeLeadHistory(client, inserted.rows[0].id, inserted.rows[0].code, null, 'new', user.id, 'created');
    if (input.followUp) {
      await insertScheduledFollowUp(client, {
        leadId: inserted.rows[0].id,
        date: input.followUp,
        note: input.notes?.trim() || 'متابعة أولى',
        assignedUserId,
        user,
      });
    }
    if (input.notes) {
      await client.query(
        `insert into public.customer_interactions (customer_id, lead_code, actor_user_id, channel, notes)
         values ($1::uuid,$2,$3,'note',$4)`,
        [customerId, inserted.rows[0].code, user.id, input.notes]
      );
    }
    await notify(
      client,
      'sales',
      `تم تسجيل استفسار ${inserted.rows[0].code}`,
      `Inquiry recorded ${inserted.rows[0].code}`
    );
    await writeAudit({
      actorUserId: user.id,
      action: 'leads.create',
      module: 'leads',
      entityType: 'leads',
      entityId: inserted.rows[0].id,
      redactedChanges: { campaignId: input.campaignId || null },
    });
    noteCommittedSync({ assigneeUserId: assignedUserId, resourceId: inserted.rows[0].id });
    return inserted.rows[0].code;
  }).then((code) => getLead(code, user));
}

export async function updateLeadStage(
  id: string,
  input: { status: string; lostReason?: string },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'leads.update');
  if (!PIPELINE.includes(input.status as (typeof PIPELINE)[number])) throw badRequest('Invalid lead status');
  if (input.status === 'contracted') {
    throw badRequest('Use confirm-contract for commercial conversion');
  }
  return withTransaction(async (client) => {
    const lead = await client.query<{
      id: string;
      code: string;
      status: string;
      assigned_user_id: string | null;
      customer_id: string | null;
    }>(
      `select id::text, code, status, assigned_user_id::text, customer_id::text
       from public.leads where id::text = $1 or code = $1 for update`,
      [id]
    );
    const row = lead.rows[0];
    if (!row) throw notFound('Lead', id);
    await assertAssignedVisible(client, user, row.assigned_user_id);
    if (row.status === 'contracted' && input.status !== 'contracted') {
      throw badRequest('Contracted leads cannot be moved except through historical reopen of a new inquiry');
    }
    await client.query(
      `update public.leads set status = $2, lost_reason = $3, updated_at = now() where id = $1::bigint`,
      [row.id, input.status, input.status === 'lost' ? input.lostReason || null : null]
    );
    await writeLeadHistory(client, row.id, row.code, row.status, input.status, user.id, input.lostReason);
    if (input.status === 'lost' && row.customer_id) {
      const contracts = await client.query<{ n: string }>(
        `select count(*)::text as n from public.lead_conversion_events where customer_id = $1::uuid`,
        [row.customer_id]
      );
      if (Number(contracts.rows[0]?.n || 0) === 0) {
        const current = await client.query<{ status: string }>(
          `select status from public.customers where id = $1::uuid for update`,
          [row.customer_id]
        );
        if (current.rows[0]?.status === 'potential') {
          await client.query(`update public.customers set status = 'not_converted', updated_at = now() where id = $1::uuid`, [
            row.customer_id,
          ]);
          await client.query(
            `insert into public.customer_status_history (customer_id, lead_id, old_status, new_status, changed_by_user_id, reason)
             values ($1::uuid,$2::bigint,$3,'not_converted',$4,'lost inquiry')`,
            [row.customer_id, row.id, current.rows[0].status, user.id]
          );
        }
      }
    }
    await writeAudit({
      actorUserId: user.id,
      action: 'leads.update',
      module: 'leads',
      entityType: 'leads',
      entityId: row.id,
      redactedChanges: { status: input.status },
    });
    return row.code;
  }).then((code) => getLead(code, user));
}

export async function reopenLead(id: string, user: AuthUser = currentUser()) {
  return updateLeadStage(id, { status: 'new' }, user);
}

export async function updateLead(
  id: string,
  input: {
    arLoc?: string;
    enLoc?: string;
    area?: number | string;
    arFinish?: string;
    enFinish?: string;
    assignedUserId?: string | null;
    campaignId?: string | null;
    source?: string | null;
    unitId?: string | null;
    followUp?: string;
    notes?: string;
  },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'leads.update');
  return withTransaction(async (client) => {
    const lead = await client.query<{
      id: string;
      code: string;
      status: string;
      assigned_user_id: string | null;
      customer_id: string | null;
      archived_at: string | null;
    }>(
      `select id::text, code, status, assigned_user_id::text, customer_id::text, archived_at::text
       from public.leads where id::text = $1 or code = $1 for update`,
      [id]
    );
    const row = lead.rows[0];
    if (!row) throw notFound('Lead', id);
    await assertAssignedVisible(client, user, row.assigned_user_id);
    if (row.archived_at) throw badRequest('Lead is archived');
    const nextAssigned = input.assignedUserId === undefined ? row.assigned_user_id : input.assignedUserId;
    if (nextAssigned) await assertAssignedVisible(client, user, nextAssigned);
    const source =
      input.source === undefined
        ? undefined
        : await resolveLookupCode(client, 'acquisition_source', input.source, input.source || undefined, input.source || undefined);
    const finishing =
      input.arFinish === undefined && input.enFinish === undefined
        ? undefined
        : await resolveLookupCode(
            client,
            'finishing_condition',
            input.arFinish || input.enFinish,
            input.arFinish || undefined,
            input.enFinish || undefined
          );
    await client.query(
      `update public.leads set
         ar_loc = coalesce($2, ar_loc),
         en_loc = coalesce($3, en_loc),
         area = coalesce($4::numeric, area),
         ar_finish = coalesce($5, ar_finish),
         en_finish = coalesce($6, en_finish),
         assigned_user_id = case when $7 then $8::uuid else assigned_user_id end,
         campaign_id = case when $9 then $10::uuid else campaign_id end,
         source = coalesce($11, source),
         unit_id = case when $12 then $13::uuid else unit_id end,
         follow_up = coalesce($14::date, follow_up),
         updated_at = now()
       where id = $1::bigint`,
      [
        row.id,
        input.arLoc?.trim() ?? null,
        input.enLoc?.trim() ?? null,
        input.area == null || input.area === '' ? null : String(input.area),
        finishing || input.arFinish?.trim() || null,
        input.enFinish?.trim() ?? finishing ?? null,
        input.assignedUserId !== undefined,
        nextAssigned,
        input.campaignId !== undefined,
        input.campaignId,
        source ?? null,
        input.unitId !== undefined,
        input.unitId,
        input.followUp || null,
      ]
    );
    if (input.followUp) {
      await syncNextFollowUp(client, { id: row.id, assigned_user_id: nextAssigned }, input.followUp, user, input.notes);
    }
    if (input.notes && row.customer_id) {
      await client.query(
        `insert into public.customer_interactions (customer_id, lead_code, actor_user_id, channel, notes)
         values ($1::uuid,$2,$3,'note',$4)`,
        [row.customer_id, row.code, user.id, input.notes]
      );
    }
    await writeAudit({
      actorUserId: user.id,
      action: 'leads.update',
      module: 'leads',
      entityType: 'leads',
      entityId: row.id,
    });
    noteCommittedSync({ assigneeUserId: nextAssigned, resourceId: row.id });
    return row.code;
  }).then((code) => getLead(code, user));
}

export async function archiveLead(id: string, user: AuthUser = currentUser()): Promise<{ ok: true }> {
  assertPermission(user, 'leads.archive');
  await withTransaction(async (client) => {
    const lead = await client.query<{ id: string; assigned_user_id: string | null; archived_at: string | null }>(
      `select id::text, assigned_user_id::text, archived_at::text
       from public.leads where id::text = $1 or code = $1 for update`,
      [id]
    );
    const row = lead.rows[0];
    if (!row) throw notFound('Lead', id);
    await assertAssignedVisible(client, user, row.assigned_user_id);
    if (!row.archived_at) {
      await client.query(`update public.leads set archived_at = now(), updated_at = now() where id = $1::bigint`, [row.id]);
    }
    await writeAudit({
      actorUserId: user.id,
      action: 'leads.archive',
      module: 'leads',
      entityType: 'leads',
      entityId: row.id,
    });
    noteCommittedSync({ assigneeUserId: row.assigned_user_id, resourceId: row.id });
  });
  return { ok: true };
}

export async function scheduleFollowUp(
  id: string,
  input: { date: string; note: string; time?: string; channel?: string; assignedUserId?: string },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'leads.follow_up');
  return withTransaction(async (client) => {
    const lead = await client.query<{ id: string; code: string; assigned_user_id: string | null; customer_id: string | null }>(
      `select id::text, code, assigned_user_id::text, customer_id::text from public.leads where id::text = $1 or code = $1 for update`,
      [id]
    );
    const row = lead.rows[0];
    if (!row) throw notFound('Lead', id);
    await assertAssignedVisible(client, user, row.assigned_user_id);
    const insertedId = await insertScheduledFollowUp(client, {
      leadId: row.id,
      date: input.date,
      note: input.note,
      time: input.time,
      channel: input.channel,
      assignedUserId: input.assignedUserId || row.assigned_user_id,
      user,
    });
    if (row.customer_id) {
      await client.query(
        `insert into public.customer_interactions (customer_id, lead_code, actor_user_id, channel, notes, next_followup_at)
         values ($1::uuid,$2,$3,'follow_up',$4,$5::date)`,
        [row.customer_id, row.code, user.id, input.note.trim(), input.date]
      );
    }
    await notify(client, 'sales', `متابعة مجدولة ${row.code}`, `Follow-up scheduled ${row.code}`);
    await writeAudit({
      actorUserId: user.id,
      action: 'leads.follow_up',
      module: 'leads',
      entityType: 'lead_follow_ups',
      entityId: insertedId,
    });
    return row.code;
  }).then((code) => getLead(code, user));
}

export async function completeFollowUp(followUpId: string, user: AuthUser = currentUser()) {
  assertPermission(user, 'leads.follow_up');
  return withTransaction(async (client) => {
    const item = await loadFollowUpForUpdate(client, followUpId, user);
    await client.query(
      `update public.lead_follow_ups set status = 'completed', completed_at = now() where id = $1::bigint`,
      [item.id]
    );
    await client.query(
      `insert into public.lead_follow_up_events (follow_up_id, lead_id, actor_user_id, event_type, old_status, new_status, old_scheduled_for)
       values ($1::bigint,$2::bigint,$3,'completed',$4,'completed',$5)`,
      [item.id, item.lead_id, user.id, item.status, item.follow_date]
    );
    return item.lead_code;
  }).then((code) => getLead(code, user));
}

export async function cancelFollowUp(followUpId: string, reason: string, user: AuthUser = currentUser()) {
  assertPermission(user, 'leads.follow_up');
  return withTransaction(async (client) => {
    const item = await loadFollowUpForUpdate(client, followUpId, user);
    await client.query(
      `update public.lead_follow_ups set status = 'cancelled', cancelled_at = now(), cancelled_reason = $2 where id = $1::bigint`,
      [item.id, reason]
    );
    await client.query(
      `insert into public.lead_follow_up_events (follow_up_id, lead_id, actor_user_id, event_type, old_status, new_status, notes)
       values ($1::bigint,$2::bigint,$3,'cancelled',$4,'cancelled',$5)`,
      [item.id, item.lead_id, user.id, item.status, reason]
    );
    return item.lead_code;
  }).then((code) => getLead(code, user));
}

export async function rescheduleFollowUp(
  followUpId: string,
  input: { date: string; note?: string },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'leads.follow_up');
  return withTransaction(async (client) => {
    const item = await loadFollowUpForUpdate(client, followUpId, user);
    if (item.status !== 'scheduled') throw badRequest('Only scheduled follow-ups can be rescheduled');
    const note = input.note?.trim() || null;
    await client.query(
      `update public.lead_follow_ups set
         follow_date = $2::date,
         ar_note = coalesce($3, ar_note),
         en_note = coalesce($3, en_note)
       where id = $1::bigint`,
      [item.id, input.date, note]
    );
    await client.query(`update public.leads set follow_up = $2::date, updated_at = now() where id = $1::bigint`, [
      item.lead_id,
      input.date,
    ]);
    await client.query(
      `insert into public.lead_follow_up_events (follow_up_id, lead_id, actor_user_id, event_type, old_status, new_status, old_scheduled_for, new_scheduled_for, notes)
       values ($1::bigint,$2::bigint,$3,'rescheduled',$4,'scheduled',$5,$6,$7)`,
      [item.id, item.lead_id, user.id, item.status, item.follow_date, input.date, note]
    );
    await writeAudit({
      actorUserId: user.id,
      action: 'leads.follow_up',
      module: 'leads',
      entityType: 'lead_follow_ups',
      entityId: item.id,
      redactedChanges: { rescheduledTo: input.date },
    });
    return item.lead_code;
  }).then((code) => getLead(code, user));
}

export async function listFollowUps(raw: Record<string, unknown> = {}, user: AuthUser = currentUser()) {
  assertPermission(user, 'leads.follow_up');
  const page = parsePage(raw, ['follow_date', 'created_at'], 'follow_date');
  const access = resolveCrmAccess(user);
  if (access.kind === 'none') return pageResult([], 0, page);
  const af = crmAccessSql(access, 'l.assigned_user_id', 1);
  const followClauses = [af.sql];
  const leadClauses = [
    af.sql,
    'l.archived_at is null',
    'l.follow_up is not null',
    `not exists (select 1 from public.lead_follow_ups fx where fx.lead_id = l.id and fx.status = 'scheduled')`,
  ];
  const params: unknown[] = [...af.params];
  let i = af.next;
  const status = raw.status ? String(raw.status) : '';
  const includeLeadDates = !status || status === 'today' || status === 'upcoming' || status === 'overdue' || status === 'scheduled';
  if (status === 'overdue') {
    followClauses.push(`f.status = 'scheduled' and f.follow_date < current_date`);
    leadClauses.push(`l.follow_up < current_date`);
  } else if (status === 'today') {
    followClauses.push(`f.status = 'scheduled' and f.follow_date = current_date`);
    leadClauses.push(`l.follow_up = current_date`);
  } else if (status === 'upcoming') {
    followClauses.push(`f.status = 'scheduled' and f.follow_date > current_date`);
    leadClauses.push(`l.follow_up > current_date`);
  } else if (status === 'scheduled') {
    followClauses.push(`f.status = 'scheduled'`);
  } else if (status) {
    followClauses.push(`f.status = $${i}`);
    params.push(status);
    i += 1;
  }
  if (raw.customerId) {
    followClauses.push(`l.customer_id::text = $${i}`);
    leadClauses.push(`l.customer_id::text = $${i}`);
    params.push(String(raw.customerId));
    i += 1;
  }
  if (raw.leadId) {
    followClauses.push(`(l.id::text = $${i} or l.code = $${i})`);
    leadClauses.push(`(l.id::text = $${i} or l.code = $${i})`);
    params.push(String(raw.leadId));
    i += 1;
  }
  if (raw.from) {
    followClauses.push(`f.follow_date >= $${i}::date`);
    leadClauses.push(`l.follow_up >= $${i}::date`);
    params.push(String(raw.from));
    i += 1;
  }
  if (raw.to) {
    followClauses.push(`f.follow_date <= $${i}::date`);
    leadClauses.push(`l.follow_up <= $${i}::date`);
    params.push(String(raw.to));
    i += 1;
  }
  const followWhere = followClauses.join(' and ');
  const leadWhere = leadClauses.join(' and ');
  const followSelect = `select ${FOLLOW_UP_LIST_SELECT}
     from public.lead_follow_ups f
     join public.leads l on l.id = f.lead_id
     left join public.customers c on c.id = l.customer_id
     left join public.users au on au.id = coalesce(f.assigned_user_id, l.assigned_user_id)
     where ${followWhere}`;
  const leadSelect = `select concat('lead:', l.id::text) as id, l.code, l.follow_up::text as follow_date, null::text as follow_time,
            'call'::text as channel, 'scheduled'::text as status, ''::text as ar_note, ''::text as en_note,
            l.code as lead_code, l.ar_name, l.en_name, l.customer_id::text, c.full_name as customer_name, c.code as customer_code,
            au.ar_name as assigned_ar, au.en_name as assigned_en
     from public.leads l
     left join public.customers c on c.id = l.customer_id
     left join public.users au on au.id = l.assigned_user_id
     where ${leadWhere}`;
  const itemsSql = includeLeadDates ? `${followSelect} union all ${leadSelect}` : followSelect;
  const total = await query<{ n: string }>(`select count(*)::text as n from (${itemsSql}) items`, params);
  const rows = await query(
    `select * from (${itemsSql}) items
     order by follow_date ${page.dir}
     limit $${i} offset $${i + 1}`,
    [...params, page.limit, page.offset]
  );
  return pageResult(
    rows.rows.map((item) => ({
      ...item,
      state: followUpState(item.status as string, item.follow_date as string),
    })),
    Number(total.rows[0]?.n || 0),
    page
  );
}

export async function addInteraction(
  input: { customerId: string; leadCode?: string; channel: string; notes: string },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'interactions.create');
  return withTransaction(async (client) => {
    const customer = await client.query<{ id: string; assigned_user_id: string | null }>(
      `select id::text, assigned_user_id::text from public.customers where id::text = $1 or code = $1`,
      [input.customerId]
    );
    const row = customer.rows[0];
    if (!row) throw notFound('Customer', input.customerId);
    await assertAssignedVisible(client, user, row.assigned_user_id);
    const inserted = await client.query(
      `insert into public.customer_interactions (customer_id, lead_code, actor_user_id, channel, notes)
       values ($1::uuid,$2,$3,$4,$5)
       returning id::text, channel, notes, occurred_at::text`,
      [row.id, input.leadCode || null, user.id, input.channel, input.notes]
    );
    await writeAudit({
      actorUserId: user.id,
      action: 'interactions.create',
      module: 'interactions',
      entityType: 'customer_interactions',
      entityId: inserted.rows[0].id,
    });
    return inserted.rows[0];
  });
}

export async function listInteractions(customerId: string, user: AuthUser = currentUser()) {
  assertPermission(user, 'interactions.read');
  const customer = await query<{ id: string; assigned_user_id: string | null }>(
    `select id::text, assigned_user_id::text from public.customers where id::text = $1 or code = $1`,
    [customerId]
  );
  const row = customer.rows[0];
  if (!row) throw notFound('Customer', customerId);
  await withTransaction(async (client) => assertAssignedVisible(client, user, row.assigned_user_id));
  const rows = await query(
    `select id::text, lead_code, channel, notes, occurred_at::text, next_followup_at::text
     from public.customer_interactions where customer_id = $1::uuid order by occurred_at desc`,
    [row.id]
  );
  return rows.rows;
}

const ASSIGNEE_PURPOSE_PERMISSIONS: Record<string, string[]> = {
  sales: ['leads.create', 'leads.update', 'leads.follow_up'],
  project_manager: ['projects.create', 'projects.update'],
  campaign_manager: ['advertising.manage', 'advertising.read'],
  site_engineer: ['projects.read', 'qc.inspect'],
  technical_engineer: ['technical_office.read', 'drawings.upload', 'surveys.schedule'],
};

export async function listAssignees(raw: Record<string, unknown> = {}, user: AuthUser = currentUser()) {
  const purpose = String(raw.purpose || 'sales');
  const needed = ASSIGNEE_PURPOSE_PERMISSIONS[purpose] || ASSIGNEE_PURPOSE_PERMISSIONS.sales;
  if (purpose === 'project_manager') {
    if (!hasPermission(user, 'projects.create') && !hasPermission(user, 'leads.update')) {
      throw forbidden('Forbidden');
    }
  } else if (purpose === 'campaign_manager') {
    if (!hasPermission(user, 'advertising.manage') && !hasPermission(user, 'advertising.read')) {
      throw forbidden('Forbidden');
    }
  } else if (purpose === 'site_engineer') {
    if (!hasPermission(user, 'projects.read') && !hasPermission(user, 'qc.inspect')) {
      throw forbidden('Forbidden');
    }
  } else if (purpose === 'technical_engineer') {
    if (!hasPermission(user, 'technical_office.read') && !hasPermission(user, 'surveys.schedule')) {
      throw forbidden('Forbidden');
    }
  } else {
    assertPermission(user, 'leads.update');
  }
  const access = resolveCrmAccess(user);
  if (access.kind === 'none') {
    return { items: [] as Array<Record<string, string | null>> };
  }
  const page = parsePage(raw, ['en_name', 'ar_name'], 'en_name');
  const clauses = [
    `u.is_active = true`,
    `u.is_root = false`,
    `u.is_synthetic = false`,
    `exists (
       select 1
       from public.permissions p
       where p.code = any($1::text[])
         and not exists (
           select 1 from public.user_permissions up
           where up.user_id = u.id and up.permission_id = p.id and up.effect = 'deny'
         )
         and (
           exists (
             select 1 from public.user_permissions up
             where up.user_id = u.id and up.permission_id = p.id and up.effect = 'grant'
           )
           or exists (
             select 1 from public.user_roles ur
             join public.role_permissions rp on rp.role_id = ur.role_id
             where ur.user_id = u.id and rp.permission_id = p.id
           )
         )
     )`,
  ];
  const params: unknown[] = [needed];
  let i = 2;
  if (access.kind === 'filter') {
    const parts: string[] = [];
    if (access.assignedUserIds.length) {
      parts.push(`u.id = $${i}::uuid`);
      params.push(access.assignedUserIds[0]);
      i += 1;
    }
    if (access.departmentIds.length) {
      parts.push(`u.department_id = any($${i}::uuid[])`);
      params.push(access.departmentIds);
      i += 1;
    }
    clauses.push(parts.length ? `(${parts.join(' or ')})` : 'false');
  }
  if (page.q) {
    clauses.push(`(u.ar_name ilike $${i} or u.en_name ilike $${i} or u.username ilike $${i})`);
    params.push(`%${page.q}%`);
    i += 1;
  }
  const sort = ['en_name', 'ar_name'].includes(page.sort) ? page.sort : 'en_name';
  const rows = await query<{
    id: string;
    ar_name: string;
    en_name: string;
    dept_ar: string | null;
    dept_en: string | null;
    role_ar: string | null;
    role_en: string | null;
  }>(
    `select u.id::text, u.ar_name, u.en_name,
            d.ar_name as dept_ar, d.en_name as dept_en,
            (
              select r.ar_name from public.user_roles ur
              join public.roles r on r.id = ur.role_id
              where ur.user_id = u.id
              order by r.code
              limit 1
            ) as role_ar,
            (
              select r.en_name from public.user_roles ur
              join public.roles r on r.id = ur.role_id
              where ur.user_id = u.id
              order by r.code
              limit 1
            ) as role_en
     from public.users u
     left join public.departments d on d.id = u.department_id
     where ${clauses.join(' and ')}
     order by u.${sort} ${page.dir}
     limit $${i} offset $${i + 1}`,
    [...params, page.limit, page.offset]
  );
  return {
    items: rows.rows.map((row) => ({
      id: row.id,
      arName: row.ar_name,
      enName: row.en_name,
      departmentAr: row.dept_ar,
      departmentEn: row.dept_en,
      roleAr: row.role_ar,
      roleEn: row.role_en,
    })),
  };
}

export async function initializeProject(
  leadId: string,
  input: { managerUserId: string },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'projects.create');
  if (!input.managerUserId) throw badRequest('managerUserId is required');
  return withTransaction(async (client) => {
    const lead = await client.query<{
      id: string;
      code: string;
      status: string;
      assigned_user_id: string | null;
      customer_id: string | null;
      unit_id: string | null;
      ar_name: string;
      en_name: string;
      ar_loc: string;
      en_loc: string;
      ar_finish: string;
      en_finish: string;
      preliminary_project_id: string | null;
      converted_project_id: string | null;
    }>(
      `select id::text, code, status, assigned_user_id::text, customer_id::text, unit_id::text,
              ar_name, en_name, ar_loc, en_loc, ar_finish, en_finish,
              preliminary_project_id::text, converted_project_id::text
       from public.leads where id::text = $1 or code = $1 for update`,
      [leadId]
    );
    const row = lead.rows[0];
    if (!row) throw notFound('Lead', leadId);
    await assertAssignedVisible(client, user, row.assigned_user_id);
    const existingId = row.preliminary_project_id || row.converted_project_id;
    if (existingId) {
      const existing = await client.query(`select * from public.projects where id = $1::bigint`, [existingId]);
      return { project: existing.rows[0], reused: true };
    }
    const manager = await loadActiveUser(client, input.managerUserId);
    const code = await nextCode(client, 'projects');
    const inserted = await client.query(
      `insert into public.projects (
         code, ar_name, en_name, ar_client, en_client, ar_pm, en_pm,
         contract, cost, profit, completion, status, deadline,
         unit_id, lead_id, customer_id, manager_user_id, commercial_status
       ) values ($1,$2,$3,$4,$5,$6,$7,null,null,null,0,'onTrack',null,$8::uuid,$9::bigint,$10::uuid,$11::uuid,'preliminary')
       returning *`,
      [
        code,
        `${row.ar_loc} — ${row.ar_finish}`,
        `${row.en_loc} — ${row.en_finish}`,
        row.ar_name,
        row.en_name,
        manager.ar_name,
        manager.en_name,
        row.unit_id,
        row.id,
        row.customer_id,
        manager.id,
      ]
    );
    const pmRole = await client.query<{ id: string }>(`select id from public.roles where code = 'pm'`);
    if (!pmRole.rowCount) throw badRequest('Unknown role');
    await client.query(
      `insert into public.project_members (project_id, user_id, role_id)
       values ($1::bigint, $2::uuid, $3::uuid)
       on conflict (project_id, user_id, role_id) do nothing`,
      [inserted.rows[0].id, manager.id, pmRole.rows[0].id]
    );
    await client.query(`update public.leads set preliminary_project_id = $2::bigint, updated_at = now() where id = $1::bigint`, [
      row.id,
      inserted.rows[0].id,
    ]);
    await notify(
      client,
      'tech',
      `مشروع تمهيدي ${code} جاهز للمعاينة والرسومات`,
      `Preliminary project ${code} is ready for survey and drawings`
    );
    await writeAudit({
      actorUserId: user.id,
      action: 'leads.initialize_project',
      module: 'leads',
      entityType: 'projects',
      entityId: String(inserted.rows[0].id),
    });
    return { project: inserted.rows[0], reused: false };
  });
}

export async function confirmContract(leadId: string, user: AuthUser = currentUser()) {
  const { applyLeadCommercialConversion } = await import('./commercial-conversion.js');
  return applyLeadCommercialConversion({ leadId, user, source: 'crm_legacy' });
}

export async function requestSiteSurvey(
  leadId: string,
  input: { scheduledAt: string; notes?: string },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'leads.update');
  return withTransaction(async (client) => {
    const lead = await client.query<{
      id: string;
      code: string;
      assigned_user_id: string | null;
      preliminary_project_id: string | null;
      converted_project_id: string | null;
    }>(
      `select id::text, code, assigned_user_id::text, preliminary_project_id::text, converted_project_id::text
       from public.leads where id::text = $1 or code = $1 for update`,
      [leadId]
    );
    const row = lead.rows[0];
    if (!row) throw notFound('Lead', leadId);
    await assertAssignedVisible(client, user, row.assigned_user_id);
    const projectId = row.preliminary_project_id || row.converted_project_id;
    if (!projectId) throw badRequest('Initialize a preliminary project before scheduling a site survey');
    const code = await nextCode(client, 'site_surveys');
    const scheduledAt = datetimeLocalToIso(input.scheduledAt);
    const inserted = await client.query(
      `insert into public.site_surveys (code, project_id, engineer_user_id, scheduled_at, status, notes)
       values ($1,$2::bigint,$3::uuid,$4,'pending_approval',$5)
       returning id::text, code, scheduled_at::text, status`,
      [code, projectId, user.id, scheduledAt, input.notes || null]
    );
    await client.query(
      `insert into public.survey_schedule_history (survey_id, proposed_at, requested_by_user_id, request_source, status)
       values ($1::uuid, $2::timestamptz, $3::uuid, 'crm', 'pending')`,
      [inserted.rows[0].id, scheduledAt, user.id]
    );
    await notify(client, 'tech', `طلب معاينة موقع لـ ${row.code}`, `Site survey requested for ${row.code}`);
    await writeAudit({
      actorUserId: user.id,
      action: 'leads.site_survey',
      module: 'leads',
      entityType: 'site_surveys',
      entityId: inserted.rows[0].id,
    });
    return inserted.rows[0];
  });
}

export async function exportLeadsCsv(raw: Record<string, unknown>, user: AuthUser = currentUser()) {
  assertPermission(user, 'leads.export');
  const first = await listLeads({ ...raw, limit: 100, offset: 0 }, user);
  const items = [...first.items];
  let offset = items.length;
  while (offset < first.total) {
    const next = await listLeads({ ...raw, limit: 100, offset }, user);
    items.push(...next.items);
    offset += next.items.length;
    if (!next.items.length) break;
  }
  const header = ['code', 'name', 'phone', 'status', 'source', 'campaignId', 'convertedAt'];
  const lines = [header.join(',')];
  for (const item of items) {
    const row = item as Record<string, unknown>;
    lines.push(
      [row.code, row.ar_name || row.en_name, row.phone, row.status, row.source || '', row.campaign_id || '', row.converted_at || '']
        .map((value) => `"${String(value).replaceAll('"', '""')}"`)
        .join(',')
    );
  }
  return { csv: lines.join('\n'), filename: 'leads.csv' };
}

