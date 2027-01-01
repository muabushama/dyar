import type pg from 'pg';
import { writeAudit } from '../auth/audit.js';
import { assertPermission, hasPermission, resolveProjectAccess } from '../auth/authorize.js';
import { currentUser } from '../auth/context.js';
import { projectAccessSql, quotesFinancialFlags, type QuotesFinancialFlags } from '../auth/quotes-access.js';
import type { AuthUser } from '../auth/types.js';
import { query, withTransaction } from '../db.js';
import { HttpError, badRequest, conflict, forbidden, notFound } from '../errors.js';
import { moneyAdd, moneyFromInput, moneyMul, moneyPercentOf, moneySub, type Money } from '../money.js';
import { quantityFromInput } from '../quantity.js';
import { pageResult, parsePage } from '../paging.js';
import { noteCommittedSync } from '../sync/context.js';
import { nextCode } from './crm.js';
import { applyLeadCommercialConversion } from './commercial-conversion.js';
import { computeAddendumImpact, computePricingLine, sumMoney, type AddendumKind } from './quotes-calc.js';
import { assertQuotesSchema } from './quotes-schema.js';
import {
  scopedAddendum,
  scopedContract,
  scopedPricingRequest,
  scopedPricingVersion,
  scopedQuotation,
} from './quotes-scope.js';
import { storeAuthorizedFile } from '../files/storage.js';

type Client = pg.PoolClient;

const QUOTE_TRANSITIONS: Record<string, string[]> = {
  draft: ['pending_approval'],
  pending_approval: ['approved', 'draft'],
  approved: ['sent', 'superseded'],
  sent: ['negotiation', 'accepted', 'rejected', 'expired'],
  negotiation: ['sent', 'accepted', 'rejected', 'expired', 'pending_approval'],
  accepted: [],
  rejected: [],
  expired: [],
  superseded: [],
};

const PRICING_TRANSITIONS: Record<string, string[]> = {
  draft: ['pending_approval'],
  pending_approval: ['approved', 'draft'],
  approved: [],
};

const REQUEST_TRANSITIONS: Record<string, string[]> = {
  pending: ['assigned'],
  assigned: ['in_progress', 'pending'],
  in_progress: ['completed', 'assigned'],
  completed: [],
};

const CONTRACT_TRANSITIONS: Record<string, string[]> = {
  draft: ['pending_approval'],
  pending_approval: ['approved', 'draft'],
  approved: ['confirmed', 'signed'],
  confirmed: ['signed'],
  signed: [],
};

function assertTransition(map: Record<string, string[]>, from: string, to: string) {
  if (!(map[from] || []).includes(to)) throw conflict(`Invalid status transition ${from} → ${to}`);
}

function contractLocked(status: string) {
  return ['approved', 'confirmed', 'signed'].includes(status);
}

async function assertCompletePaymentAllocation(client: Client, contractId: string, total: string) {
  const stages = await client.query<{ total: string; n: string }>(
    `select coalesce(sum(amount),0)::text as total, count(*)::text as n
       from public.contract_payment_stages where contract_id = $1::uuid`,
    [contractId]
  );
  if (Number(stages.rows[0]?.n || 0) < 1) {
    throw badRequest('Complete payment allocation is required before approval');
  }
  if (moneyFromInput(stages.rows[0].total) !== moneyFromInput(total || '0')) {
    throw badRequest(`Payment stages must allocate the contractual total exactly (${total})`);
  }
}

async function lockProject(client: Client, user: AuthUser, projectKey: string) {
  const access = await resolveProjectAccess(user);
  const pf = projectAccessSql(access, 'p', 2);
  const found = await client.query<{ id: string; uid: string; code: string; customer_id: string | null; unit_id: string | null; lead_id: string | null; commercial_status: string }>(
    `select p.id::text, p.uid::text, p.code, p.customer_id::text, p.unit_id::text, p.lead_id::text, p.commercial_status
       from public.projects p
      where (p.id::text = $1 or p.uid::text = $1 or p.code = $1) and ${pf.sql}
      for update`,
    [projectKey, ...pf.params]
  );
  if (!found.rows[0]) throw notFound('Project', projectKey);
  return found.rows[0];
}

function redactPricing(flags: QuotesFinancialFlags, row: Record<string, unknown>) {
  const next = { ...row };
  if (!flags.costs) {
    delete next.material_cost;
    delete next.labor_cost;
    delete next.other_cost;
    delete next.unit_cost;
    delete next.line_cost;
    delete next.cost_total;
    delete next.cost_amount;
    delete next.cost_unit_price;
    delete next.internal_cost;
    delete next.supplier_quote_ref;
  }
  if (!flags.selling) {
    delete next.selling_unit_price;
    delete next.line_sell;
    delete next.selling_total;
    delete next.selling_amount;
    delete next.discount_amount;
    delete next.discount_total;
    delete next.tax_amount;
    delete next.tax_total;
    delete next.contractual_amount;
    delete next.revised_contractual_amount;
    delete next.additions;
    delete next.deductions;
    delete next.net_change;
    delete next.revised_amount;
    delete next.original_amount;
    delete next.effective_amount;
    delete next.pending_impact;
    delete next.projected_amount;
    delete next.unit_price;
  }
  if (!flags.profits) {
    delete next.estimated_profit;
    delete next.margin;
    delete next.profit_total;
  }
  if (!flags.balances) {
    delete next.outstanding;
    delete next.allocated;
    delete next.paid;
  }
  return next;
}

