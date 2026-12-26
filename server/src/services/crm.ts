import type pg from 'pg';
import { writeAudit } from '../auth/audit.js';
import { assertPermission, hasPermission } from '../auth/authorize.js';
import { currentUser } from '../auth/context.js';
import { assertAssignedVisible, crmAccessSql, resolveCrmAccess, type CrmAccess } from '../auth/crm-access.js';
import type { AuthUser } from '../auth/types.js';
import { query, withTransaction } from '../db.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';
import { parsePage, pageResult, type PageResult } from '../paging.js';
import { noteCommittedSync } from '../sync/context.js';
import { normalizePhone, uniqueNormalized } from '../phone.js';

type Client = pg.PoolClient;

export interface LookupRow {
  id: string;
  category: string;
  code: string;
  arName: string;
  enName: string;
  isActive: boolean;
  sortOrder: number;
}

export interface CustomerRow {
  id: string;
  code: string;
  fullName: string;
  phone: string;
  phoneNormalized: string;
  email: string | null;
  customerType: string | null;
  source: string | null;
  campaignId: string | null;
  campaignCode?: string | null;
  campaignName?: string | null;
  status: string;
  notes: string | null;
  assignedUserId: string | null;
  assignedArName?: string | null;
  assignedEnName?: string | null;
  firstConvertedAt: string | null;
  firstConversionLeadId: string | null;
  createdAt: string;
  unitCount?: number;
  leadCount?: number;
  latestFollowUp?: string | null;
  extraPhones: Array<{ id: string; phone: string; phoneNormalized: string; label: string | null }>;
}

const CUSTOMER_SORT = ['created_at', 'code', 'full_name', 'status'];

const CODE_TABLES: Record<string, string> = {
  customers: 'customers',
  campaigns: 'campaigns',
  units: 'units',
  site_surveys: 'site_surveys',
  boq_documents: 'boq_versions',
  pricing_requests: 'pricing_requests',
  customer_quotes: 'customer_quotes',
  contracts: 'contracts',
  contract_addenda: 'contract_addenda',
};

export async function nextCode(client: Client, entity: string): Promise<string> {
  const table = CODE_TABLES[entity];
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const result = await client.query<{ next_display_code: string }>(
      'select public.next_display_code($1) as next_display_code',
      [entity]
    );
    const code = result.rows[0]?.next_display_code;
    if (!code) throw badRequest(`Failed to generate code for ${entity}`);
    if (!table) return code;
    const taken = await client.query(`select 1 from public.${table} where code = $1 limit 1`, [code]);
    if (!taken.rowCount) return code;
    // #region agent log
    fetch('http://127.0.0.1:7650/ingest/4bc0c5b5-5232-48c5-98ce-575ac6ab2212',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'22622b'},body:JSON.stringify({sessionId:'22622b',hypothesisId:'B',location:'server/src/services/crm.ts:nextCode',message:'display code collision skipped',data:{entity,code,attempt},timestamp:Date.now(),runId:'e2e'})}).catch(()=>{});
    // #endregion
  }
  throw badRequest(`Failed to generate unique code for ${entity}`);
}

export async function lockPhones(client: Client, normalized: string[]): Promise<void> {
  for (const phone of uniqueNormalized(normalized.length ? normalized : [])) {
    await client.query('select pg_advisory_xact_lock(hashtext($1))', [`crm-phone:${phone}`]);
  }
}

export async function lockCustomers(client: Client, ids: string[]): Promise<void> {
  for (const id of [...ids].sort()) {
    await client.query('select pg_advisory_xact_lock(hashtext($1))', [`crm-customer:${id}`]);
  }
}

function accessSql(user: AuthUser, assignedExpr: string, start = 1) {
  return crmAccessSql(resolveCrmAccess(user), assignedExpr, start);
}

export async function listLookups(
  category?: string,
  user: AuthUser = currentUser()
): Promise<LookupRow[]> {
  assertPermission(user, 'customers.read');
  const params: unknown[] = [];
  const where = category ? (params.push(category), 'category = $1') : 'true';
  const rows = await query<{
    id: string;
    category: string;
    code: string;
    ar_name: string;
    en_name: string;
    is_active: boolean;
    sort_order: number;
  }>(
    `select id::text, category, code, ar_name, en_name, is_active, sort_order
     from public.crm_lookup_values where ${where} order by category, sort_order, code`,
    params
  );
  const items = rows.rows.map((row) => ({
    id: row.id,
    category: row.category,
    code: row.code,
    arName: row.ar_name,
    enName: row.en_name,
    isActive: row.is_active,
    sortOrder: row.sort_order,
  }));
  // #region agent log
  fetch('http://127.0.0.1:7650/ingest/4bc0c5b5-5232-48c5-98ce-575ac6ab2212',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'22622b'},body:JSON.stringify({sessionId:'22622b',hypothesisId:'A',location:'server/src/services/crm.ts:listLookups',message:'crm lookups listed',data:{count:items.length,hasClassification:items.some((row)=>row.category==='customer_classification'),categories:[...new Set(items.map((row)=>row.category))]},timestamp:Date.now(),runId:'e2e'})}).catch(()=>{});
  // #endregion
  return items;
}

