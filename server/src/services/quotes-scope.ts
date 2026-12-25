import type pg from 'pg';
import { resolveProjectAccess } from '../auth/authorize.js';
import { projectAccessSql } from '../auth/quotes-access.js';
import type { AuthUser } from '../auth/types.js';
import { query } from '../db.js';
import { notFound } from '../errors.js';

type Client = pg.PoolClient;

async function run<T extends pg.QueryResultRow>(
  client: Client | null,
  text: string,
  params: unknown[]
): Promise<pg.QueryResult<T>> {
  return client ? client.query<T>(text, params) : query<T>(text, params);
}

export async function scopedPricingRequest(
  user: AuthUser,
  id: string,
  client: Client | null = null,
  forUpdate = false
) {
  const access = await resolveProjectAccess(user);
  const pf = projectAccessSql(access, 'p', 2);
  const lock = forUpdate && client ? ' for update of pr' : '';
  const found = await run<{
    id: string;
    status: string;
    code: string;
    boq_version_id: string;
    project_id: string;
    assigned_user_id: string | null;
    customer_id: string | null;
    lead_id: string | null;
    priority: string;
    due_on: string | null;
    notes: string;
  }>(
    client,
    `select pr.id::text, pr.status, pr.code, pr.boq_version_id::text, pr.project_id::text,
            pr.assigned_user_id::text, pr.customer_id::text, pr.lead_id::text, pr.priority, pr.due_on::text, pr.notes
       from public.pricing_requests pr
       join public.projects p on p.id = pr.project_id
      where (pr.id::text = $1 or pr.code = $1) and ${pf.sql}${lock}`,
    [id, ...pf.params]
  );
  if (!found.rows[0]) throw notFound('PricingRequest', id);
  return found.rows[0];
}

export async function scopedPricingVersion(
  user: AuthUser,
  id: string,
  client: Client | null = null,
  forUpdate = false
) {
  const access = await resolveProjectAccess(user);
  const pf = projectAccessSql(access, 'p', 2);
  const lock = forUpdate && client ? ' for update of pv' : '';
  const found = await run<{
    id: string;
    status: string;
    request_id: string;
    version_no: string;
    project_id: string;
  }>(
    client,
    `select pv.id::text, pv.status, pv.request_id::text, pv.version_no::text, pr.project_id::text
       from public.pricing_versions pv
       join public.pricing_requests pr on pr.id = pv.request_id
       join public.projects p on p.id = pr.project_id
      where pv.id::text = $1 and ${pf.sql}${lock}`,
    [id, ...pf.params]
  );
  if (!found.rows[0]) throw notFound('PricingVersion', id);
  return found.rows[0];
}

export async function scopedQuotation(
  user: AuthUser,
  id: string,
  client: Client | null = null,
  forUpdate = false
) {
  const access = await resolveProjectAccess(user);
  const pf = projectAccessSql(access, 'p', 2);
  const found = await run<{
    id: string;
    status: string;
    project_id: string;
    customer_id: string | null;
    lead_id: string | null;
    quote_code: string;
    selling_total: string;
    currency: string;
  }>(
    client,
    `select q.id::text, q.status, q.project_id::text, q.customer_id::text, q.lead_id::text,
            q.quote_code, q.selling_total::text, q.currency
       from public.customer_quotes q
       join public.projects p on p.id = q.project_id
      where (q.id::text = $1 or q.quote_code = $1) and ${pf.sql}
      order by q.revision_no desc
      limit 1`,
    [id, ...pf.params]
  );
  if (!found.rows[0]) throw notFound('Quotation', id);
  if (forUpdate && client) {
    await client.query(`select id from public.customer_quotes where id = $1::uuid for update`, [found.rows[0].id]);
  }
  return found.rows[0];
}

export async function scopedContract(
  user: AuthUser,
  id: string,
  client: Client | null = null,
  forUpdate = false
) {
  const access = await resolveProjectAccess(user);
  const pf = projectAccessSql(access, 'p', 2);
  const lock = forUpdate && client ? ' for update of c' : '';
  const found = await run<{
    id: string;
    status: string;
    code: string;
    project_id: string;
    lead_id: string | null;
    customer_id: string | null;
    accepted_quote_id: string | null;
    contractual_amount: string;
    signed_document_version_id: string | null;
  }>(
    client,
    `select c.id::text, c.status, c.code, c.project_id::text, c.lead_id::text, c.customer_id::text,
            c.accepted_quote_id::text, c.contractual_amount::text, c.signed_document_version_id::text
       from public.contracts c
       join public.projects p on p.id = c.project_id
      where (c.id::text = $1 or c.code = $1) and ${pf.sql}${lock}`,
    [id, ...pf.params]
  );
  if (!found.rows[0]) throw notFound('Contract', id);
  return found.rows[0];
}

export async function scopedAddendum(
  user: AuthUser,
  id: string,
  client: Client | null = null,
  forUpdate = false
) {
  const access = await resolveProjectAccess(user);
  const pf = projectAccessSql(access, 'p', 2);
  const lock = forUpdate && client ? ' for update of a' : '';
  const found = await run<{
    id: string;
    status: string;
    contract_id: string;
    project_id: string;
    selling_amount: string;
  }>(
    client,
    `select a.id::text, a.status, a.contract_id::text, c.project_id::text, a.selling_amount::text
       from public.contract_addenda a
       join public.contracts c on c.id = a.contract_id
       join public.projects p on p.id = c.project_id
      where a.id::text = $1 and ${pf.sql}${lock}`,
    [id, ...pf.params]
  );
  if (!found.rows[0]) throw notFound('Addendum', id);
  return found.rows[0];
}