async function notify(client: Client, arText: string, enText: string) {
  const code = `N-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
  await client.query(
    `insert into public.notifications (code, ar_text, en_text, time_ar, time_en, module, is_read)
     values ($1,$2,$3,'الآن','just now','sales',false)`,
    [code, arText, enText]
  );
}

export async function quotesOverview(user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'quotations.read');
  const access = await resolveProjectAccess(user);
  const pf = projectAccessSql(access, 'p', 1);
  const flags = quotesFinancialFlags(user);
  const kpis = await query(
    `select
        count(*) filter (where b.status = 'handed_off' and pr.id is null)::text as incoming_boqs,
        count(*) filter (where pr.status in ('pending','assigned'))::text as pending_requests,
        count(*) filter (where pv.status = 'draft')::text as pricing_drafts,
        count(*) filter (where pv.status = 'pending_approval')::text as pricing_pending,
        count(*) filter (where q.status = 'sent')::text as quotes_sent,
        count(*) filter (where q.status = 'accepted')::text as quotes_accepted,
        count(*) filter (where q.status = 'rejected')::text as quotes_rejected,
        count(*) filter (where q.status = 'sent' and q.valid_until is not null and q.valid_until <= (current_date + 5))::text as quotes_expiring,
        count(*) filter (where c.status in ('approved','pending_approval'))::text as contracts_awaiting
       from public.projects p
       left join public.boq_versions b on b.project_id = p.id
       left join public.pricing_requests pr on pr.project_id = p.id
       left join public.pricing_versions pv on pv.request_id = pr.id
       left join public.customer_quotes q on q.project_id = p.id
       left join public.contracts c on c.project_id = p.id
      where ${pf.sql}`,
    pf.params
  );
  let sellingActive: string | null = null;
  if (flags.selling) {
    const sell = await query<{ total: string }>(
      `select coalesce(sum(q.selling_total),0)::text as total
         from public.customer_quotes q
         join public.projects p on p.id = q.project_id
        where q.status in ('sent','negotiation','approved','pending_approval') and ${pf.sql}`,
      pf.params
    );
    sellingActive = sell.rows[0]?.total || '0';
  }
  const incoming = await query(
    `select b.id::text, b.code as boq_code, b.version_no::text as boq_revision, p.code as project_code, p.uid::text as project_id,
            cust.full_name as customer_name, pr.id::text as request_id, pr.code as request_code, pr.status as request_status
       from public.boq_versions b
       join public.projects p on p.id = b.project_id
       left join public.customers cust on cust.id = p.customer_id
       left join public.pricing_requests pr on pr.boq_version_id = b.id
      where b.status = 'handed_off' and ${pf.sql}
      order by b.handed_off_at desc nulls last
      limit 8`,
    pf.params
  );
  const activity = await query(
    `select e.event_type, e.notes, e.created_at::text, pr.code, u.en_name as actor
       from public.pricing_request_events e
       join public.pricing_requests pr on pr.id = e.request_id
       join public.projects p on p.id = pr.project_id
       left join public.users u on u.id = e.actor_user_id
      where ${pf.sql}
      order by e.created_at desc
      limit 12`,
    pf.params
  );
  const actions = await query(
    `select pr.id::text, pr.code, pr.status, pr.due_on::text, cust.full_name as customer_name, b.code as boq_code
       from public.pricing_requests pr
       join public.projects p on p.id = pr.project_id
       left join public.customers cust on cust.id = pr.customer_id
       join public.boq_versions b on b.id = pr.boq_version_id
      where pr.status in ('pending','assigned','in_progress') and ${pf.sql}
      order by pr.due_on nulls last, pr.created_at
      limit 8`,
    pf.params
  );
  return {
    kpis: redactPricing(flags, { ...kpis.rows[0], selling_active: sellingActive }),
    financial: { selling: flags.selling, costs: flags.costs, profits: flags.profits, balances: flags.balances },
    incoming: incoming.rows,
    activity: activity.rows,
    actions: actions.rows.map((row) => redactPricing(flags, row)),
  };
}

export async function listPricingRequests(raw: Record<string, unknown>, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'pricing.read');
  const page = parsePage(raw, ['created_at', 'code', 'status', 'due_on'], 'created_at');
  const access = await resolveProjectAccess(user);
  const pf = projectAccessSql(access, 'p', 4);
  const status = String(raw.status || '').trim();
  const params: unknown[] = [page.limit, page.offset, page.q ? `%${page.q}%` : null, ...pf.params];
  const statusSql = status ? `and pr.status = $${params.length + 1}` : '';
  if (status) params.push(status);
  const sort = page.sort === 'code' ? 'pr.code' : page.sort === 'status' ? 'pr.status' : page.sort === 'due_on' ? 'pr.due_on' : 'pr.created_at';
  const result = await query(
    `select pr.id::text, pr.code, pr.status, pr.priority, pr.due_on::text, pr.notes,
            b.code as boq_code, b.version_no::text as boq_revision, p.code as project_code, p.uid::text as project_id,
            cust.full_name as customer_name, u.en_name as assignee, un.address as unit_name, count(*) over()::int as total
       from public.pricing_requests pr
       join public.projects p on p.id = pr.project_id
       join public.boq_versions b on b.id = pr.boq_version_id
       left join public.customers cust on cust.id = pr.customer_id
       left join public.users u on u.id = pr.assigned_user_id
       left join public.units un on un.id = pr.unit_id
      where ${pf.sql}
        and ($3::text is null or pr.code ilike $3 or cust.full_name ilike $3 or b.code ilike $3)
        ${statusSql}
      order by ${sort} ${page.dir}
      limit $1 offset $2`,
    params
  );
  return pageResult(result.rows.map(({ total: _t, ...row }) => row), Number(result.rows[0]?.total || 0), page);
}

export async function getPricingRequest(id: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'pricing.read');
  const access = await resolveProjectAccess(user);
  const pf = projectAccessSql(access, 'p', 2);
  const found = await query(
    `select pr.id::text, pr.code, pr.status, pr.priority, pr.due_on::text, pr.notes, pr.project_id::text, pr.assigned_user_id::text,
            b.code as boq_code, b.id::text as boq_version_id, b.version_no::text as boq_revision, b.handed_off_at::text as technical_approval_at,
            p.uid::text as project_uid, p.code as project_code, p.ar_name as project_name,
            cust.full_name as customer_name, un.address as unit_name, u.en_name as assignee
       from public.pricing_requests pr
       join public.projects p on p.id = pr.project_id
       join public.boq_versions b on b.id = pr.boq_version_id
       left join public.customers cust on cust.id = pr.customer_id
       left join public.units un on un.id = pr.unit_id
       left join public.users u on u.id = pr.assigned_user_id
      where (pr.id::text = $1 or pr.code = $1) and ${pf.sql}`,
    [id, ...pf.params]
  );
  if (!found.rows[0]) throw notFound('PricingRequest', id);
  const events = await query(`select * from public.pricing_request_events where request_id = $1::uuid order by created_at`, [
    found.rows[0].id,
  ]);
  const clarifications = await query(
    `select * from public.pricing_clarifications where request_id = $1::uuid order by created_at`,
    [found.rows[0].id]
  );
  const versions = await query(
    `select id::text, version_no, status, approved_at::text, created_at::text from public.pricing_versions where request_id = $1::uuid order by version_no`,
    [found.rows[0].id]
  );
  const drawings = await query(
    `select d.id::text, d.title, d.status from public.drawing_requests d where d.project_id = $1::bigint order by d.id desc limit 20`,
    [found.rows[0].project_id]
  );
  return { ...found.rows[0], events: events.rows, clarifications: clarifications.rows, versions: versions.rows, drawings: drawings.rows };
}

export async function createPricingRequest(
  input: { boqVersionId: string; assignedUserId?: string; dueOn?: string; priority?: string; notes?: string },
  user: AuthUser = currentUser()
) {
  await assertQuotesSchema();
  assertPermission(user, 'pricing.manage');
  return withTransaction(async (client) => {
    const boq = await client.query<{ id: string; project_id: string; status: string; code: string }>(
      `select id::text, project_id::text, status, code from public.boq_versions where id::text = $1 or code = $1 for update`,
      [input.boqVersionId]
    );
    const row = boq.rows[0];
    if (!row) throw notFound('BoqVersion', input.boqVersionId);
    if (row.status !== 'handed_off' && row.status !== 'approved') throw badRequest('Pricing requires an approved or handed-off BOQ');
    const project = await lockProject(client, user, row.project_id);
    const dup = await client.query(`select id::text, code from public.pricing_requests where boq_version_id = $1::uuid`, [row.id]);
    if (dup.rows[0]) throw conflict('A pricing request already exists for this BOQ version', { id: dup.rows[0].id, code: dup.rows[0].code });
    const code = await nextCode(client, 'pricing_requests');
    const assigned = input.assignedUserId || null;
    const status = assigned ? 'assigned' : 'pending';
    const inserted = await client.query(
      `insert into public.pricing_requests (
         code, boq_version_id, project_id, customer_id, unit_id, lead_id, assigned_user_id, created_by_user_id, due_on, priority, notes, status
       ) values ($1,$2::uuid,$3::bigint,$4::uuid,$5::uuid,$6::bigint,$7::uuid,$8::uuid,$9,$10,$11,$12)
       returning *`,
      [
        code,
        row.id,
        project.id,
        project.customer_id,
        project.unit_id,
        project.lead_id,
        assigned,
        user.id,
        input.dueOn || null,
        input.priority || 'normal',
        input.notes || '',
        status,
      ]
    );
    await client.query(
      `insert into public.pricing_request_events (request_id, actor_user_id, event_type, notes) values ($1::uuid,$2,'created','')`,
      [inserted.rows[0].id, user.id]
    );
    await notify(client, `طلب تسعير ${code}`, `Pricing request ${code}`);
    await writeAudit({ actorUserId: user.id, action: 'pricing.create', module: 'pricing', entityType: 'pricing_requests', entityId: inserted.rows[0].id });
    noteCommittedSync({});
    return inserted.rows[0];
  });
}

export async function assignPricingRequest(id: string, assignedUserId: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'pricing.manage');
  return withTransaction(async (client) => {
    const row = await scopedPricingRequest(user, id, client, true);
    if (row.status === 'pending') assertTransition(REQUEST_TRANSITIONS, 'pending', 'assigned');
    await client.query(
      `update public.pricing_requests set assigned_user_id = $2::uuid, status = case when status = 'pending' then 'assigned' else status end, updated_at = now() where id = $1::uuid`,
      [row.id, assignedUserId]
    );
    await client.query(
      `insert into public.pricing_request_events (request_id, actor_user_id, event_type, notes) values ($1::uuid,$2,'assigned','')`,
      [row.id, user.id]
    );
    noteCommittedSync({});
    return { id: row.id, status: row.status === 'pending' ? 'assigned' : row.status };
  });
}

export async function startPricingRequest(id: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'pricing.manage');
  return withTransaction(async (client) => {
    const row = await scopedPricingRequest(user, id, client, true);
    assertTransition(REQUEST_TRANSITIONS, row.status, 'in_progress');
    await client.query(`update public.pricing_requests set status = 'in_progress', updated_at = now() where id = $1::uuid`, [
      row.id,
    ]);
    noteCommittedSync({});
    return { id: row.id, status: 'in_progress' };
  });
}

export async function addClarification(id: string, question: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'pricing.manage');
  const req = await scopedPricingRequest(user, id);
  const inserted = await query(
    `insert into public.pricing_clarifications (request_id, asked_by_user_id, question) values ($1::uuid,$2,$3) returning *`,
    [req.id, user.id, question]
  );
  await query(
    `insert into public.notifications (code, ar_text, en_text, time_ar, time_en, module, is_read)
     values ($1,$2,$3,'الآن','just now','tech',false)`,
    [`N-${Date.now().toString(36)}`, `توضيح فني لـ ${req.code}`, `Technical clarification for ${req.code}`]
  );
  noteCommittedSync({});
  return inserted.rows[0];
}

async function snapshotBoqLines(client: Client, versionId: string, boqVersionId: string) {
  const lines = await client.query<{
    id: string;
    item_code: string | null;
    description: string;
    work_category: string | null;
    quantity: string;
    uom_id: string | null;
    notes: string | null;
  }>(
    `select id::text, item_code, description, work_category, quantity::text, uom_id::text, notes from public.boq_lines where boq_version_id = $1::uuid order by id`,
    [boqVersionId]
  );
  let order = 0;
  for (const line of lines.rows) {
    const totals = computePricingLine({
      quantity: line.quantity,
      materialCost: '0',
      laborCost: '0',
      otherCost: '0',
      sellingUnitPrice: '0',
      discountAmount: '0',
      taxAmount: '0',
    });
    await client.query(
      `insert into public.pricing_lines (
         version_id, boq_line_id, item_code, description, work_category, quantity, uom_id,
         material_cost, labor_cost, other_cost, unit_cost, line_cost, selling_unit_price, line_sell,
         discount_amount, tax_amount, estimated_profit, notes, sort_order
       ) values ($1::uuid,$2::uuid,$3,$4,$5,$6,$7::uuid,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
      [
        versionId,
        line.id,
        line.item_code,
        line.description,
        line.work_category,
        totals.quantity,
        line.uom_id,
        totals.materialCost,
        totals.laborCost,
        totals.otherCost,
        totals.unitCost,
        totals.lineCost,
        totals.sellingUnitPrice,
        totals.lineSell,
        totals.discountAmount,
        totals.taxAmount,
        totals.estimatedProfit,
        line.notes || '',
        order,
      ]
    );
    order += 1;
  }
}

export async function createPricingVersion(requestId: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'pricing.manage');
  return withTransaction(async (client) => {
    const req = await scopedPricingRequest(user, requestId, client, true);
    const max = await client.query<{ n: string }>(`select coalesce(max(version_no),0)::text as n from public.pricing_versions where request_id = $1::uuid`, [
      req.id,
    ]);
    const versionNo = Number(max.rows[0]?.n || 0) + 1;
    const inserted = await client.query<{ id: string }>(
      `insert into public.pricing_versions (request_id, version_no, status, created_by_user_id)
       values ($1::uuid,$2,'draft',$3::uuid) returning id::text`,
      [req.id, versionNo, user.id]
    );
    await snapshotBoqLines(client, inserted.rows[0].id, req.boq_version_id);
    if (req.status === 'assigned') {
      await client.query(`update public.pricing_requests set status = 'in_progress', updated_at = now() where id = $1::uuid`, [
        req.id,
      ]);
    }
    if (versionNo > 1) {
      const prior = await client.query(
        `select item_code, boq_line_id::text, material_cost::text, labor_cost::text, other_cost::text,
                selling_unit_price::text, discount_amount::text, tax_amount::text, notes, supplier_quote_ref
           from public.pricing_lines
          where version_id = (
            select id from public.pricing_versions
             where request_id = $1::uuid and version_no = $2
             order by version_no desc limit 1
          )`,
        [req.id, versionNo - 1]
      );
      for (const line of prior.rows) {
        const totals = computePricingLine({
          quantity: '0',
          materialCost: String(line.material_cost || '0'),
          laborCost: String(line.labor_cost || '0'),
          otherCost: String(line.other_cost || '0'),
          sellingUnitPrice: String(line.selling_unit_price || '0'),
          discountAmount: String(line.discount_amount || '0'),
          taxAmount: String(line.tax_amount || '0'),
        });
        await client.query(
          `update public.pricing_lines set
             material_cost = $3, labor_cost = $4, other_cost = $5,
             unit_cost = $6, selling_unit_price = $7, discount_amount = $8, tax_amount = $9,
             line_cost = (quantity * $6::numeric), line_sell = (quantity * $7::numeric) - $8::numeric,
             estimated_profit = ((quantity * $7::numeric) - $8::numeric) - (quantity * $6::numeric),
             notes = $10, supplier_quote_ref = $11, updated_at = now()
           where version_id = $1::uuid and boq_line_id is not distinct from $2::uuid`,
          [
            inserted.rows[0].id,
            line.boq_line_id,
            totals.materialCost,
            totals.laborCost,
            totals.otherCost,
            totals.unitCost,
            totals.sellingUnitPrice,
            totals.discountAmount,
            totals.taxAmount,
            line.notes || '',
            line.supplier_quote_ref || null,
          ]
        );
      }
    }
    noteCommittedSync({});
    return { id: inserted.rows[0].id, versionNo, status: 'draft' };
  });
}

export async function getPricingVersion(id: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'pricing.read');
  const flags = quotesFinancialFlags(user);
  const scoped = await scopedPricingVersion(user, id);
  const version = await query(
    `select v.*, v.id::text, pr.code as request_code, pr.status as request_status, b.code as boq_code,
            p.code as project_code, cust.full_name as customer_name
       from public.pricing_versions v
       join public.pricing_requests pr on pr.id = v.request_id
       join public.projects p on p.id = pr.project_id
       join public.boq_versions b on b.id = pr.boq_version_id
       left join public.customers cust on cust.id = pr.customer_id
      where v.id::text = $1`,
    [scoped.id]
  );
  if (!version.rows[0]) throw notFound('PricingVersion', id);
  const lines = await query(
    `select pl.*, pl.id::text, uom.code as uom
       from public.pricing_lines pl
       left join public.units_of_measure uom on uom.id = pl.uom_id
      where pl.version_id = $1::uuid
      order by pl.sort_order, pl.created_at`,
    [scoped.id]
  );
  const mapped = lines.rows.map((row) => redactPricing(flags, row));
  const grouped: Record<string, typeof mapped> = {};
  for (const line of mapped) {
    const key = String(line.work_category || 'other');
    grouped[key] = grouped[key] || [];
    grouped[key].push(line);
  }
  const totals = {
    cost_total: flags.costs ? sumMoney(lines.rows.map((r) => String(r.line_cost))) : undefined,
    selling_total: flags.selling ? sumMoney(lines.rows.map((r) => String(r.line_sell))) : undefined,
    profit_total: flags.profits ? sumMoney(lines.rows.map((r) => String(r.estimated_profit))) : undefined,
  };
  return { ...version.rows[0], lines: mapped, grouped, totals, financial: flags };
}