export async function upsertLookup(
  input: { category: string; code: string; arName: string; enName: string; isActive?: boolean; sortOrder?: number },
  user: AuthUser = currentUser()
): Promise<LookupRow> {
  assertPermission(user, 'crm.lookups.manage');
  const category = input.category.trim();
  const code = input.code.trim().toLowerCase().replace(/\s+/g, '_');
  if (!category || !code) throw badRequest('Lookup category and code are required');
  const result = await query<{
    id: string;
    category: string;
    code: string;
    ar_name: string;
    en_name: string;
    is_active: boolean;
    sort_order: number;
  }>(
    `insert into public.crm_lookup_values (category, code, ar_name, en_name, is_active, sort_order)
     values ($1,$2,$3,$4,$5,$6)
     on conflict (category, code) do update set
       ar_name = excluded.ar_name,
       en_name = excluded.en_name,
       is_active = excluded.is_active,
       sort_order = excluded.sort_order,
       updated_at = now()
     returning id::text, category, code, ar_name, en_name, is_active, sort_order`,
    [
      category,
      code,
      input.arName.trim(),
      input.enName.trim(),
      input.isActive !== false,
      input.sortOrder ?? 100,
    ]
  );
  const row = result.rows[0];
  await writeAudit({
    actorUserId: user.id,
    action: 'crm.lookup.upsert',
    module: 'crm',
    entityType: 'crm_lookup_values',
    entityId: row.id,
    redactedChanges: { category, code },
  });
  return {
    id: row.id,
    category: row.category,
    code: row.code,
    arName: row.ar_name,
    enName: row.en_name,
    isActive: row.is_active,
    sortOrder: row.sort_order,
  };
}

export async function resolveLookupCode(
  client: Client,
  category: string,
  value: string | null | undefined,
  arName?: string,
  enName?: string
): Promise<string | null> {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const code = raw.toLowerCase().replace(/\s+/g, '_');
  const existing = await client.query<{ code: string; is_active: boolean }>(
    `select code, is_active from public.crm_lookup_values where category = $1 and code = $2`,
    [category, code]
  );
  if (existing.rows[0]) {
    if (!existing.rows[0].is_active) throw badRequest(`Inactive lookup: ${category}/${code}`);
    return existing.rows[0].code;
  }
  await client.query(
    `insert into public.crm_lookup_values (category, code, ar_name, en_name, sort_order)
     values ($1,$2,$3,$4,100)
     on conflict (category, code) do nothing`,
    [category, code, arName || raw, enName || raw]
  );
  return code;
}

async function findPhoneMatches(client: Client, normalized: string[], excludeId?: string) {
  return client.query<{
    id: string;
    code: string;
    full_name: string;
    phone: string;
    phone_normalized: string;
    email: string | null;
  }>(
    `select distinct c.id::text, c.code, c.full_name, c.phone, c.phone_normalized, c.email
     from public.customers c
     left join public.customer_phones p on p.customer_id = c.id
     where c.archived_at is null and c.merged_into_id is null
       and ($2::uuid is null or c.id <> $2::uuid)
       and (c.phone_normalized = any($1::text[]) or p.phone_normalized = any($1::text[]))
     order by c.code`,
    [normalized, excludeId || null]
  );
}

function mapCustomer(
  row: {
    id: string;
    code: string;
    full_name: string;
    phone: string;
    phone_normalized: string;
    email: string | null;
    customer_type: string | null;
    source: string | null;
    campaign_id?: string | null;
    campaign_code?: string | null;
    campaign_name?: string | null;
    status: string;
    notes: string | null;
    assigned_user_id: string | null;
    assigned_ar_name?: string | null;
    assigned_en_name?: string | null;
    first_converted_at: string | null;
    first_conversion_lead_id: string | null;
    created_at: string;
    unit_count?: string | number | null;
    lead_count?: string | number | null;
    latest_follow_up?: string | null;
  },
  extra: CustomerRow['extraPhones'] = []
): CustomerRow {
  return {
    id: row.id,
    code: row.code,
    fullName: row.full_name,
    phone: row.phone,
    phoneNormalized: row.phone_normalized,
    email: row.email,
    customerType: row.customer_type,
    source: row.source,
    campaignId: row.campaign_id ?? null,
    campaignCode: row.campaign_code ?? null,
    campaignName: row.campaign_name ?? null,
    status: row.status,
    notes: row.notes,
    assignedUserId: row.assigned_user_id,
    assignedArName: row.assigned_ar_name ?? null,
    assignedEnName: row.assigned_en_name ?? null,
    firstConvertedAt: row.first_converted_at,
    firstConversionLeadId: row.first_conversion_lead_id,
    createdAt: row.created_at,
    unitCount: row.unit_count != null ? Number(row.unit_count) : undefined,
    leadCount: row.lead_count != null ? Number(row.lead_count) : undefined,
    latestFollowUp: row.latest_follow_up ?? null,
    extraPhones: extra,
  };
}

