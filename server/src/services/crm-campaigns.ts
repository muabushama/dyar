import { writeAudit } from '../auth/audit.js';
import { assertPermission, hasPermission } from '../auth/authorize.js';
import { currentUser } from '../auth/context.js';
import { assertAssignedVisible, crmAccessSql, resolveCrmAccess } from '../auth/crm-access.js';
import type { AuthUser } from '../auth/types.js';
import { query, withTransaction } from '../db.js';
import { badRequest, forbidden, notFound } from '../errors.js';
import { parsePage, pageResult } from '../paging.js';
import { nextCode, resolveLookupCode } from './crm.js';

function stripFinancials<T extends Record<string, unknown>>(row: T, allowed: boolean): T {
  if (allowed) return row;
  const copy = { ...row };
  delete copy.budget_amount;
  delete copy.actual_spend;
  delete copy.budgetAmount;
  delete copy.actualSpend;
  return copy;
}

export async function listCampaigns(raw: Record<string, unknown> = {}, user: AuthUser = currentUser()) {
  assertPermission(user, 'advertising.read');
  const page = parsePage(raw, ['created_at', 'name', 'starts_on', 'status'], 'created_at');
  const access = resolveCrmAccess(user);
  if (access.kind === 'none') return pageResult([], 0, page);
  const af = crmAccessSql(access, 'c.owner_user_id', 1);
  const clauses = [`c.archived_at is null`, af.sql];
  const params: unknown[] = [...af.params];
  let i = af.next;
  if (raw.status) {
    clauses.push(`c.status = $${i}`);
    params.push(String(raw.status));
    i += 1;
  }
  if (raw.platform) {
    clauses.push(`c.platform = $${i}`);
    params.push(String(raw.platform));
    i += 1;
  }
  if (raw.ownerUserId) {
    clauses.push(`c.owner_user_id::text = $${i}`);
    params.push(String(raw.ownerUserId));
    i += 1;
  }
  if (raw.from) {
    clauses.push(`(c.ends_on is null or c.ends_on >= $${i}::date)`);
    params.push(String(raw.from));
    i += 1;
  }
  if (raw.to) {
    clauses.push(`(c.starts_on is null or c.starts_on <= $${i}::date)`);
    params.push(String(raw.to));
    i += 1;
  }
  if (page.q) {
    clauses.push(`(c.name ilike $${i} or c.code ilike $${i} or coalesce(c.platform,'') ilike $${i})`);
    params.push(`%${page.q}%`);
    i += 1;
  }
  const where = clauses.join(' and ');
  const total = await query<{ n: string }>(`select count(*)::text as n from public.ad_campaigns c where ${where}`, params);
  const sort = ['created_at', 'name', 'starts_on', 'status'].includes(page.sort) ? page.sort : 'created_at';
  const canFinance = hasPermission(user, 'advertising.financials.read');
  const rows = await query(
    `select c.id::text, c.code, c.name, c.platform, c.starts_on::text, c.ends_on::text, c.status,
            c.owner_user_id::text, c.notes, c.created_at::text
            ${canFinance ? ', c.budget_amount::text, c.actual_spend::text' : ''}
     from public.ad_campaigns c
     where ${where}
     order by c.${sort} ${page.dir}
     limit $${i} offset $${i + 1}`,
    [...params, page.limit, page.offset]
  );
  return pageResult(rows.rows.map((row) => stripFinancials(row as Record<string, unknown>, canFinance)), Number(total.rows[0]?.n || 0), page);
}