export async function savePricingLines(
  versionId: string,
  lines: Array<{
    id: string;
    materialCost?: string;
    laborCost?: string;
    otherCost?: string;
    sellingUnitPrice?: string;
    discountAmount?: string;
    taxAmount?: string;
    notes?: string;
    supplierQuoteRef?: string;
  }>,
  user: AuthUser = currentUser()
) {
  await assertQuotesSchema();
  assertPermission(user, 'pricing.manage');
  const flags = quotesFinancialFlags(user);
  return withTransaction(async (client) => {
    const version = await scopedPricingVersion(user, versionId, client, true);
    if (version.status !== 'draft') throw conflict('Only draft pricing versions can be edited');
    for (const line of lines) {
      const current = await client.query(
        `select * from public.pricing_lines where id = $1::uuid and version_id = $2::uuid for update`,
        [line.id, version.id]
      );
      if (!current.rows[0]) throw notFound('PricingLine', line.id);
      const row = current.rows[0];
      const material = flags.costsUpdate ? line.materialCost ?? row.material_cost : row.material_cost;
      const labor = flags.costsUpdate ? line.laborCost ?? row.labor_cost : row.labor_cost;
      const other = flags.costsUpdate ? line.otherCost ?? row.other_cost : row.other_cost;
      const sell = flags.sellingUpdate ? line.sellingUnitPrice ?? row.selling_unit_price : row.selling_unit_price;
      const discount = flags.sellingUpdate ? line.discountAmount ?? row.discount_amount : row.discount_amount;
      const tax = flags.sellingUpdate ? line.taxAmount ?? row.tax_amount : row.tax_amount;
      const totals = computePricingLine({
        quantity: String(row.quantity),
        materialCost: String(material),
        laborCost: String(labor),
        otherCost: String(other),
        sellingUnitPrice: String(sell),
        discountAmount: String(discount),
        taxAmount: String(tax),
      });
      await client.query(
        `update public.pricing_lines set
           material_cost = $3, labor_cost = $4, other_cost = $5, unit_cost = $6, line_cost = $7,
           selling_unit_price = $8, line_sell = $9, discount_amount = $10, tax_amount = $11, estimated_profit = $12,
           notes = coalesce($13, notes), supplier_quote_ref = coalesce($14, supplier_quote_ref), updated_at = now()
         where id = $1::uuid and version_id = $2::uuid`,
        [
          line.id,
          version.id,
          totals.materialCost,
          totals.laborCost,
          totals.otherCost,
          totals.unitCost,
          totals.lineCost,
          totals.sellingUnitPrice,
          totals.lineSell,
          totals.discountAmount,
          totals.taxAmount,
          totals.estimatedProfit,
          line.notes ?? null,
          line.supplierQuoteRef ?? null,
        ]
      );
    }
    noteCommittedSync({});
    return getPricingVersion(version.id, user);
  });
}

export async function submitPricingVersion(id: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'pricing.manage');
  return transitionPricing(id, 'pending_approval', user);
}

export async function approvePricingVersion(id: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'pricing.approve');
  return withTransaction(async (client) => {
    const version = await scopedPricingVersion(user, id, client, true);
    assertTransition(PRICING_TRANSITIONS, version.status, 'approved');
    await client.query(
      `update public.pricing_versions set status = 'approved', approved_by_user_id = $2::uuid, approved_at = now(), updated_at = now() where id = $1::uuid`,
      [version.id, user.id]
    );
    await client.query(`update public.pricing_requests set status = 'completed', updated_at = now() where id = $1::uuid`, [
      version.request_id,
    ]);
    noteCommittedSync({});
    return { id: version.id, status: 'approved' };
  });
}

async function transitionPricing(id: string, to: string, user: AuthUser) {
  return withTransaction(async (client) => {
    const version = await scopedPricingVersion(user, id, client, true);
    assertTransition(PRICING_TRANSITIONS, version.status, to);
    await client.query(`update public.pricing_versions set status = $2, updated_at = now() where id = $1::uuid`, [
      version.id,
      to,
    ]);
    noteCommittedSync({});
    return { id: version.id, status: to, actor: user.id };
  });
}

export async function comparePricingVersions(a: string, b: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'pricing.read');
  const left = await getPricingVersion(a, user);
  const right = await getPricingVersion(b, user);
  return { left, right };
}

export async function listQuotations(raw: Record<string, unknown>, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'quotations.read');
  const flags = quotesFinancialFlags(user);
  const page = parsePage(raw, ['created_at', 'quote_code', 'status', 'valid_until'], 'created_at');
  const access = await resolveProjectAccess(user);
  const pf = projectAccessSql(access, 'p', 4);
  const status = String(raw.status || '').trim();
  const params: unknown[] = [page.limit, page.offset, page.q ? `%${page.q}%` : null, ...pf.params];
  const statusSql = status ? `and q.status = $${params.length + 1}` : '';
  if (status) params.push(status);
  const result = await query(
    `select q.id::text, q.quote_code, q.revision_no, q.status, q.valid_until::text, q.selling_total::text, q.currency,
            p.code as project_code, cust.full_name as customer_name, count(*) over()::int as total
       from public.customer_quotes q
       join public.projects p on p.id = q.project_id
       left join public.customers cust on cust.id = coalesce(q.customer_id, p.customer_id)
      where ${pf.sql}
        and ($3::text is null or q.quote_code ilike $3 or cust.full_name ilike $3)
        ${statusSql}
      order by q.created_at ${page.dir}
      limit $1 offset $2`,
    params
  );
  return pageResult(
    result.rows.map(({ total: _t, ...row }) => redactPricing(flags, row)),
    Number(result.rows[0]?.total || 0),
    page
  );
}

export async function getQuotation(id: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'quotations.read');
  const flags = quotesFinancialFlags(user);
  const scoped = await scopedQuotation(user, id);
  const found = await query(
    `select q.*, q.id::text, p.code as project_code, p.uid::text as project_uid, p.ar_name as project_name,
            cust.full_name as customer_name, un.address as unit_name, pv.version_no::text as pricing_version_no, b.code as boq_code
       from public.customer_quotes q
       join public.projects p on p.id = q.project_id
       left join public.customers cust on cust.id = coalesce(q.customer_id, p.customer_id)
       left join public.units un on un.id = p.unit_id
       left join public.pricing_versions pv on pv.id = q.pricing_version_id
       left join public.boq_versions b on b.id = q.boq_version_id
      where q.id::text = $1
      order by q.revision_no desc
      limit 1`,
    [scoped.id]
  );
  if (!found.rows[0]) throw notFound('Quotation', id);
  const lines = await query(
    `select l.*, l.id::text, uom.code as uom,
            coalesce(pl.discount_amount, 0)::text as discount_amount,
            coalesce(pl.line_sell, (l.quantity * l.unit_price) - coalesce(pl.discount_amount, 0))::text as line_sell
       from public.customer_quote_lines l
       left join public.units_of_measure uom on uom.id = l.uom_id
       left join public.pricing_lines pl
         on pl.boq_line_id is not distinct from l.boq_line_id
        and pl.version_id = $2::uuid
      where l.quote_id = $1::uuid
      order by l.created_at`,
    [found.rows[0].id, found.rows[0].pricing_version_id]
  );
  const comms = await query(
    `select * from public.customer_communications where quote_id = $1::uuid order by occurred_at`,
    [found.rows[0].id]
  );
  const decisions = await query(
    `select * from public.customer_quote_decisions where quote_id = $1::uuid order by decided_at`,
    [found.rows[0].id]
  );
  const versions = await query(
    `select id::text, quote_code, revision_no, status, created_at
       from public.customer_quotes
      where project_id = $1::bigint
        and pricing_version_id is not distinct from $2::uuid
      order by revision_no`,
    [found.rows[0].project_id, found.rows[0].pricing_version_id]
  );
  return {
    ...redactPricing(flags, found.rows[0]),
    lines: lines.rows.map((row) => {
      let lineSell: string | undefined;
      try {
        const stored = row.line_sell != null ? moneyFromInput(String(row.line_sell)) : undefined;
        if (stored != null) lineSell = stored;
        else {
          const gross = moneyMul(quantityFromInput(String(row.quantity || '0')), moneyFromInput(String(row.unit_price || '0')));
          lineSell = moneySub(gross, moneyFromInput(String(row.discount_amount || '0')));
        }
      } catch {
        lineSell = undefined;
      }
      return redactPricing(flags, { ...row, line_sell: lineSell });
    }),
    communications: comms.rows,
    decisions: decisions.rows,
    versions: versions.rows,
    financial: flags,
  };
}

export async function createQuotation(input: { pricingVersionId: string; validUntil?: string }, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'quotations.manage');
  if (!hasPermission(user, 'finance.selling.read')) throw forbidden('Forbidden');
  return withTransaction(async (client) => {
    const version = await scopedPricingVersion(user, input.pricingVersionId, client, true);
    if (version.status !== 'approved') throw badRequest('Quotations require an approved pricing version');
    const req = await client.query<{ project_id: string; customer_id: string | null; lead_id: string | null }>(
      `select project_id::text, customer_id::text, lead_id::text from public.pricing_requests where id = $1::uuid`,
      [version.request_id]
    );
    await lockProject(client, user, req.rows[0].project_id);
    const code = await nextCode(client, 'customer_quotes');
    const lines = await client.query(`select * from public.pricing_lines where version_id = $1::uuid order by sort_order`, [
      version.id,
    ]);
    const sellingTotal = sumMoney(lines.rows.map((r) => String(r.line_sell)));
    const taxTotal = sumMoney(lines.rows.map((r) => String(r.tax_amount)));
    const discountTotal = sumMoney(lines.rows.map((r) => String(r.discount_amount)));
    const quote = await client.query(
      `insert into public.customer_quotes (
         project_id, boq_version_id, pricing_version_id, quote_code, revision_no, currency, status, valid_until,
         customer_id, lead_id, selling_total, tax_total, discount_total
       )
       select pr.project_id, pr.boq_version_id, $2::uuid, $3, 1, 'EGP', 'draft', $4, pr.customer_id, pr.lead_id, $5, $6, $7
         from public.pricing_requests pr where pr.id = $1::uuid
       returning *`,
      [version.request_id, version.id, code, input.validUntil || null, sellingTotal, taxTotal, discountTotal]
    );
    for (const line of lines.rows) {
      await client.query(
        `insert into public.customer_quote_lines (quote_id, boq_line_id, description, quantity, uom_id, unit_price, tax_amount)
         values ($1::uuid,$2::uuid,$3,$4,$5::uuid,$6,$7)`,
        [quote.rows[0].id, line.boq_line_id, line.description, line.quantity, line.uom_id, line.selling_unit_price, line.tax_amount]
      );
    }
    noteCommittedSync({});
    return quote.rows[0];
  });
}

export async function patchQuotation(
  id: string,
  input: { scopeText?: string; exclusionsText?: string; termsText?: string; validUntil?: string },
  user: AuthUser = currentUser()
) {
  await assertQuotesSchema();
  assertPermission(user, 'quotations.manage');
  return withTransaction(async (client) => {
    const quote = await scopedQuotation(user, id, client, true);
    if (!['draft', 'pending_approval', 'negotiation'].includes(quote.status)) {
      throw conflict('Only draft or negotiation quotations can be edited');
    }
    await client.query(
      `update public.customer_quotes set
         scope_text = coalesce($2, scope_text),
         exclusions_text = coalesce($3, exclusions_text),
         terms_text = coalesce($4, terms_text),
         valid_until = coalesce($5::date, valid_until),
         updated_at = now()
       where id = $1::uuid`,
      [quote.id, input.scopeText ?? null, input.exclusionsText ?? null, input.termsText ?? null, input.validUntil ?? null]
    );
    noteCommittedSync({});
    return getQuotation(quote.id, user);
  });
}

async function changeQuoteStatus(id: string, to: string, user: AuthUser, permission: string) {
  assertPermission(user, permission);
  return withTransaction(async (client) => {
    const quote = await scopedQuotation(user, id, client, true);
    assertTransition(QUOTE_TRANSITIONS, quote.status, to);
    await client.query(`update public.customer_quotes set status = $2, updated_at = now() where id = $1::uuid`, [
      quote.id,
      to,
    ]);
    noteCommittedSync({});
    return { id: quote.id, status: to };
  });
}