export async function assertEligibleCampaign(
  client: Client,
  campaignId: string,
  user: AuthUser
): Promise<{ id: string; code: string; name: string }> {
  const access = resolveCrmAccess(user);
  if (access.kind === 'none') throw forbidden('Forbidden');
  const af = crmAccessSql(access, 'c.owner_user_id', 2);
  const row = await client.query<{ id: string; code: string; name: string; status: string; archived_at: string | null }>(
    `select c.id::text, c.code, c.name, c.status, c.archived_at::text
     from public.ad_campaigns c
     where c.id = $1::uuid and ${af.sql}`,
    [campaignId, ...af.params]
  );
  const campaign = row.rows[0];
  if (!campaign) throw badRequest('Advertising campaign is not available');
  if (campaign.archived_at) throw badRequest('Advertising campaign is archived');
  if (['cancelled', 'archived'].includes(campaign.status)) {
    throw badRequest('Advertising campaign is not eligible');
  }
  return campaign;
}

async function loadExtraPhones(customerIds: string[]) {
  if (!customerIds.length) return new Map<string, CustomerRow['extraPhones']>();
  const rows = await query<{
    id: string;
    customer_id: string;
    phone: string;
    phone_normalized: string;
    label: string | null;
  }>(
    `select id::text, customer_id::text, phone, phone_normalized, label
     from public.customer_phones where customer_id = any($1::uuid[])`,
    [customerIds]
  );
  const map = new Map<string, CustomerRow['extraPhones']>();
  for (const row of rows.rows) {
    const list = map.get(row.customer_id) || [];
    list.push({ id: row.id, phone: row.phone, phoneNormalized: row.phone_normalized, label: row.label });
    map.set(row.customer_id, list);
  }
  return map;
}

export async function detectDuplicates(
  input: { phones: string[]; email?: string | null; excludeId?: string },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'customers.read');
  const access = resolveCrmAccess(user);
  if (access.kind === 'none') throw forbidden('Forbidden');
  const normalized = uniqueNormalized(input.phones);
  const matches = await withTransaction(async (client) => {
    await lockPhones(client, normalized);
    return findPhoneMatches(client, normalized, input.excludeId);
  });
  let rows = matches.rows;
  if (input.email) {
    const emailHits = await query<{
      id: string;
      code: string;
      full_name: string;
      phone: string;
      phone_normalized: string;
      email: string | null;
    }>(
      `select id::text, code, full_name, phone, phone_normalized, email
       from public.customers
       where archived_at is null and merged_into_id is null
         and lower(email) = lower($1)
         and ($2::uuid is null or id <> $2::uuid)`,
      [input.email, input.excludeId || null]
    );
    const seen = new Set(rows.map((row) => row.id));
    for (const row of emailHits.rows) {
      if (!seen.has(row.id)) rows.push(row);
    }
  }
  const af = accessSql(user, 'c.assigned_user_id');
  if (access.kind !== 'all' && rows.length) {
    const visible = await query<{ id: string }>(
      `select c.id::text as id from public.customers c where c.id = any($1::uuid[]) and ${af.sql}`,
      [rows.map((row) => row.id), ...af.params]
    );
    const allow = new Set(visible.rows.map((row) => row.id));
    rows = rows.filter((row) => allow.has(row.id));
  }
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    fullName: row.full_name,
    phone: row.phone,
    phoneNormalized: row.phone_normalized,
    email: row.email,
  }));
}