export async function getCampaign(id: string, user: AuthUser = currentUser()) {
  assertPermission(user, 'advertising.read');
  const access = resolveCrmAccess(user);
  if (access.kind === 'none') throw forbidden('Forbidden');
  const af = crmAccessSql(access, 'c.owner_user_id', 2);
  const canFinance = hasPermission(user, 'advertising.financials.read');
  const row = await query(
    `select c.id::text, c.code, c.name, c.platform, c.starts_on::text, c.ends_on::text, c.status,
            c.owner_user_id::text, c.notes, c.created_at::text
            ${canFinance ? ', c.budget_amount::text, c.actual_spend::text' : ''}
     from public.ad_campaigns c
     where (c.id::text = $1 or c.code = $1) and ${af.sql}`,
    [id, ...af.params]
  );
  if (!row.rows[0]) {
    const exists = await query(`select 1 from public.ad_campaigns where id::text = $1 or code = $1`, [id]);
    if (exists.rowCount) throw forbidden('Forbidden');
    throw notFound('Campaign', id);
  }
  const leads = await query<{ n: string }>(
    `select count(*)::text as n from public.leads where campaign_id = $1::uuid`,
    [row.rows[0].id]
  );
  const conversions = await query<{ n: string }>(
    `select count(*)::text as n
     from public.lead_conversion_events e
     join public.leads l on l.id = e.lead_id
     where l.campaign_id = $1::uuid`,
    [row.rows[0].id]
  );
  return {
    ...stripFinancials(row.rows[0] as Record<string, unknown>, canFinance),
    leadCount: Number(leads.rows[0]?.n || 0),
    contractedLeadCount: Number(conversions.rows[0]?.n || 0),
  };
}

export async function createCampaign(
  input: {
    name: string;
    platform?: string | null;
    startsOn?: string | null;
    endsOn?: string | null;
    status?: string;
    notes?: string | null;
    ownerUserId?: string | null;
    budgetAmount?: string | null;
    actualSpend?: string | null;
  },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'advertising.manage');
  const hasBudget = input.budgetAmount != null && input.budgetAmount !== '';
  const hasSpend = input.actualSpend != null && input.actualSpend !== '';
  if ((hasBudget || hasSpend) && !hasPermission(user, 'advertising.financials.update')) {
    throw forbidden('Forbidden');
  }
  return withTransaction(async (client) => {
    const ownerId = input.ownerUserId || user.id;
    await assertAssignedVisible(client, user, ownerId);
    const platform = await resolveLookupCode(client, 'campaign_platform', input.platform, input.platform || undefined, input.platform || undefined);
    const code = await nextCode(client, 'campaigns');
    const inserted = await client.query(
      `insert into public.ad_campaigns (code, name, platform, starts_on, ends_on, status, owner_user_id, notes, budget_amount, actual_spend)
       values ($1,$2,$3,$4,$5,$6,$7::uuid,$8,$9,$10)
       returning id::text, code, name, platform, starts_on::text, ends_on::text, status, owner_user_id::text, notes,
                 budget_amount::text, actual_spend::text, created_at::text`,
      [
        code,
        input.name.trim(),
        platform,
        input.startsOn || null,
        input.endsOn || null,
        input.status || 'draft',
        ownerId,
        input.notes || null,
        hasBudget ? input.budgetAmount : null,
        hasSpend ? input.actualSpend : null,
      ]
    );
    await writeAudit({
      actorUserId: user.id,
      action: 'advertising.create',
      module: 'advertising',
      entityType: 'ad_campaigns',
      entityId: inserted.rows[0].id,
    });
    return stripFinancials(inserted.rows[0] as Record<string, unknown>, hasPermission(user, 'advertising.financials.read'));
  });
}