export async function submitQuotation(id: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  return changeQuoteStatus(id, 'pending_approval', user, 'quotations.manage');
}

export async function approveQuotation(id: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  return changeQuoteStatus(id, 'approved', user, 'quotations.approve');
}

export async function sendQuotation(id: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  return changeQuoteStatus(id, 'sent', user, 'quotations.send');
}

export async function recordQuoteDecision(
  id: string,
  input: { decision: 'accepted' | 'rejected' | 'negotiation'; summary: string; channel?: string },
  user: AuthUser = currentUser()
) {
  await assertQuotesSchema();
  assertPermission(user, 'quotations.manage');
  return withTransaction(async (client) => {
    const quote = await scopedQuotation(user, id, client, true);
    const next = input.decision === 'negotiation' ? 'negotiation' : input.decision;
    assertTransition(QUOTE_TRANSITIONS, quote.status, next);
    const comm = await client.query<{ id: string }>(
      `insert into public.customer_communications (customer_id, project_id, quote_id, channel, direction, recorded_by_user_id, summary)
       values ($1::uuid,$2::bigint,$3::uuid,$4,'inbound',$5,$6) returning id::text`,
      [
        quote.customer_id,
        quote.project_id,
        quote.id,
        input.channel || 'manual',
        user.id,
        input.summary,
      ]
    );
    await client.query(
      `insert into public.customer_quote_decisions (quote_id, communication_id, decision, recorded_by_user_id, notes)
       values ($1::uuid,$2::uuid,$3,$4,$5)`,
      [quote.id, comm.rows[0].id, input.decision, user.id, input.summary]
    );
    await client.query(`update public.customer_quotes set status = $2, updated_at = now() where id = $1::uuid`, [
      quote.id,
      next,
    ]);
    noteCommittedSync({});
    return { id: quote.id, status: next };
  });
}

export async function listContracts(raw: Record<string, unknown>, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'contracts.read');
  const flags = quotesFinancialFlags(user);
  const page = parsePage(raw, ['created_at', 'code', 'status'], 'created_at');
  const access = await resolveProjectAccess(user);
  const pf = projectAccessSql(access, 'p', 4);
  const status = String(raw.status || '').trim();
  const params: unknown[] = [page.limit, page.offset, page.q ? `%${page.q}%` : null, ...pf.params];
  const statusSql = status ? `and c.status = $${params.length + 1}` : '';
  if (status) params.push(status);
  const result = await query(
    `select c.id::text, c.code, c.status, c.contractual_amount::text, c.signed_on::text, p.code as project_code,
            cust.full_name as customer_name, q.quote_code, count(*) over()::int as total
       from public.contracts c
       join public.projects p on p.id = c.project_id
       left join public.customers cust on cust.id = coalesce(c.customer_id, p.customer_id)
       left join public.customer_quotes q on q.id = c.accepted_quote_id
      where ${pf.sql}
        and ($3::text is null or c.code ilike $3 or cust.full_name ilike $3)
        ${statusSql}
      order by c.created_at ${page.dir}
      limit $1 offset $2`,
    params
  );
  return pageResult(
    result.rows.map(({ total: _t, ...row }) => redactPricing(flags, row)),
    Number(result.rows[0]?.total || 0),
    page
  );
}

export async function getContract(id: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'contracts.read');
  const flags = quotesFinancialFlags(user);
  const scoped = await scopedContract(user, id);
  const found = await query(
    `select c.*, c.id::text, p.code as project_code, p.uid::text as project_uid, p.ar_name as project_name, p.commercial_status,
            q.quote_code, q.status as quote_status, b.code as boq_code, cust.full_name as customer_name, un.address as unit_name
       from public.contracts c
       join public.projects p on p.id = c.project_id
       left join public.customer_quotes q on q.id = c.accepted_quote_id
       left join public.boq_versions b on b.id = q.boq_version_id
       left join public.customers cust on cust.id = coalesce(c.customer_id, p.customer_id)
       left join public.units un on un.id = coalesce(c.unit_id, p.unit_id)
      where c.id::text = $1`,
    [scoped.id]
  );
  if (!found.rows[0]) throw notFound('Contract', id);
  const snapshot = await inspectMissingOriginalCostSnapshots(found.rows[0].id);
  const stages = await clientStages(found.rows[0].id, flags);
  const milestones = await query(`select * from public.contract_milestones where contract_id = $1::uuid order by sequence_no`, [
    found.rows[0].id,
  ]);
  const addenda = await query(`select * from public.contract_addenda where contract_id = $1::uuid order by addendum_no`, [
    found.rows[0].id,
  ]);
  const audit = await query<{ action: string; occurred_at: string; actor: string | null }>(
    `select a.action, a.occurred_at::text as occurred_at,
            coalesce(u.ar_name, u.en_name, u.username) as actor
       from public.audit_events a
       left join public.users u on u.id = a.actor_user_id
      where a.entity_type = 'contracts' and a.entity_id = $1
      order by a.occurred_at`,
    [found.rows[0].id]
  ).catch(() => ({ rows: [] as Array<{ action: string; occurred_at: string; actor: string | null }> }));
  const timeline: Array<{ action: string; occurred_at: string | null; actor: string | null }> = [];
  if (found.rows[0].created_at) {
    timeline.push({ action: 'contracts.created', occurred_at: String(found.rows[0].created_at), actor: null });
  }
  if (found.rows[0].approved_at) {
    timeline.push({ action: 'contracts.approved', occurred_at: String(found.rows[0].approved_at), actor: null });
  }
  if (found.rows[0].confirmed_at) {
    timeline.push({ action: 'contracts.confirmed', occurred_at: String(found.rows[0].confirmed_at), actor: null });
  }
  const byAction = new Map(audit.rows.map((row) => [row.action, row]));
  const auditEvents = [
    ...timeline.map((row) => byAction.get(row.action) || row),
    ...audit.rows.filter((row) => !timeline.some((item) => item.action === row.action)),
  ];
  const revised = flags.selling
    ? moneyAdd(
        moneyFromInput(found.rows[0].contractual_amount || '0'),
        sumMoney(addenda.rows.filter((a) => a.status === 'accepted' || a.status === 'signed').map((a) => String(a.selling_amount || '0')))
      )
    : undefined;
  return {
    ...redactPricing(flags, found.rows[0]),
    paymentStages: stages,
    milestones: milestones.rows,
    addenda: addenda.rows.map((row) => redactPricing(flags, row)),
    revised_contractual_amount: revised,
    auditEvents,
    costSnapshotReview: snapshot.review,
    financial: flags,
  };
}

async function clientStages(contractId: string, flags: QuotesFinancialFlags) {
  const stages = await query(`select * from public.contract_payment_stages where contract_id = $1::uuid order by sequence_no`, [
    contractId,
  ]);
  const paymentsExist = await query(
    `select 1 from information_schema.tables where table_schema = 'public' and table_name = 'payment_allocations'`
  );
  if (!paymentsExist.rowCount) {
    return stages.rows.map((row) => ({
      ...redactPricing(flags, row),
      payment_status: 'unavailable',
      allocated: null,
    }));
  }
  if (!flags.balances) {
    return stages.rows.map((row) => ({
      ...redactPricing(flags, row),
      payment_status: 'unverified',
      allocated: null,
    }));
  }
  const stageLink = await query(
    `select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'payment_allocations' and column_name = 'payment_stage_id'`
  );
  if (!stageLink.rowCount) {
    return stages.rows.map((row) => ({
      ...redactPricing(flags, row),
      payment_status: 'unverified',
      allocated: null,
    }));
  }
  const allocated = await query<{ stage_id: string; total: string }>(
    `select payment_stage_id::text as stage_id, coalesce(sum(amount),0)::text as total
       from public.payment_allocations
      where payment_stage_id is not null
      group by payment_stage_id`
  ).catch(() => ({ rows: [] as Array<{ stage_id: string; total: string }> }));
  const byStage = new Map(allocated.rows.map((row) => [row.stage_id, row.total]));
  return stages.rows.map((row) => {
    const stageId = String(row.id);
    const mapped = byStage.get(stageId);
    return redactPricing(flags, {
      ...row,
      payment_status: mapped == null ? 'unverified' : 'recorded',
      allocated: mapped ?? null,
    });
  });
}

export async function createContract(input: { quoteId: string }, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'contracts.manage');
  return withTransaction(async (client) => {
    const quote = await scopedQuotation(user, input.quoteId, client, true);
    if (quote.status !== 'accepted') throw badRequest('Contracts require an accepted quotation');
    await lockProject(client, user, quote.project_id);
    const existing = await client.query(`select id::text, code from public.contracts where accepted_quote_id = $1::uuid`, [
      quote.id,
    ]);
    if (existing.rows[0]) throw conflict('A contract already exists for this quotation', existing.rows[0]);
    const code = await nextCode(client, 'contracts');
    const inserted = await client.query(
      `insert into public.contracts (code, project_id, accepted_quote_id, currency, status, lead_id, customer_id, unit_id, contractual_amount)
       values ($1,$2::bigint,$3::uuid,$4,'draft',$5::bigint,$6::uuid,(select unit_id from public.projects where id = $2::bigint),$7)
       returning *`,
      [
        code,
        quote.project_id,
        quote.id,
        quote.currency,
        quote.lead_id,
        quote.customer_id,
        quote.selling_total,
      ]
    );
    await client.query(
      `insert into public.contract_lines (
         contract_id, description, quantity, unit_price, uom_id, tax_amount, line_sell, cost_unit_price, line_cost,
         adjustment_kind, source_quote_line_id
       )
       select $1::uuid, l.description, l.quantity, l.unit_price, l.uom_id, l.tax_amount,
              coalesce(pl.line_sell, (l.quantity * l.unit_price) - coalesce(pl.discount_amount, 0)),
              coalesce(pl.unit_cost, 0),
              coalesce(pl.line_cost, l.quantity * coalesce(pl.unit_cost, 0)),
              'add', l.id
         from public.customer_quote_lines l
         left join public.pricing_lines pl
           on pl.boq_line_id is not distinct from l.boq_line_id
          and pl.version_id = $3::uuid
        where l.quote_id = $2::uuid`,
      [inserted.rows[0].id, quote.id, quote.pricing_version_id]
    );
    noteCommittedSync({});
    return inserted.rows[0];
  });
}

export async function patchContract(
  id: string,
  input: {
    startOn?: string;
    expectedDeliveryOn?: string;
    scopeText?: string;
    termsText?: string;
    exclusionsText?: string;
  },
  user: AuthUser = currentUser()
) {
  await assertQuotesSchema();
  assertPermission(user, 'contracts.manage');
  return withTransaction(async (client) => {
    const row = await scopedContract(user, id, client, true);
    if (contractLocked(row.status)) throw conflict('Approved, signed, and confirmed contracts are immutable');
    await client.query(
      `update public.contracts set
         start_on = coalesce($2::date, start_on),
         expected_delivery_on = coalesce($3::date, expected_delivery_on),
         scope_text = coalesce($4, scope_text),
         terms_text = coalesce($5, terms_text),
         exclusions_text = coalesce($6, exclusions_text),
         updated_at = now()
       where id = $1::uuid`,
      [row.id, input.startOn ?? null, input.expectedDeliveryOn ?? null, input.scopeText ?? null, input.termsText ?? null, input.exclusionsText ?? null]
    );
    noteCommittedSync({});
    return getContract(row.id, user);
  });
}