function customerFilters(raw: Record<string, unknown>, access: ReturnType<typeof accessSql>, startQ: number) {
  const clauses: string[] = [`c.merged_into_id is null`, access.sql];
  const params: unknown[] = [...access.params];
  let i = startQ;
  if (raw.includeArchived !== '1' && raw.includeArchived !== true) {
    clauses.push('c.archived_at is null');
  }
  if (raw.status) {
    clauses.push(`c.status = $${i}`);
    params.push(String(raw.status));
    i += 1;
  }
  if (raw.customerType) {
    clauses.push(`c.customer_type = $${i}`);
    params.push(String(raw.customerType));
    i += 1;
  }
  if (raw.source) {
    clauses.push(`c.source = $${i}`);
    params.push(String(raw.source));
    i += 1;
  }
  if (raw.assignedUserId) {
    clauses.push(`c.assigned_user_id = $${i}::uuid`);
    params.push(String(raw.assignedUserId));
    i += 1;
  }
  if (raw.campaignId) {
    clauses.push(
      `(c.campaign_id = $${i}::uuid or exists (select 1 from public.leads l where l.customer_id = c.id and l.campaign_id = $${i}::uuid))`
    );
    params.push(String(raw.campaignId));
    i += 1;
  }
  if (raw.convertedFrom) {
    clauses.push(`c.first_converted_at >= $${i}::timestamptz`);
    params.push(String(raw.convertedFrom));
    i += 1;
  }
  if (raw.convertedTo) {
    clauses.push(`c.first_converted_at < $${i}::timestamptz`);
    params.push(String(raw.convertedTo));
    i += 1;
  }
  if (raw.unitType) {
    clauses.push(`exists (select 1 from public.units u where u.customer_id = c.id and u.archived_at is null and u.unit_type = $${i})`);
    params.push(String(raw.unitType));
    i += 1;
  }
  if (raw.location) {
    clauses.push(
      `exists (select 1 from public.units u where u.customer_id = c.id and u.archived_at is null and (u.area_name = $${i} or u.address ilike $${i + 1}))`
    );
    params.push(String(raw.location), `%${String(raw.location)}%`);
    i += 2;
  }
  if (raw.leadStatus) {
    clauses.push(`exists (select 1 from public.leads l where l.customer_id = c.id and l.status = $${i})`);
    params.push(String(raw.leadStatus));
    i += 1;
  }
  if (raw.createdFrom) {
    clauses.push(`c.created_at >= $${i}::timestamptz`);
    params.push(String(raw.createdFrom));
    i += 1;
  }
  if (raw.createdTo) {
    clauses.push(`c.created_at < $${i}::timestamptz`);
    params.push(String(raw.createdTo));
    i += 1;
  }
  if (raw.returning === '1' || raw.returning === true) {
    clauses.push(`c.first_converted_at is not null and (
      (select count(*) from public.lead_conversion_events e where e.customer_id = c.id) > 1
      or (select count(*) from public.leads l where l.customer_id = c.id) > 1
    )`);
  }
  if (raw.q) {
    clauses.push(
      `(c.full_name ilike $${i} or c.code ilike $${i} or c.phone ilike $${i} or c.phone_normalized ilike $${i}
        or exists (select 1 from public.customer_phones p where p.customer_id = c.id and (p.phone ilike $${i} or p.phone_normalized ilike $${i})))`
    );
    params.push(`%${String(raw.q).trim()}%`);
    i += 1;
  }
  return { sql: clauses.join(' and '), params, next: i };
}

export async function listCustomers(
  raw: Record<string, unknown> = {},
  user: AuthUser = currentUser()
): Promise<PageResult<CustomerRow>> {
  assertPermission(user, 'customers.read');
  const page = parsePage(raw, CUSTOMER_SORT, 'created_at');
  const access = resolveCrmAccess(user);
  if (access.kind === 'none') return pageResult([], 0, page);
  const af = crmAccessSql(access, 'c.assigned_user_id', 1);
  const filters = customerFilters({ ...raw, q: page.q }, af, af.next);
  const total = await query<{ n: string }>(
    `select count(*)::text as n from public.customers c where ${filters.sql}`,
    filters.params
  );
  const sort = CUSTOMER_SORT.includes(page.sort) ? page.sort : 'created_at';
  const rows = await query(
    `select c.id::text, c.code, c.full_name, c.phone, c.phone_normalized, c.email, c.customer_type, c.source,
            c.campaign_id::text, camp.code as campaign_code, camp.name as campaign_name,
            c.status, c.notes, c.assigned_user_id::text, au.ar_name as assigned_ar_name, au.en_name as assigned_en_name,
            c.first_converted_at::text, c.first_conversion_lead_id::text,
            c.created_at::text,
            (select count(*) from public.units u where u.customer_id = c.id and u.archived_at is null)::text as unit_count,
            (select count(*) from public.leads l where l.customer_id = c.id and l.archived_at is null)::text as lead_count,
            (select max(f.follow_date)::text from public.lead_follow_ups f join public.leads l on l.id = f.lead_id where l.customer_id = c.id) as latest_follow_up
     from public.customers c
     left join public.ad_campaigns camp on camp.id = c.campaign_id
     left join public.users au on au.id = c.assigned_user_id
     where ${filters.sql}
     order by c.${sort} ${page.dir}
     limit $${filters.next} offset $${filters.next + 1}`,
    [...filters.params, page.limit, page.offset]
  );
  const extras = await loadExtraPhones(rows.rows.map((row) => row.id as string));
  return pageResult(
    rows.rows.map((row) => mapCustomer(row as never, extras.get(row.id as string) || [])),
    Number(total.rows[0]?.n || 0),
    page
  );
}