export async function updateCampaign(
  id: string,
  input: {
    name?: string;
    platform?: string | null;
    startsOn?: string | null;
    endsOn?: string | null;
    status?: string;
    notes?: string | null;
    ownerUserId?: string | null;
    budgetAmount?: string | null;
    actualSpend?: string | null;
  },
  user: AuthUser = currentUser()
) {
  assertPermission(user, 'advertising.manage');
  const touchesFinance = input.budgetAmount !== undefined || input.actualSpend !== undefined;
  if (touchesFinance && !hasPermission(user, 'advertising.financials.update')) {
    throw forbidden('Forbidden');
  }
  return withTransaction(async (client) => {
    const current = await client.query<{ id: string; owner_user_id: string | null }>(
      `select id::text, owner_user_id::text from public.ad_campaigns where id::text = $1 or code = $1 for update`,
      [id]
    );
    const row = current.rows[0];
    if (!row) throw notFound('Campaign', id);
    await assertAssignedVisible(client, user, row.owner_user_id);
    if (input.ownerUserId) await assertAssignedVisible(client, user, input.ownerUserId);
    const platform =
      input.platform === undefined
        ? undefined
        : await resolveLookupCode(client, 'campaign_platform', input.platform, input.platform || undefined, input.platform || undefined);
    await client.query(
      `update public.ad_campaigns set
         name = coalesce($2, name),
         platform = coalesce($3, platform),
         starts_on = coalesce($4::date, starts_on),
         ends_on = coalesce($5::date, ends_on),
         status = coalesce($6, status),
         notes = coalesce($7, notes),
         owner_user_id = coalesce($8::uuid, owner_user_id),
         budget_amount = case when $9 then $10::numeric else budget_amount end,
         actual_spend = case when $11 then $12::numeric else actual_spend end,
         updated_at = now()
       where id = $1::uuid`,
      [
        row.id,
        input.name?.trim() ?? null,
        platform ?? null,
        input.startsOn ?? null,
        input.endsOn ?? null,
        input.status ?? null,
        input.notes === undefined ? null : input.notes,
        input.ownerUserId ?? null,
        input.budgetAmount !== undefined,
        input.budgetAmount ?? null,
        input.actualSpend !== undefined,
        input.actualSpend ?? null,
      ]
    );
    await writeAudit({
      actorUserId: user.id,
      action: 'advertising.update',
      module: 'advertising',
      entityType: 'ad_campaigns',
      entityId: row.id,
    });
  }).then(() => getCampaign(id, user));
}

export async function archiveCampaign(id: string, user: AuthUser = currentUser()): Promise<{ ok: true }> {
  assertPermission(user, 'advertising.manage');
  await withTransaction(async (client) => {
    const current = await client.query<{ id: string; owner_user_id: string | null; archived_at: string | null }>(
      `select id::text, owner_user_id::text, archived_at::text from public.ad_campaigns where id::text = $1 or code = $1 for update`,
      [id]
    );
    const row = current.rows[0];
    if (!row) throw notFound('Campaign', id);
    await assertAssignedVisible(client, user, row.owner_user_id);
    if (!row.archived_at) {
      await client.query(`update public.ad_campaigns set archived_at = now(), updated_at = now() where id = $1::uuid`, [row.id]);
    }
    await writeAudit({
      actorUserId: user.id,
      action: 'advertising.archive',
      module: 'advertising',
      entityType: 'ad_campaigns',
      entityId: row.id,
    });
  });
  return { ok: true };
}

export async function exportCampaignsCsv(raw: Record<string, unknown>, user: AuthUser = currentUser()) {
  assertPermission(user, 'advertising.read');
  const canFinance = hasPermission(user, 'advertising.financials.read');
  const first = await listCampaigns({ ...raw, limit: 100, offset: 0 }, user);
  const items = [...first.items];
  const header = canFinance
    ? ['code', 'name', 'platform', 'status', 'budget', 'spend']
    : ['code', 'name', 'platform', 'status'];
  const lines = [header.join(',')];
  for (const item of items) {
    const row = item as Record<string, unknown>;
    const cols = [row.code, row.name, row.platform || '', row.status];
    if (canFinance) cols.push(row.budget_amount ?? '', row.actual_spend ?? '');
    lines.push(cols.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(','));
  }
  return { csv: lines.join('\n'), filename: 'campaigns.csv' };
}

export function requireCampaignFinancialRead(user: AuthUser): void {
  if (!hasPermission(user, 'advertising.financials.read')) throw forbidden('Forbidden');
}