export async function savePaymentStages(
  id: string,
  stages: Array<{ name: string; amount?: string; percent?: string; dueOn?: string; conditions?: string; notes?: string }>,
  user: AuthUser = currentUser()
) {
  await assertQuotesSchema();
  assertPermission(user, 'contracts.manage');
  if (!hasPermission(user, 'finance.selling.update') && !hasPermission(user, 'finance.balances.update')) {
    throw forbidden('Forbidden');
  }
  return withTransaction(async (client) => {
    const row = await scopedContract(user, id, client, true);
    if (contractLocked(row.status)) throw conflict('Cannot edit payment stages on an approved contract');
    const usable = stages.filter(
      (stage) =>
        Boolean(String(stage.name || '').trim()) ||
        Boolean(String(stage.amount || '').trim()) ||
        Boolean(String(stage.percent || '').trim())
    );
    if (!usable.length) throw badRequest('At least one payment stage is required');
    const total = moneyFromInput(row.contractual_amount || '0');
    let allocated: Money = '0';
    await client.query(`delete from public.contract_payment_stages where contract_id = $1::uuid`, [row.id]);
    for (let i = 0; i < usable.length; i += 1) {
      const stage = usable[i];
      const amount = stage.amount
        ? moneyFromInput(stage.amount)
        : stage.percent
          ? moneyPercentOf(total, moneyFromInput(stage.percent))
          : '0';
      allocated = moneyAdd(allocated, amount);
      await client.query(
        `insert into public.contract_payment_stages (contract_id, sequence_no, name, amount, percent, due_on, conditions, notes)
         values ($1::uuid,$2,$3,$4,$5,$6::date,$7,$8)`,
        [row.id, i + 1, stage.name, amount, stage.percent || null, stage.dueOn || null, stage.conditions || '', stage.notes || '']
      );
    }
    if (allocated !== total) throw badRequest(`Payment stages must allocate the contractual total exactly (${total})`);
    noteCommittedSync({});
    return getContract(row.id, user);
  });
}

export async function submitContract(id: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  return changeContractStatus(id, 'pending_approval', user, 'contracts.manage');
}

export async function approveContract(id: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  return changeContractStatus(id, 'approved', user, 'contracts.approve');
}

async function changeContractStatus(id: string, to: string, user: AuthUser, permission: string) {
  assertPermission(user, permission);
  return withTransaction(async (client) => {
    const row = await scopedContract(user, id, client, true);
    assertTransition(CONTRACT_TRANSITIONS, row.status, to);
    if (to === 'approved') {
      await assertCompletePaymentAllocation(client, row.id, row.contractual_amount);
    }
    await client.query(
      `update public.contracts set status = $2, approved_by_user_id = case when $2 = 'approved' then $3::uuid else approved_by_user_id end,
              approved_at = case when $2 = 'approved' then now() else approved_at end, updated_at = now()
        where id = $1::uuid`,
      [row.id, to, user.id]
    );
    await writeAudit({
      actorUserId: user.id,
      action: `contracts.${to}`,
      module: 'contracts',
      entityType: 'contracts',
      entityId: row.id,
    });
    noteCommittedSync({});
    return { id: row.id, status: to };
  });
}

export async function confirmQuotesContract(id: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'contracts.approve');
  return withTransaction(async (client) => {
    const row = await scopedContract(user, id, client, true);
    if (!['approved', 'signed'].includes(row.status)) throw badRequest('Confirm only an approved or signed contract');
    if (!row.lead_id) throw badRequest('Contract is not linked to a lead');
    if (!row.accepted_quote_id) throw badRequest('Contract must reference an accepted quotation');
    const conversion = await applyLeadCommercialConversion({
      leadId: row.lead_id,
      user,
      source: 'quotes_contract',
      client,
      contractId: row.id,
      quoteId: row.accepted_quote_id,
      projectId: row.project_id,
    });
    await client.query(
      `update public.contracts set status = 'confirmed', confirmed_at = now(), confirmed_by_user_id = $2::uuid, updated_at = now() where id = $1::uuid`,
      [row.id, user.id]
    );
    await client.query(
      `update public.projects
          set contract = coalesce(nullif(contract, 0), $2),
              commercial_status = 'contracted',
              updated_at = now()
        where id = $1::bigint`,
      [row.project_id, row.contractual_amount]
    );
    await writeAudit({
      actorUserId: user.id,
      action: 'contracts.confirm',
      module: 'contracts',
      entityType: 'contracts',
      entityId: row.id,
    });
    noteCommittedSync({});
    return { id: row.id, status: 'confirmed', conversion };
  });
}

export async function listAddenda(raw: Record<string, unknown>, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'contracts.read');
  const flags = quotesFinancialFlags(user);
  const page = parsePage(raw, ['created_at', 'addendum_no', 'status'], 'created_at');
  const access = await resolveProjectAccess(user);
  const pf = projectAccessSql(access, 'p', 3);
  const result = await query(
    `select a.id::text, a.addendum_no, a.status, a.reason, a.selling_amount::text,
            case when a.selling_amount > 0 then a.selling_amount else 0 end::text as additions,
            case when a.selling_amount < 0 then a.selling_amount else 0 end::text as deductions,
            a.selling_amount::text as net_change,
            (c.contractual_amount + coalesce((
              select sum(x.selling_amount) from public.contract_addenda x
               where x.contract_id = c.id and x.status in ('accepted','signed')
            ), 0))::text as revised_amount,
            c.code as contract_code, p.code as project_code, cust.full_name as customer_name,
            count(*) over()::int as total
       from public.contract_addenda a
       join public.contracts c on c.id = a.contract_id
       join public.projects p on p.id = c.project_id
       left join public.customers cust on cust.id = coalesce(c.customer_id, p.customer_id)
      where ${pf.sql}
      order by a.created_at ${page.dir}
      limit $1 offset $2`,
    [page.limit, page.offset, ...pf.params]
  );
  const kpiPf = projectAccessSql(access, 'p', 1);
  const kpi = await query<{
    approved_count: number;
    additions: string | null;
    deductions: string | null;
    net: string | null;
  }>(
    `select count(*) filter (where a.status in ('accepted','signed','approved'))::int as approved_count,
            coalesce(sum(a.selling_amount) filter (where a.status in ('accepted','signed') and a.selling_amount > 0), 0)::text as additions,
            coalesce(sum(a.selling_amount) filter (where a.status in ('accepted','signed') and a.selling_amount < 0), 0)::text as deductions,
            coalesce(sum(a.selling_amount) filter (where a.status in ('accepted','signed')), 0)::text as net
       from public.contract_addenda a
       join public.contracts c on c.id = a.contract_id
       join public.projects p on p.id = c.project_id
      where ${kpiPf.sql}`,
    kpiPf.params
  );
  const kpis = flags.selling
    ? {
        approvedCount: kpi.rows[0]?.approved_count || 0,
        additions: kpi.rows[0]?.additions || '0',
        deductions: kpi.rows[0]?.deductions || '0',
        net: kpi.rows[0]?.net || '0',
      }
    : { approvedCount: kpi.rows[0]?.approved_count || 0 };
  return { ...pageResult(result.rows.map(({ total: _t, ...row }) => redactPricing(flags, row)), Number(result.rows[0]?.total || 0), page), kpis };
}

export async function createAddendum(
  input: { contractId: string; reason: string; customerRequestText?: string },
  user: AuthUser = currentUser()
) {
  await assertQuotesSchema();
  assertPermission(user, 'contracts.manage');
  return withTransaction(async (client) => {
    const contract = await scopedContract(user, input.contractId, client, true);
    await recoverMissingOriginalCostSnapshots(client, contract.id);
    const max = await client.query<{ n: string }>(`select coalesce(max(addendum_no),0)::text as n from public.contract_addenda where contract_id = $1::uuid`, [
      contract.id,
    ]);
    const inserted = await client.query(
      `insert into public.contract_addenda (contract_id, addendum_no, status, reason, customer_request_text)
       values ($1::uuid,$2,'draft',$3,$4) returning *`,
      [contract.id, Number(max.rows[0]?.n || 0) + 1, input.reason, input.customerRequestText || '']
    );
    noteCommittedSync({});
    return inserted.rows[0];
  });
}

type SaveAddendumLine = {
  description: string;
  quantity: string;
  unitPrice: string;
  costUnitPrice?: string;
  kind?: AddendumKind;
  uomId?: string | null;
  sourceLineId?: string | null;
  sourceQuoteLineId?: string | null;
  sourceBoqLineId?: string | null;
};

const ADDENDUM_KINDS: AddendumKind[] = ['add', 'deduct', 'qty_adjust', 'replace'];

function parseAddendumKind(value: unknown): AddendumKind {
  const kind = String(value || 'add') as AddendumKind;
  if (!ADDENDUM_KINDS.includes(kind)) throw badRequest('Invalid addendum line kind');
  return kind;
}

type CanonicalAddendumSource = {
  quantity: string;
  effectiveQuantity: string;
  unit_price: string;
  cost_unit_price: string;
  uom_id: string | null;
  sourceLineId: string | null;
  sourceQuoteLineId: string | null;
  sourceBoqLineId: string | null;
};

function moneyCmp(left: Money, right: Money): number {
  const delta = moneySub(left, right);
  if (delta === '0') return 0;
  return delta.startsWith('-') ? -1 : 1;
}

function costLooksMissing(value: string | null | undefined): boolean {
  try {
    return moneyCmp(moneyFromInput(value || '0'), '0') === 0;
  } catch {
    return true;
  }
}

type ApprovedPricingCost =
  | { status: 'ok'; unitCost: string; lineCost: string }
  | { status: 'missing' }
  | { status: 'ambiguous' };

async function lookupApprovedPricingCost(
  client: pg.PoolClient,
  contractId: string,
  sourceQuoteLineId: string | null | undefined
): Promise<ApprovedPricingCost> {
  if (!sourceQuoteLineId) return { status: 'missing' };
  const found = await client.query<{ unit_cost: string; line_cost: string }>(
    `select pl.unit_cost::text as unit_cost, coalesce(pl.line_cost, 0)::text as line_cost
       from public.contracts c
       join public.customer_quotes q on q.id = c.accepted_quote_id
       join public.customer_quote_lines ql on ql.quote_id = q.id
       join public.pricing_lines pl
         on pl.version_id = q.pricing_version_id
        and pl.boq_line_id is not distinct from ql.boq_line_id
      where c.id = $1::uuid and ql.id = $2::uuid`,
    [contractId, sourceQuoteLineId]
  );
  if (!found.rows.length) return { status: 'missing' };
  const unique = [...new Set(found.rows.map((row) => `${row.unit_cost}\0${row.line_cost}`))];
  if (unique.length !== 1) return { status: 'ambiguous' };
  return { status: 'ok', unitCost: found.rows[0].unit_cost, lineCost: found.rows[0].line_cost };
}

async function inspectMissingOriginalCostSnapshots(contractId: string): Promise<{ review: boolean }> {
  const missing = await query<{ n: string }>(
    `select count(*)::text as n
       from public.contract_lines
      where contract_id = $1::uuid and addendum_id is null and cost_unit_price = 0`,
    [contractId]
  );
  return { review: Number(missing.rows[0]?.n || 0) > 0 };
}

async function recoverMissingOriginalCostSnapshots(
  client: pg.PoolClient,
  contractId: string
): Promise<{ recovered: number; review: boolean }> {
  const originals = await client.query<{
    id: string;
    quantity: string;
    cost_unit_price: string;
    source_quote_line_id: string | null;
  }>(
    `select cl.id::text, cl.quantity::text as quantity, cl.cost_unit_price::text as cost_unit_price,
            cl.source_quote_line_id::text as source_quote_line_id
       from public.contract_lines cl
      where cl.contract_id = $1::uuid and cl.addendum_id is null`,
    [contractId]
  );
  let recovered = 0;
  let review = false;
  for (const row of originals.rows) {
    if (!costLooksMissing(row.cost_unit_price)) continue;
    const found = await lookupApprovedPricingCost(client, contractId, row.source_quote_line_id);
    if (found.status !== 'ok') {
      review = true;
      continue;
    }
    const lineCost =
      found.lineCost && !costLooksMissing(found.lineCost)
        ? found.lineCost
        : moneyMul(moneyFromInput(row.quantity || '0'), found.unitCost);
    await client.query(
      `update public.contract_lines
          set cost_unit_price = $2, line_cost = $3
        where id = $1::uuid and addendum_id is null and cost_unit_price = 0`,
      [row.id, found.unitCost, lineCost]
    );
    recovered += 1;
  }
  return { recovered, review };
}