export async function getCustomer(id: string, user: AuthUser = currentUser()): Promise<CustomerRow> {
  assertPermission(user, 'customers.read');
  const access = resolveCrmAccess(user);
  if (access.kind === 'none') throw forbidden('Forbidden');
  const af = crmAccessSql(access, 'c.assigned_user_id', 2);
  const row = await query(
    `select c.id::text, c.code, c.full_name, c.phone, c.phone_normalized, c.email, c.customer_type, c.source,
            c.campaign_id::text, camp.code as campaign_code, camp.name as campaign_name,
            c.status, c.notes, c.assigned_user_id::text, au.ar_name as assigned_ar_name, au.en_name as assigned_en_name,
            c.first_converted_at::text, c.first_conversion_lead_id::text,
            c.created_at::text
     from public.customers c
     left join public.ad_campaigns camp on camp.id = c.campaign_id
     left join public.users au on au.id = c.assigned_user_id
     where (c.id::text = $1 or c.code = $1) and ${af.sql}`,
    [id, ...af.params]
  );
  if (!row.rows[0]) {
    const exists = await query(`select 1 from public.customers where id::text = $1 or code = $1`, [id]);
    if (exists.rowCount) throw forbidden('Forbidden');
    throw notFound('Customer', id);
  }
  const extras = await loadExtraPhones([row.rows[0].id as string]);
  return mapCustomer(row.rows[0] as never, extras.get(row.rows[0].id as string) || []);
}

export async function createCustomer(
  input: {
    fullName: string;
    phone: string;
    extraPhones?: Array<{ phone: string; label?: string }>;
    email?: string | null;
    customerType?: string | null;
    source?: string | null;
    campaignId?: string | null;
    notes?: string | null;
    assignedUserId?: string | null;
    acknowledgeDuplicates?: boolean;
  },
  user: AuthUser = currentUser()
): Promise<CustomerRow> {
  assertPermission(user, 'customers.create');
  const primary = normalizePhone(input.phone);
  const extras = (input.extraPhones || []).map((item) => ({
    phone: item.phone,
    normalized: normalizePhone(item.phone),
    label: item.label || null,
  }));
  const all = [primary, ...extras.map((item) => item.normalized)];
  const assignedUserId = input.assignedUserId || user.id;
  return withTransaction(async (client) => {
    await assertAssignedVisible(client, user, assignedUserId);
    await lockPhones(client, all);
    const matches = await findPhoneMatches(client, uniqueNormalized(all));
    if (matches.rowCount && !input.acknowledgeDuplicates) {
      throw conflict('Potential duplicate customers', {
        candidates: matches.rows.map((row) => ({
          id: row.id,
          code: row.code,
          fullName: row.full_name,
          phone: row.phone,
        })),
      });
    }
    const customerType = await resolveLookupCode(client, 'customer_classification', input.customerType, input.customerType || undefined, input.customerType || undefined);
    const source = await resolveLookupCode(client, 'acquisition_source', input.source, input.source || undefined, input.source || undefined);
    let campaignId: string | null = null;
    if (source === 'campaign') {
      if (!input.campaignId) throw badRequest('Advertising campaign is required when the acquisition source is a campaign');
      const campaign = await assertEligibleCampaign(client, input.campaignId, user);
      campaignId = campaign.id;
    } else if (input.campaignId) {
      throw badRequest('Advertising campaign is only stored when the acquisition source is a campaign');
    }
    const code = await nextCode(client, 'customers');
    const inserted = await client.query(
      `insert into public.customers (
         code, full_name, phone, phone_normalized, email, customer_type, source, campaign_id, status, notes,
         assigned_user_id, created_by_user_id
       ) values ($1,$2,$3,$4,$5,$6,$7,$8::uuid,'potential',$9,$10,$11)
       returning id::text, code, full_name, phone, phone_normalized, email, customer_type, source, campaign_id::text, status, notes,
                 assigned_user_id::text, first_converted_at::text, first_conversion_lead_id::text, created_at::text`,
      [
        code,
        input.fullName.trim(),
        input.phone.trim(),
        primary,
        input.email?.trim() || null,
        customerType,
        source,
        campaignId,
        input.notes?.trim() || null,
        assignedUserId,
        user.id,
      ]
    );
    const row = inserted.rows[0];
    for (const extra of extras) {
      await client.query(
        `insert into public.customer_phones (customer_id, phone, phone_normalized, label) values ($1,$2,$3,$4)`,
        [row.id, extra.phone.trim(), extra.normalized, extra.label]
      );
    }
    await client.query(
      `insert into public.customer_status_history (customer_id, new_status, changed_by_user_id, reason)
       values ($1,'potential',$2,'created')`,
      [row.id, user.id]
    );
    await writeAudit({
      actorUserId: user.id,
      action: 'customers.create',
      module: 'customers',
      entityType: 'customers',
      entityId: row.id,
      redactedChanges: { code, acknowledgedDuplicates: Boolean(input.acknowledgeDuplicates) },
    });
    const extraRows = extras.map((item, index) => ({
      id: String(index),
      phone: item.phone,
      phoneNormalized: item.normalized,
      label: item.label,
    }));
    const mapped = mapCustomer(row as never, extraRows);
    noteCommittedSync({ assigneeUserId: mapped.assignedUserId, resourceId: mapped.id });
    return mapped;
  });
}

export async function updateCustomer(
  id: string,
  input: {
    fullName?: string;
    phone?: string;
    extraPhones?: Array<{ phone: string; label?: string }>;
    email?: string | null;
    customerType?: string | null;
    source?: string | null;
    campaignId?: string | null;
    notes?: string | null;
    assignedUserId?: string | null;
    status?: string;
    acknowledgeDuplicates?: boolean;
  },
  user: AuthUser = currentUser()
): Promise<CustomerRow> {
  assertPermission(user, 'customers.update');
  return withTransaction(async (client) => {
    const current = await client.query<{
      id: string;
      assigned_user_id: string | null;
      status: string;
      phone: string;
      source: string | null;
      campaign_id: string | null;
    }>(`select id::text, assigned_user_id::text, status, phone, source, campaign_id::text from public.customers where id::text = $1 or code = $1 for update`, [id]);
    const row = current.rows[0];
    if (!row) throw notFound('Customer', id);
    await assertAssignedVisible(client, user, row.assigned_user_id);
    const nextAssigned = input.assignedUserId === undefined ? row.assigned_user_id : input.assignedUserId;
    if (nextAssigned) await assertAssignedVisible(client, user, nextAssigned);
    const phones = [input.phone || row.phone, ...(input.extraPhones || []).map((item) => item.phone)];
    const normalized = uniqueNormalized(phones);
    await lockPhones(client, normalized);
    const matches = await findPhoneMatches(client, normalized, row.id);
    if (matches.rowCount && !input.acknowledgeDuplicates && input.phone) {
      throw conflict('Potential duplicate customers', {
        candidates: matches.rows.map((item) => ({
          id: item.id,
          code: item.code,
          fullName: item.full_name,
          phone: item.phone,
        })),
      });
    }
    const customerType =
      input.customerType === undefined
        ? undefined
        : await resolveLookupCode(client, 'customer_classification', input.customerType, input.customerType || undefined, input.customerType || undefined);
    const source =
      input.source === undefined
        ? undefined
        : await resolveLookupCode(client, 'acquisition_source', input.source, input.source || undefined, input.source || undefined);
    const nextSource = source === undefined ? row.source : source;
    let nextCampaign = row.campaign_id;
    if (nextSource === 'campaign') {
      const requested = input.campaignId === undefined ? row.campaign_id : input.campaignId;
      if (!requested) throw badRequest('Advertising campaign is required when the acquisition source is a campaign');
      const campaign = await assertEligibleCampaign(client, requested, user);
      nextCampaign = campaign.id;
    } else if (input.source !== undefined || input.campaignId !== undefined) {
      nextCampaign = null;
    }
    if (input.status && !['potential', 'actual', 'not_converted'].includes(input.status)) {
      throw badRequest('Invalid customer lifecycle status');
    }
    if (input.status && input.status !== row.status) {
      await client.query(
        `insert into public.customer_status_history (customer_id, old_status, new_status, changed_by_user_id)
         values ($1,$2,$3,$4)`,
        [row.id, row.status, input.status, user.id]
      );
    }
    await client.query(
      `update public.customers set
         full_name = coalesce($2, full_name),
         phone = coalesce($3, phone),
         phone_normalized = coalesce($4, phone_normalized),
         email = coalesce($5, email),
         customer_type = coalesce($6, customer_type),
         source = coalesce($7, source),
         campaign_id = $11::uuid,
         notes = coalesce($8, notes),
         assigned_user_id = coalesce($9::uuid, assigned_user_id),
         status = coalesce($10, status),
         updated_at = now()
       where id = $1::uuid`,
      [
        row.id,
        input.fullName?.trim() ?? null,
        input.phone?.trim() ?? null,
        input.phone ? normalizePhone(input.phone) : null,
        input.email === undefined ? null : input.email,
        customerType ?? null,
        source ?? null,
        input.notes === undefined ? null : input.notes,
        nextAssigned,
        input.status ?? null,
        nextCampaign,
      ]
    );
    if (input.extraPhones) {
      await client.query(`delete from public.customer_phones where customer_id = $1::uuid`, [row.id]);
      for (const extra of input.extraPhones) {
        await client.query(
          `insert into public.customer_phones (customer_id, phone, phone_normalized, label) values ($1,$2,$3,$4)`,
          [row.id, extra.phone.trim(), normalizePhone(extra.phone), extra.label || null]
        );
      }
    }
    await writeAudit({
      actorUserId: user.id,
      action: 'customers.update',
      module: 'customers',
      entityType: 'customers',
      entityId: row.id,
    });
  }).then(async () => {
    const updated = await getCustomer(id, user);
    noteCommittedSync({ assigneeUserId: updated.assignedUserId, resourceId: updated.id });
    return updated;
  });
}