function moneyAbs(value: Money): Money {
  return value.startsWith('-') ? moneyFromInput(value.slice(1) || '0') : value;
}

function addendumSourceFingerprints(row: {
  source_line_id?: string | null;
  source_quote_line_id?: string | null;
  source_boq_line_id?: string | null;
  sourceLineId?: string | null;
  sourceQuoteLineId?: string | null;
  sourceBoqLineId?: string | null;
  parent_quote?: string | null;
  parent_boq?: string | null;
  id?: string | null;
}): string[] {
  const keys = new Set<string>();
  const add = (prefix: string, value?: string | null) => {
    if (value) keys.add(`${prefix}:${value}`);
  };
  add('line', row.sourceLineId || row.source_line_id || row.id || null);
  add('quote', row.sourceQuoteLineId || row.source_quote_line_id || row.parent_quote || null);
  add('boq', row.sourceBoqLineId || row.source_boq_line_id || row.parent_boq || null);
  return [...keys];
}

function sourcesOverlap(left: string[], right: string[]): boolean {
  const leftLine = left.find((key) => key.startsWith('line:'));
  const rightLine = right.find((key) => key.startsWith('line:'));
  if (leftLine && rightLine) return leftLine === rightLine;
  return left.some((key) => right.includes(key));
}

function singleOrConflict(values: Array<string | null | undefined>, message: string): string | null {
  const unique = [...new Set(values.filter((value): value is string => Boolean(value)))];
  if (unique.length > 1) throw badRequest(message);
  return unique[0] || null;
}

async function lockContractAddendumGraph(client: pg.PoolClient, contractId: string) {
  await client.query(`select id from public.contracts where id = $1::uuid order by id for update`, [contractId]);
  await client.query(
    `select id from public.contract_addenda where contract_id = $1::uuid order by id for update`,
    [contractId]
  );
  await client.query(
    `select id from public.contract_lines where contract_id = $1::uuid order by id for update`,
    [contractId]
  );
}

async function acceptedQtyAdjustSum(
  client: pg.PoolClient,
  contractId: string,
  addendumId: string,
  keys: string[]
): Promise<Money> {
  if (!keys.length) return '0';
  const history = await client.query<{
    quantity: string;
    source_line_id: string | null;
    source_quote_line_id: string | null;
    source_boq_line_id: string | null;
    parent_quote: string | null;
    parent_boq: string | null;
  }>(
    `select cl.quantity::text as quantity,
            cl.source_line_id::text as source_line_id,
            cl.source_quote_line_id::text as source_quote_line_id,
            cl.source_boq_line_id::text as source_boq_line_id,
            src.source_quote_line_id::text as parent_quote,
            src.source_boq_line_id::text as parent_boq
       from public.contract_lines cl
       join public.contract_addenda a on a.id = cl.addendum_id
       left join public.contract_lines src on src.id = cl.source_line_id
      where cl.contract_id = $1::uuid
        and a.id <> $2::uuid
        and a.status in ('accepted', 'signed')
        and cl.adjustment_kind = 'qty_adjust'`,
    [contractId, addendumId]
  );
  return history.rows
    .filter((row) => sourcesOverlap(keys, addendumSourceFingerprints(row)))
    .reduce((sum, row) => moneyAdd(sum, moneyFromInput(row.quantity || '0')), '0');
}

async function resolveCanonicalAddendumSource(
  client: pg.PoolClient,
  contractId: string,
  addendumId: string,
  line: SaveAddendumLine
): Promise<CanonicalAddendumSource | null> {
  const kind = parseAddendumKind(line.kind);
  if (kind === 'add' && !line.sourceLineId && !line.sourceQuoteLineId && !line.sourceBoqLineId) return null;

  const contractRow = line.sourceLineId
    ? await client.query<{
        id: string;
        quantity: string;
        unit_price: string;
        cost_unit_price: string;
        uom_id: string | null;
        addendum_id: string | null;
        source_quote_line_id: string | null;
        source_boq_line_id: string | null;
      }>(
        `select cl.id::text, cl.quantity::text as quantity, cl.unit_price::text as unit_price,
                cl.cost_unit_price::text as cost_unit_price, cl.uom_id::text as uom_id,
                cl.addendum_id::text as addendum_id,
                cl.source_quote_line_id::text as source_quote_line_id,
                cl.source_boq_line_id::text as source_boq_line_id
           from public.contract_lines cl
          where cl.id = $1::uuid and cl.contract_id = $2::uuid`,
        [line.sourceLineId, contractId]
      )
    : { rows: [] };
  const fromContract = contractRow.rows[0];
  if (line.sourceLineId && !fromContract) throw badRequest('Original contract item was not found');
  if (fromContract?.addendum_id) {
    const status = await client.query(`select status from public.contract_addenda where id = $1::uuid`, [fromContract.addendum_id]);
    if (!['accepted', 'signed'].includes(String(status.rows[0]?.status))) {
      throw badRequest('Linked item is not part of the effective contract');
    }
  }

  const quoteRow = line.sourceQuoteLineId
    ? await client.query<{
        id: string;
        quantity: string;
        unit_price: string;
        uom_id: string | null;
        boq_line_id: string | null;
      }>(
        `select ql.id::text, ql.quantity::text as quantity, ql.unit_price::text as unit_price,
                ql.uom_id::text as uom_id, ql.boq_line_id::text as boq_line_id
           from public.customer_quote_lines ql
           join public.contracts c on c.accepted_quote_id = ql.quote_id
          where ql.id = $1::uuid and c.id = $2::uuid`,
        [line.sourceQuoteLineId, contractId]
      )
    : { rows: [] };
  const fromQuote = quoteRow.rows[0];
  if (line.sourceQuoteLineId && !fromQuote) throw badRequest('Original quotation item was not found');

  const boqRow = line.sourceBoqLineId
    ? await client.query<{ id: string; quantity: string; uom_id: string | null }>(
        `select bl.id::text, bl.quantity::text as quantity, bl.uom_id::text as uom_id
           from public.boq_lines bl
           join public.customer_quotes q on q.boq_version_id = bl.boq_version_id
           join public.contracts c on c.accepted_quote_id = q.id
          where bl.id = $1::uuid and c.id = $2::uuid`,
        [line.sourceBoqLineId, contractId]
      )
    : { rows: [] };
  const fromBoq = boqRow.rows[0];
  if (line.sourceBoqLineId && !fromBoq) throw badRequest('Original BOQ item was not found');

  const linkedByQuote = fromQuote
    ? await client.query<{ id: string }>(
        `select cl.id::text
           from public.contract_lines cl
          where cl.contract_id = $1::uuid and cl.source_quote_line_id = $2::uuid
            and (cl.addendum_id is null or exists (
              select 1 from public.contract_addenda a
               where a.id = cl.addendum_id and a.status in ('accepted', 'signed')
            ))
          order by cl.created_at
          limit 1`,
        [contractId, fromQuote.id]
      )
    : { rows: [] };
  const linkedByBoq = fromBoq
    ? await client.query<{ id: string }>(
        `select cl.id::text
           from public.contract_lines cl
           left join public.customer_quote_lines ql on ql.id = cl.source_quote_line_id
          where cl.contract_id = $1::uuid
            and (cl.source_boq_line_id = $2::uuid or ql.boq_line_id = $2::uuid)
            and (cl.addendum_id is null or exists (
              select 1 from public.contract_addenda a
               where a.id = cl.addendum_id and a.status in ('accepted', 'signed')
            ))
          order by cl.created_at
          limit 1`,
        [contractId, fromBoq.id]
      )
    : { rows: [] };

  const sourceLineId = singleOrConflict(
    [fromContract?.id, linkedByQuote.rows[0]?.id, linkedByBoq.rows[0]?.id, line.sourceLineId],
    'Conflicting source references'
  );
  const sourceQuoteLineId = singleOrConflict(
    [fromContract?.source_quote_line_id, fromQuote?.id, line.sourceQuoteLineId],
    'Conflicting source references'
  );
  const sourceBoqLineId = singleOrConflict(
    [fromContract?.source_boq_line_id, fromQuote?.boq_line_id, fromBoq?.id, line.sourceBoqLineId],
    'Conflicting source references'
  );
  if (fromQuote?.boq_line_id && sourceBoqLineId && fromQuote.boq_line_id !== sourceBoqLineId) {
    throw badRequest('Conflicting source references');
  }

  const quantity = fromContract?.quantity || fromQuote?.quantity || fromBoq?.quantity || '0';
  const keys = addendumSourceFingerprints({
    sourceLineId,
    sourceQuoteLineId,
    sourceBoqLineId,
  });
  const effectiveQuantity = moneyAdd(moneyFromInput(quantity), await acceptedQtyAdjustSum(client, contractId, addendumId, keys));
  let costUnitPrice = fromContract?.cost_unit_price || '0';
  if (costLooksMissing(costUnitPrice)) {
    const recovered = await lookupApprovedPricingCost(client, contractId, sourceQuoteLineId);
    if (recovered.status === 'ok') {
      costUnitPrice = recovered.unitCost;
    } else if (kind !== 'add') {
      throw badRequest('Original contract cost snapshot is missing or ambiguous. Review before this adjustment.');
    }
  }
  return {
    quantity,
    effectiveQuantity,
    unit_price: fromContract?.unit_price || fromQuote?.unit_price || '0',
    cost_unit_price: costUnitPrice,
    uom_id: fromContract?.uom_id || fromQuote?.uom_id || fromBoq?.uom_id || null,
    sourceLineId,
    sourceQuoteLineId,
    sourceBoqLineId,
  };
}

async function assertAddendumSourceMutations(
  client: pg.PoolClient,
  contractId: string,
  addendumId: string,
  lines: SaveAddendumLine[]
) {
  const history = await client.query<{
    adjustment_kind: string;
    quantity: string;
    source_line_id: string | null;
    source_quote_line_id: string | null;
    source_boq_line_id: string | null;
    parent_quote: string | null;
    parent_boq: string | null;
  }>(
    `select cl.adjustment_kind, cl.quantity::text as quantity,
            cl.source_line_id::text as source_line_id,
            cl.source_quote_line_id::text as source_quote_line_id,
            cl.source_boq_line_id::text as source_boq_line_id,
            src.source_quote_line_id::text as parent_quote,
            src.source_boq_line_id::text as parent_boq
       from public.contract_lines cl
       join public.contract_addenda a on a.id = cl.addendum_id
       left join public.contract_lines src on src.id = cl.source_line_id
      where cl.contract_id = $1::uuid
        and a.id <> $2::uuid
        and a.status in ('accepted', 'signed')`,
    [contractId, addendumId]
  );
  const incoming: Array<{ kind: AddendumKind; quantity: Money; keys: string[]; sourceQty: Money }> = [];
  for (const line of lines) {
    const kind = parseAddendumKind(line.kind);
    if (kind === 'add') continue;
    if (!line.sourceLineId && !line.sourceQuoteLineId && !line.sourceBoqLineId) {
      throw badRequest('Linked original item is required for this adjustment');
    }
    const source = await resolveCanonicalAddendumSource(client, contractId, addendumId, line);
    if (!source) throw badRequest('Linked original item is required for this adjustment');
    incoming.push({
      kind,
      quantity: moneyFromInput(line.quantity || '0'),
      keys: addendumSourceFingerprints(source),
      sourceQty: moneyFromInput(source.effectiveQuantity),
    });
  }
  for (let i = 0; i < incoming.length; i += 1) {
    const current = incoming[i];
    const relatedHistory = history.rows.filter((row) =>
      sourcesOverlap(current.keys, addendumSourceFingerprints(row))
    );
    const relatedIncoming = incoming.filter((row, index) => index !== i && sourcesOverlap(current.keys, row.keys));
    const historyKinds = relatedHistory.map((row) => String(row.adjustment_kind || 'add'));
    const incomingKinds = relatedIncoming.map((row) => row.kind);
    if (current.kind === 'deduct' && (historyKinds.includes('deduct') || incomingKinds.includes('deduct'))) {
      throw badRequest('This item has already been deducted');
    }
    if (current.kind === 'replace' && (historyKinds.includes('replace') || incomingKinds.includes('replace'))) {
      throw badRequest('This item has already been replaced');
    }
    if (
      (current.kind === 'replace' && incomingKinds.includes('qty_adjust')) ||
      (current.kind === 'qty_adjust' && incomingKinds.includes('replace'))
    ) {
      throw badRequest('Quantity adjustment and replacement of the same item cannot be combined');
    }
    if (historyKinds.includes('deduct') || incomingKinds.includes('deduct')) {
      throw badRequest('A deducted item cannot be adjusted again');
    }
    if (historyKinds.includes('replace') && current.kind !== 'add') {
      throw badRequest('A replaced item cannot be adjusted again');
    }
    const qtyAdjusts = [
      ...relatedIncoming.filter((row) => row.kind === 'qty_adjust').map((row) => row.quantity),
      current.kind === 'qty_adjust' ? current.quantity : '0',
    ];
    const remaining = qtyAdjusts.reduce((sum, qty) => moneyAdd(sum, qty), current.sourceQty);
    if (moneyCmp(remaining, '0') < 0) {
      throw badRequest('Quantity reduction exceeds the remaining item quantity');
    }
    if (current.kind === 'deduct' && moneyCmp(moneyAbs(current.quantity), remaining) > 0) {
      throw badRequest('Quantity reduction exceeds the remaining item quantity');
    }
  }
}