export async function archiveCustomer(id: string, user: AuthUser = currentUser()): Promise<{ ok: true }> {
  assertPermission(user, 'customers.archive');
  await withTransaction(async (client) => {
    const current = await client.query<{ id: string; assigned_user_id: string | null }>(
      `select id::text, assigned_user_id::text from public.customers where id::text = $1 or code = $1 for update`,
      [id]
    );
    const row = current.rows[0];
    if (!row) throw notFound('Customer', id);
    await assertAssignedVisible(client, user, row.assigned_user_id);
    await client.query(`update public.customers set archived_at = now(), updated_at = now() where id = $1::uuid`, [row.id]);
    await writeAudit({
      actorUserId: user.id,
      action: 'customers.archive',
      module: 'customers',
      entityType: 'customers',
      entityId: row.id,
    });
    noteCommittedSync({ assigneeUserId: row.assigned_user_id, resourceId: row.id });
  });
  return { ok: true };
}

export async function mergeCustomers(
  winnerId: string,
  loserId: string,
  user: AuthUser = currentUser()
): Promise<CustomerRow> {
  assertPermission(user, 'customers.merge');
  if (winnerId === loserId) throw badRequest('Cannot merge a customer into itself');
  return withTransaction(async (client) => {
    await lockCustomers(client, [winnerId, loserId]);
    const load = async (id: string) => {
      const result = await client.query<{
        id: string;
        assigned_user_id: string | null;
        merged_into_id: string | null;
        phone_normalized: string;
      }>(
        `select id::text, assigned_user_id::text, merged_into_id::text, phone_normalized
         from public.customers where id::text = $1 or code = $1 for update`,
        [id]
      );
      return result.rows[0];
    };
    const winnerMatch = await load(winnerId);
    const loserMatch = await load(loserId);
    if (!winnerMatch || !loserMatch) throw notFound('Customer', !winnerMatch ? winnerId : loserId);
    if (winnerMatch.id === loserMatch.id) throw badRequest('Cannot merge a customer into itself');
    await assertAssignedVisible(client, user, winnerMatch.assigned_user_id);
    await assertAssignedVisible(client, user, loserMatch.assigned_user_id);
    if (loserMatch.merged_into_id === winnerMatch.id) {
      return getCustomer(winnerMatch.id, user);
    }
    if (loserMatch.merged_into_id) throw conflict('Loser customer is already merged');
    await lockPhones(client, [winnerMatch.phone_normalized, loserMatch.phone_normalized]);
    const snapshot = {
      loserId: loserMatch.id,
      winnerId: winnerMatch.id,
    };
    await client.query(`update public.units set customer_id = $1::uuid where customer_id = $2::uuid`, [
      winnerMatch.id,
      loserMatch.id,
    ]);
    await client.query(`update public.leads set customer_id = $1::uuid where customer_id = $2::uuid`, [
      winnerMatch.id,
      loserMatch.id,
    ]);
    await client.query(`update public.customer_interactions set customer_id = $1::uuid where customer_id = $2::uuid`, [
      winnerMatch.id,
      loserMatch.id,
    ]);
    await client.query(
      `update public.customer_status_history set customer_id = $1::uuid where customer_id = $2::uuid`,
      [winnerMatch.id, loserMatch.id]
    );
    await client.query(`update public.legacy_lead_customer_map set customer_id = $1::uuid where customer_id = $2::uuid`, [
      winnerMatch.id,
      loserMatch.id,
    ]);
    await client.query(`update public.projects set customer_id = $1::uuid where customer_id = $2::uuid`, [
      winnerMatch.id,
      loserMatch.id,
    ]);
    await client.query(`update public.lead_conversion_events set customer_id = $1::uuid where customer_id = $2::uuid`, [
      winnerMatch.id,
      loserMatch.id,
    ]);
    await client.query(
      `insert into public.customer_phones (customer_id, phone, phone_normalized, label)
       select $1::uuid, phone, phone_normalized, coalesce(label, 'merged')
       from public.customer_phones where customer_id = $2::uuid`,
      [winnerMatch.id, loserMatch.id]
    );
    await client.query(
      `insert into public.customer_phones (customer_id, phone, phone_normalized, label)
       select $1::uuid, phone, phone_normalized, 'merged'
       from public.customers where id = $2::uuid
         and phone_normalized not in (select phone_normalized from public.customer_phones where customer_id = $1::uuid)
         and phone_normalized <> (select phone_normalized from public.customers where id = $1::uuid)`,
      [winnerMatch.id, loserMatch.id]
    );
    await client.query(
      `update public.customers
       set merged_into_id = $1::uuid, archived_at = now(), updated_at = now()
       where id = $2::uuid`,
      [winnerMatch.id, loserMatch.id]
    );
    await client.query(
      `insert into public.customer_merge_events (winner_customer_id, loser_customer_id, actor_user_id, snapshot)
       values ($1::uuid,$2::uuid,$3,$4::jsonb)`,
      [winnerMatch.id, loserMatch.id, user.id, JSON.stringify(snapshot)]
    );
    await writeAudit({
      actorUserId: user.id,
      action: 'customers.merge',
      module: 'customers',
      entityType: 'customers',
      entityId: winnerMatch.id,
      redactedChanges: snapshot,
    });
    return getCustomer(winnerMatch.id, user);
  });
}

export async function getCustomerProfile(id: string, user: AuthUser = currentUser()) {
  const customer = await getCustomer(id, user);
  const [units, leads, projects, followUps, interactions, history] = await Promise.all([
    query(
      `select id::text, customer_id::text, address, area_name, unit_type, area_m2::text, finishing_status, requested_work, survey_notes, created_at::text
       from public.units where customer_id = $1::uuid and archived_at is null order by created_at desc`,
      [customer.id]
    ),
    query(
      `select l.id::text, l.code, l.ar_name, l.en_name, l.status, l.source, l.campaign_id::text, l.assigned_user_id::text,
              l.unit_id::text, l.follow_up::text, l.ar_loc, l.en_loc, l.area, l.ar_finish, l.en_finish, l.lost_reason,
              l.preliminary_project_id::text, l.converted_project_id::text,
              pre.code as preliminary_project_code, conv.code as converted_project_code, l.created_at::text
       from public.leads l
       left join public.projects pre on pre.id = l.preliminary_project_id
       left join public.projects conv on conv.id = l.converted_project_id
       where l.customer_id = $1::uuid and l.archived_at is null
       order by l.created_at desc`,
      [customer.id]
    ),
    query(
      `select id::text, code, ar_name, en_name, commercial_status, manager_user_id::text, lead_id::text, unit_id::text, created_at::text
       from public.projects where customer_id = $1::uuid order by created_at desc`,
      [customer.id]
    ),
    query(
      `select f.id::text, f.code, f.follow_date::text, f.follow_time::text, f.channel, f.status, f.ar_note, f.en_note,
              l.id::text as lead_id, l.code as lead_code, l.unit_id::text as unit_id
       from public.lead_follow_ups f
       join public.leads l on l.id = f.lead_id
       where l.customer_id = $1::uuid
       order by f.follow_date desc, f.id desc`,
      [customer.id]
    ),
    query(
      `select id::text, lead_code, channel, notes, occurred_at::text, next_followup_at::text
       from public.customer_interactions where customer_id = $1::uuid order by occurred_at desc`,
      [customer.id]
    ),
    query(
      `select id::text, old_status, new_status, reason, occurred_at::text
       from public.customer_status_history where customer_id = $1::uuid order by occurred_at desc`,
      [customer.id]
    ),
  ]);
  return {
    customer,
    units: units.rows,
    leads: leads.rows,
    projects: projects.rows,
    followUps: followUps.rows,
    interactions: interactions.rows,
    lifecycleHistory: history.rows,
  };
}

export async function exportCustomersCsv(raw: Record<string, unknown>, user: AuthUser = currentUser()) {
  assertPermission(user, 'customers.export');
  const page = { ...raw, limit: 100, offset: 0 };
  const first = await listCustomers(page, user);
  const items = [...first.items];
  let offset = first.items.length;
  while (offset < first.total) {
    const next = await listCustomers({ ...page, offset, limit: 100 }, user);
    items.push(...next.items);
    offset += next.items.length;
    if (!next.items.length) break;
  }
  const header = [
    'code',
    'fullName',
    'phone',
    'email',
    'status',
    'customerType',
    'source',
    'campaignName',
    'assigned',
    'createdAt',
  ];
  const lines = [header.join(',')];
  for (const item of items) {
    lines.push(
      [
        item.code,
        item.fullName,
        item.phone,
        item.email || '',
        item.status,
        item.customerType || '',
        item.source || '',
        item.campaignName || '',
        item.assignedEnName || item.assignedArName || '',
        item.createdAt,
      ]
        .map((value) => `"${String(value).replaceAll('"', '""')}"`)
        .join(',')
    );
  }
  return { csv: lines.join('\n'), filename: 'customers.csv' };
}

export { resolveCrmAccess, type CrmAccess };