type SavedAddendumLine = {
  description: string;
  quantity: string;
  unit_price: string;
  cost_unit_price: string;
  line_sell: string;
  line_cost: string;
  adjustment_kind: string;
  source_line_id: string | null;
  source_quote_line_id: string | null;
  source_boq_line_id: string | null;
};

async function loadSavedAddendumLines(client: pg.PoolClient, addendumId: string) {
  return client.query<SavedAddendumLine>(
    `select description, quantity::text as quantity, unit_price::text as unit_price, cost_unit_price::text as cost_unit_price,
            line_sell::text as line_sell, line_cost::text as line_cost, adjustment_kind,
            source_line_id::text as source_line_id, source_quote_line_id::text as source_quote_line_id,
            source_boq_line_id::text as source_boq_line_id
       from public.contract_lines where addendum_id = $1::uuid
       order by created_at`,
    [addendumId]
  );
}

function savedLinesAsPayload(rows: SavedAddendumLine[]): SaveAddendumLine[] {
  return rows.map((row) => ({
    description: row.description,
    quantity: row.quantity,
    unitPrice: row.unit_price,
    costUnitPrice: row.cost_unit_price,
    kind: parseAddendumKind(row.adjustment_kind),
    sourceLineId: row.source_line_id,
    sourceQuoteLineId: row.source_quote_line_id,
    sourceBoqLineId: row.source_boq_line_id,
  }));
}

async function revertAddendumToDraft(client: pg.PoolClient, addendumId: string) {
  await client.query(
    `update public.contract_addenda
        set status = 'draft', approved_at = null, approved_by_user_id = null, accepted_at = null, updated_at = now()
      where id = $1::uuid`,
    [addendumId]
  );
}

async function assertStoredAddendumImpactsFresh(client: pg.PoolClient, contractId: string, addendumId: string) {
  await recoverMissingOriginalCostSnapshots(client, contractId);
  const header = await client.query<{ selling_amount: string; cost_amount: string }>(
    `select selling_amount::text as selling_amount, cost_amount::text as cost_amount
       from public.contract_addenda where id = $1::uuid`,
    [addendumId]
  );
  const saved = await loadSavedAddendumLines(client, addendumId);
  const payload = savedLinesAsPayload(saved.rows);
  await assertAddendumSourceMutations(client, contractId, addendumId, payload);
  let sell: Money = '0';
  let cost: Money = '0';
  for (const row of saved.rows) {
    const kind = parseAddendumKind(row.adjustment_kind);
    const source = await resolveCanonicalAddendumSource(client, contractId, addendumId, {
      description: row.description,
      quantity: row.quantity,
      unitPrice: row.unit_price,
      costUnitPrice: row.cost_unit_price,
      kind,
      sourceLineId: row.source_line_id,
      sourceQuoteLineId: row.source_quote_line_id,
      sourceBoqLineId: row.source_boq_line_id,
    });
    const impact = computeAddendumImpact({
      kind,
      quantity: row.quantity,
      unitPrice: row.unit_price || '0',
      costUnitPrice: row.cost_unit_price || '0',
      sourceQuantity: source ? String(source.effectiveQuantity || '0') : '0',
      sourceUnitPrice: source ? String(source.unit_price || '0') : '0',
      sourceCostUnitPrice: source ? String(source.cost_unit_price || '0') : '0',
    });
    if (moneyCmp(impact.lineSell, moneyFromInput(row.line_sell || '0')) !== 0) {
      throw conflict('Addendum financials are stale. Recalculate lines and reapprove.');
    }
    if (moneyCmp(impact.lineCost, moneyFromInput(row.line_cost || '0')) !== 0) {
      throw conflict('Addendum financials are stale. Recalculate lines and reapprove.');
    }
    sell = moneyAdd(sell, impact.lineSell);
    cost = moneyAdd(cost, impact.lineCost);
  }
  if (moneyCmp(sell, moneyFromInput(String(header.rows[0]?.selling_amount || '0'))) !== 0) {
    throw conflict('Addendum financials are stale. Recalculate lines and reapprove.');
  }
  if (moneyCmp(cost, moneyFromInput(String(header.rows[0]?.cost_amount || '0'))) !== 0) {
    throw conflict('Addendum financials are stale. Recalculate lines and reapprove.');
  }
}

export async function saveAddendumLines(
  id: string,
  linesOrPayload:
    | SaveAddendumLine[]
    | { lines: SaveAddendumLine[]; scheduleImpactDays?: string; paymentScheduleImpact?: string },
  user: AuthUser = currentUser()
) {
  await assertQuotesSchema();
  assertPermission(user, 'contracts.manage');
  const flags = quotesFinancialFlags(user);
  const payload = Array.isArray(linesOrPayload) ? { lines: linesOrPayload } : linesOrPayload;
  const lines = payload.lines;
  const meta = { scheduleImpactDays: payload.scheduleImpactDays, paymentScheduleImpact: payload.paymentScheduleImpact };
  return withTransaction(async (client) => {
    const peek = await scopedAddendum(user, id, client, false);
    await lockContractAddendumGraph(client, peek.contract_id);
    const addendum = await scopedAddendum(user, id, client, true);
    if (addendum.status !== 'draft') throw conflict('Only draft addenda can be edited');
    await recoverMissingOriginalCostSnapshots(client, addendum.contract_id);
    await assertAddendumSourceMutations(client, addendum.contract_id, addendum.id, lines);
    await client.query(`delete from public.contract_lines where addendum_id = $1::uuid`, [addendum.id]);
    let sell: Money = '0';
    let cost: Money = '0';
    for (const line of lines) {
      const kind = parseAddendumKind(line.kind);
      const description = String(line.description || '').trim();
      if (!description) throw badRequest('Addendum lines require a description');
      const hasSource = Boolean(line.sourceLineId || line.sourceQuoteLineId || line.sourceBoqLineId);
      if (kind !== 'add' && !hasSource) throw badRequest('Linked original item is required for this adjustment');
      const source = await resolveCanonicalAddendumSource(client, addendum.contract_id, addendum.id, line);
      const impact = computeAddendumImpact({
        kind,
        quantity: line.quantity,
        unitPrice: flags.sellingUpdate ? line.unitPrice : '0',
        costUnitPrice: flags.costsUpdate ? line.costUnitPrice || '0' : '0',
        sourceQuantity: source ? String(source.effectiveQuantity || '0') : '0',
        sourceUnitPrice: source ? String(source.unit_price || '0') : '0',
        sourceCostUnitPrice: source ? String(source.cost_unit_price || '0') : '0',
      });
      sell = moneyAdd(sell, impact.lineSell);
      cost = moneyAdd(cost, impact.lineCost);
      const unitPrice = flags.sellingUpdate ? moneyFromInput(line.unitPrice || '0') : '0';
      const unitCost = flags.costsUpdate ? moneyFromInput(line.costUnitPrice || '0') : '0';
      await client.query(
        `insert into public.contract_lines (
           contract_id, addendum_id, description, quantity, unit_price, cost_unit_price, line_cost, line_sell, uom_id,
           adjustment_kind, source_line_id, source_quote_line_id, source_boq_line_id
         )
         values ($1::uuid,$2::uuid,$3,$4,$5,$6,$7,$8,$9::uuid,$10,$11::uuid,$12::uuid,$13::uuid)`,
        [
          addendum.contract_id,
          addendum.id,
          description,
          impact.quantity,
          unitPrice,
          unitCost,
          impact.lineCost,
          impact.lineSell,
          line.uomId || source?.uom_id || null,
          kind,
          source?.sourceLineId || line.sourceLineId || null,
          source?.sourceQuoteLineId || line.sourceQuoteLineId || null,
          source?.sourceBoqLineId || line.sourceBoqLineId || null,
        ]
      );
    }
    const scheduleDays = meta.scheduleImpactDays != null && meta.scheduleImpactDays !== '' ? Number(meta.scheduleImpactDays) : null;
    if (scheduleDays != null && !Number.isFinite(scheduleDays)) throw badRequest('Schedule impact must be a number of days');
    await client.query(
      `update public.contract_addenda
          set selling_amount = $2, cost_amount = $3, updated_at = now(),
              schedule_impact_days = coalesce($4, schedule_impact_days),
              payment_schedule_impact = coalesce($5, payment_schedule_impact)
        where id = $1::uuid`,
      [addendum.id, sell, cost, scheduleDays, meta.paymentScheduleImpact ?? null]
    );
    noteCommittedSync({});
    return getAddendum(addendum.id, user);
  });
}

export async function getAddendum(id: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'contracts.read');
  const flags = quotesFinancialFlags(user);
  const scoped = await scopedAddendum(user, id);
  const found = await query(
    `select a.*, a.id::text, c.code as contract_code, c.contractual_amount::text as contract_amount_before,
            c.contractual_amount::text as original_amount,
            p.code as project_code, cust.full_name as customer_name,
            a.approved_at::text, a.accepted_at::text, a.created_at::text, a.schedule_impact_days::text as schedule_impact_days,
            a.payment_schedule_impact
       from public.contract_addenda a
       join public.contracts c on c.id = a.contract_id
       join public.projects p on p.id = c.project_id
       left join public.customers cust on cust.id = coalesce(c.customer_id, p.customer_id)
      where a.id = $1::uuid`,
    [scoped.id]
  );
  const header = found.rows[0];
  const acceptedImpact = await query<{ total: string }>(
    `select coalesce(sum(selling_amount), 0)::text as total
       from public.contract_addenda
      where contract_id = $1::uuid and status in ('accepted', 'signed')`,
    [header.contract_id]
  );
  const original = moneyFromInput(String(header.original_amount || '0'));
  const effective = moneyAdd(original, moneyFromInput(String(acceptedImpact.rows[0]?.total || '0')));
  const applied = header.status === 'accepted' || header.status === 'signed';
  const pending = applied ? '0' : moneyFromInput(String(header.selling_amount || '0'));
  const projected = applied ? effective : moneyAdd(effective, pending);
  const lines = await query(
    `select cl.*, cl.id::text, cl.quantity::text as quantity, cl.unit_price::text as unit_price,
            cl.cost_unit_price::text as cost_unit_price, cl.line_sell::text as line_sell, cl.line_cost::text as line_cost,
            cl.uom_id::text as uom_id, cl.source_line_id::text as source_line_id,
            cl.source_quote_line_id::text as source_quote_line_id, cl.source_boq_line_id::text as source_boq_line_id,
            u.code as uom_code
       from public.contract_lines cl
       left join public.units_of_measure u on u.id = cl.uom_id
      where cl.addendum_id = $1::uuid
      order by cl.created_at`,
    [scoped.id]
  );
  const sourceItems = await query(
    `select cl.id::text as id, 'contract' as origin, cl.description, cl.quantity::text as quantity,
            cl.unit_price::text as unit_price, cl.cost_unit_price::text as cost_unit_price,
            cl.uom_id::text as uom_id, u.code as uom_code, cl.line_sell::text as line_sell,
            coalesce(cl.item_code, '') as item_code
       from public.contract_lines cl
       left join public.units_of_measure u on u.id = cl.uom_id
      where cl.contract_id = $1::uuid
        and (cl.addendum_id is null or cl.addendum_id <> $2::uuid)
        and (
          cl.addendum_id is null
          or exists (
            select 1 from public.contract_addenda a
             where a.id = cl.addendum_id and a.status in ('accepted', 'signed')
          )
        )
      union all
      select ql.id::text as id, 'quote' as origin, ql.description, ql.quantity::text as quantity,
             ql.unit_price::text as unit_price, '0' as cost_unit_price,
             ql.uom_id::text as uom_id, u.code as uom_code, (ql.quantity * ql.unit_price)::text as line_sell,
             '' as item_code
        from public.customer_quote_lines ql
        join public.contracts c on c.accepted_quote_id = ql.quote_id
        left join public.units_of_measure u on u.id = ql.uom_id
       where c.id = $1::uuid
         and not exists (
           select 1 from public.contract_lines cl0
            where cl0.contract_id = c.id
              and cl0.addendum_id is null
              and cl0.source_quote_line_id = ql.id
         )
      union all
      select bl.id::text as id, 'boq' as origin, bl.description, bl.quantity::text as quantity,
             '0' as unit_price, '0' as cost_unit_price,
             bl.uom_id::text as uom_id, u.code as uom_code, '0' as line_sell,
             '' as item_code
        from public.boq_lines bl
        join public.customer_quotes q on q.boq_version_id = bl.boq_version_id
        join public.contracts c on c.accepted_quote_id = q.id
        left join public.units_of_measure u on u.id = bl.uom_id
       where c.id = $1::uuid
         and not exists (
           select 1 from public.contract_lines cl0
            where cl0.contract_id = c.id and cl0.source_boq_line_id = bl.id
         )
         and not exists (
           select 1 from public.customer_quote_lines ql0
            where ql0.quote_id = q.id and ql0.boq_line_id = bl.id
         )
      order by origin, description`,
    [header.contract_id, scoped.id]
  );
  const uoms = await query(`select id::text as id, code, name from public.units_of_measure order by code`);
  return {
    ...redactPricing(flags, {
      ...header,
      id: scoped.id,
      original_amount: original,
      effective_amount: effective,
      pending_impact: pending,
      projected_amount: projected,
      estimated_profit: moneySub(moneyFromInput(String(header.selling_amount || '0')), moneyFromInput(String(header.cost_amount || '0'))),
    }),
    lines: lines.rows.map((row) => redactPricing(flags, row)),
    source_items: sourceItems.rows.map((row) => redactPricing(flags, row)),
    uoms: uoms.rows,
    financial: flags,
  };
}

export async function approveAddendum(id: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'contracts.approve');
  return withTransaction(async (client) => {
    const peek = await scopedAddendum(user, id, client, false);
    await lockContractAddendumGraph(client, peek.contract_id);
    const found = await scopedAddendum(user, id, client, true);
    if (found.status !== 'draft' && found.status !== 'pending_approval') {
      throw conflict('Addendum cannot be approved from this status');
    }
    const lineCount = await client.query<{ n: string }>(
      `select count(*)::text as n from public.contract_lines where addendum_id = $1::uuid`,
      [found.id]
    );
    if (Number(lineCount.rows[0]?.n || 0) < 1) throw conflict('Cannot approve an addendum without saved lines');
    const invalid = await client.query(
      `select 1
         from public.contract_lines
        where addendum_id = $1::uuid
          and (
            btrim(coalesce(description, '')) = ''
            or (
              coalesce(adjustment_kind, 'add') <> 'add'
              and source_line_id is null
              and source_quote_line_id is null
              and source_boq_line_id is null
            )
          )
        limit 1`,
      [found.id]
    );
    if (invalid.rowCount) throw conflict('Cannot approve an addendum with invalid lines');
    await assertStoredAddendumImpactsFresh(client, found.contract_id, found.id);
    await client.query(
      `update public.contract_addenda set status = 'approved', approved_at = now(), approved_by_user_id = $2::uuid, updated_at = now() where id = $1::uuid`,
      [found.id, user.id]
    );
    noteCommittedSync({});
    return { id: found.id, status: 'approved' };
  });
}

export async function acceptAddendum(id: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  assertPermission(user, 'contracts.approve');
  let stale: HttpError | null = null;
  const result = await withTransaction(async (client) => {
    const peek = await scopedAddendum(user, id, client, false);
    await lockContractAddendumGraph(client, peek.contract_id);
    const found = await scopedAddendum(user, id, client, true);
    if (found.status !== 'approved') throw conflict('Customer acceptance requires an approved addendum');
    try {
      await assertStoredAddendumImpactsFresh(client, found.contract_id, found.id);
    } catch (error) {
      await revertAddendumToDraft(client, found.id);
      stale = error instanceof HttpError ? error : conflict('Addendum financials are stale. Recalculate lines and reapprove.');
      noteCommittedSync({});
      return { id: found.id, status: 'draft' as const };
    }
    await client.query(
      `update public.contract_addenda set status = 'accepted', accepted_at = now(), updated_at = now() where id = $1::uuid`,
      [found.id]
    );
    noteCommittedSync({});
    return { id: found.id, status: 'accepted' as const };
  });
  if (stale) throw stale;
  return result;
}

export async function quotesLookups(kind: string, q: string, user: AuthUser = currentUser()) {
  await assertQuotesSchema();
  const access = await resolveProjectAccess(user);
  const term = q.trim() ? `%${q.trim()}%` : null;
  if (kind === 'boqs') {
    assertPermission(user, 'pricing.manage');
    const pf = projectAccessSql(access, 'p', 2);
    const rows = await query(
      `select b.id::text as value, b.code as label, p.code as hint,
              cust.full_name as customer, p.code as project, p.ar_name as location,
              un.address as unit, b.handed_off_at::text as "handedOffAt", b.version_no::text as revision
         from public.boq_versions b
         join public.projects p on p.id = b.project_id
         left join public.customers cust on cust.id = p.customer_id
         left join public.units un on un.id = p.unit_id
         left join public.pricing_requests pr on pr.boq_version_id = b.id
        where b.status in ('handed_off','approved') and pr.id is null and ${pf.sql}
          and ($1::text is null or b.code ilike $1 or p.code ilike $1 or cust.full_name ilike $1)
        order by b.handed_off_at desc nulls last
        limit 40`,
      [term, ...pf.params]
    );
    return { items: rows.rows };
  }
  if (kind === 'staff') {
    assertPermission(user, 'pricing.manage');
    const rows = await query(
      `select id::text as value, coalesce(ar_name, en_name, username) as label, username as hint
         from public.users
        where is_active = true and is_root = false and is_synthetic = false
          and ($1::text is null or username ilike $1 or ar_name ilike $1 or en_name ilike $1)
        order by ar_name
        limit 40`,
      [term]
    );
    return { items: rows.rows };
  }
  if (kind === 'contracts') {
    assertPermission(user, 'contracts.read');
    const pf = projectAccessSql(access, 'p', 2);
    const rows = await query(
      `select c.id::text as value, c.code as label, cust.full_name as hint,
              cust.full_name as customer, p.code as project, un.address as unit
         from public.contracts c
         join public.projects p on p.id = c.project_id
         left join public.customers cust on cust.id = coalesce(c.customer_id, p.customer_id)
         left join public.units un on un.id = coalesce(c.unit_id, p.unit_id)
        where ${pf.sql} and c.status in ('confirmed','signed','approved')
          and ($1::text is null or c.code ilike $1 or cust.full_name ilike $1)
        order by c.created_at desc
        limit 40`,
      [term, ...pf.params]
    );
    return { items: rows.rows };
  }
  if (kind === 'pricing_versions') {
    assertPermission(user, 'quotations.manage');
    const pf = projectAccessSql(access, 'p', 2);
    const rows = await query(
      `select v.id::text as value,
              (pr.code || ' / V' || v.version_no::text) as label,
              cust.full_name as hint,
              cust.full_name as customer, p.code as project, b.code as boq
         from public.pricing_versions v
         join public.pricing_requests pr on pr.id = v.request_id
         join public.projects p on p.id = pr.project_id
         join public.boq_versions b on b.id = pr.boq_version_id
         left join public.customers cust on cust.id = pr.customer_id
         left join public.customer_quotes q on q.pricing_version_id = v.id and q.status <> 'superseded'
        where v.status = 'approved' and q.id is null and ${pf.sql}
          and ($1::text is null or pr.code ilike $1 or p.code ilike $1 or cust.full_name ilike $1)
        order by v.approved_at desc nulls last
        limit 40`,
      [term, ...pf.params]
    );
    return { items: rows.rows };
  }
  if (kind === 'quotations') {
    assertPermission(user, 'contracts.manage');
    const pf = projectAccessSql(access, 'p', 2);
    const rows = await query(
      `select q.id::text as value, q.quote_code as label, cust.full_name as hint,
              cust.full_name as customer, p.code as project
         from public.customer_quotes q
         join public.projects p on p.id = q.project_id
         left join public.customers cust on cust.id = coalesce(q.customer_id, p.customer_id)
         left join public.contracts c on c.accepted_quote_id = q.id
        where q.status = 'accepted' and c.id is null and ${pf.sql}
          and ($1::text is null or q.quote_code ilike $1 or cust.full_name ilike $1 or p.code ilike $1)
        order by q.updated_at desc
        limit 40`,
      [term, ...pf.params]
    );
    return { items: rows.rows };
  }
  if (kind === 'uoms') {
    assertPermission(user, 'contracts.read');
    const rows = await query(
      `select id::text as value, coalesce(code, name) as label, name as hint
         from public.units_of_measure
        where ($1::text is null or code ilike $1 or name ilike $1)
        order by code
        limit 80`,
      [term]
    );
    return { items: rows.rows };
  }
  throw badRequest('Unknown lookup');
}

export async function attachSignedDocument(
  entity: 'contract' | 'addendum' | 'quote',
  id: string,
  file: { originalName: string; declaredMime: string; body: Buffer },
  user: AuthUser = currentUser()
) {
  await assertQuotesSchema();
  assertPermission(user, 'contracts.manage');
  if (entity === 'contract') await scopedContract(user, id);
  else if (entity === 'addendum') await scopedAddendum(user, id);
  else await scopedQuotation(user, id);
  const stored = await storeAuthorizedFile(file);
  const fileRow = await query<{ id: string }>(
    `insert into public.files (storage_key, original_name, mime_type, byte_size, sha256, uploaded_by_user_id, scan_status)
     values ($1,$2,$3,$4,$5,$6::uuid,'pending') returning id::text`,
    [stored.storageKey, stored.originalName, stored.mimeType, stored.byteSize, stored.sha256, user.id]
  );
  noteCommittedSync({});
  return { entity, id, fileId: fileRow.rows[0]?.id || null, storageKey: stored.storageKey };
}
