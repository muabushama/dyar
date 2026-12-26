import type pg from 'pg';
import { writeAudit } from '../auth/audit.js';
import { assertPermission, hasPermission, resolveProjectAccess } from '../auth/authorize.js';
import { assertAssignedVisible } from '../auth/crm-access.js';
import { projectAccessSql } from '../auth/quotes-access.js';
import type { AuthUser } from '../auth/types.js';
import { withTransaction } from '../db.js';
import { badRequest, forbidden, notFound } from '../errors.js';
import { isQuotesSchemaReady } from './quotes-schema.js';

type Client = pg.PoolClient;

export type ConversionSource = 'crm_legacy' | 'quotes_contract';

export type ConversionResult = {
  conversion: { id?: string; leadId: string; projectId: string; occurredAt?: string };
  reused: boolean;
};

async function notify(client: Client, module: string, arText: string, enText: string): Promise<void> {
  const code = `N-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
  await client.query(
    `insert into public.notifications (code, ar_text, en_text, time_ar, time_en, module, is_read)
     values ($1,$2,$3,'الآن','just now',$4,false)`,
    [code, arText, enText, module]
  );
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

async function assertProjectInScope(
  client: Client,
  user: AuthUser,
  projectId: string | null | undefined
): Promise<void> {
  if (!projectId) throw forbidden('Forbidden');
  const access = await resolveProjectAccess(user);
  if (access.kind === 'all') return;
  if (access.kind === 'none') throw forbidden('Forbidden');
  const pf = projectAccessSql(access, 'p', 2);
  const found = await client.query(
    `select p.id::text from public.projects p where (p.id::text = $1 or p.uid::text = $1 or p.code = $1) and ${pf.sql}`,
    [projectId, ...pf.params]
  );
  if (!found.rows[0]) throw forbidden('Forbidden');
}

async function assertPhase5ContractGate(
  client: Client,
  lead: { id: string; preliminary_project_id: string | null },
  source: ConversionSource,
  identity?: { contractId?: string; quoteId?: string; projectId?: string }
): Promise<{ contractId: string; quoteId: string; projectId: string }> {
  if (source !== 'quotes_contract') {
    throw badRequest(
      'Commercial conversion requires an accepted quotation and a signed or approved contract. Use POST /api/quotes/contracts/:id/confirm.'
    );
  }
  const contractId = identity?.contractId?.trim();
  const quoteId = identity?.quoteId?.trim();
  const projectId = identity?.projectId?.trim() || lead.preliminary_project_id || '';
  if (!contractId || !quoteId || !projectId) {
    throw badRequest('Conversion requires exact contract, quotation, lead, and project identity');
  }
  if (lead.preliminary_project_id && lead.preliminary_project_id !== projectId) {
    throw badRequest('Conversion project does not match the lead preliminary project');
  }
  const gate = await client.query<{ id: string; status: string; quote_id: string; project_id: string }>(
    `select c.id::text, c.status, q.id::text as quote_id, c.project_id::text
       from public.contracts c
       join public.customer_quotes q on q.id = c.accepted_quote_id
      where c.lead_id = $1::bigint
        and c.project_id = $2::bigint
        and (c.id::text = $3 or c.code = $3)
        and (q.id::text = $4 or q.quote_code = $4)
        and q.status = 'accepted'
        and c.status in ('approved', 'signed', 'confirmed')
      for update of c`,
    [lead.id, projectId, contractId, quoteId]
  );
  if (!gate.rows[0]) {
    throw badRequest('Confirm only after an accepted quotation and an approved or signed contract on the preliminary project');
  }
  return { contractId: gate.rows[0].id, quoteId: gate.rows[0].quote_id, projectId: gate.rows[0].project_id };
}

/**
 * Single conversion writer. Historical lead_conversion_events are reused.
 * When 012 is present, new conversions require accepted quote + contract (never CRM shortcut).
 */
export async function applyLeadCommercialConversion(input: {
  leadId: string;
  user: AuthUser;
  source: ConversionSource;
  client?: Client;
  contractId?: string;
  quoteId?: string;
  projectId?: string;
}): Promise<ConversionResult> {
  const run = async (client: Client): Promise<ConversionResult> => {
    const lead = await client.query<{
      id: string;
      code: string;
      status: string;
      assigned_user_id: string | null;
      customer_id: string | null;
      preliminary_project_id: string | null;
      converted_project_id: string | null;
    }>(
      `select id::text, code, status, assigned_user_id::text, customer_id::text,
              preliminary_project_id::text, converted_project_id::text
         from public.leads where id::text = $1 or code = $1 for update`,
      [input.leadId]
    );
    const row = lead.rows[0];
    if (!row) throw notFound('Lead', input.leadId);
    if (!row.customer_id) throw badRequest('Lead is not linked to a customer');

    await assertAssignedVisible(client, input.user, row.assigned_user_id);
    const existing = await client.query<{ id: string; project_id: string; occurred_at: string }>(
      `select id::text, project_id::text, occurred_at::text from public.lead_conversion_events where lead_id = $1::bigint`,
      [row.id]
    );
    const scopedProject = existing.rows[0]?.project_id || row.preliminary_project_id || input.projectId || null;
    await assertProjectInScope(client, input.user, scopedProject);

    if (existing.rows[0]) {
      if (input.projectId && input.projectId !== existing.rows[0].project_id) {
        throw badRequest('Conversion identity does not match the historical project');
      }
      if (input.contractId || input.quoteId) {
        await assertPhase5ContractGate(client, row, 'quotes_contract', {
          contractId: input.contractId,
          quoteId: input.quoteId,
          projectId: existing.rows[0].project_id,
        });
      }
      return {
        conversion: {
          id: existing.rows[0].id,
          leadId: row.id,
          projectId: existing.rows[0].project_id,
          occurredAt: existing.rows[0].occurred_at,
        },
        reused: true,
      };
    }

    const phase5 = await isQuotesSchemaReady();
    if (phase5) {
      if (!hasPermission(input.user, 'contracts.approve') && !hasPermission(input.user, 'leads.convert')) {
        throw forbidden('Forbidden');
      }
      if (input.source === 'quotes_contract') {
        assertPermission(input.user, 'contracts.approve');
      }
      const gate = await assertPhase5ContractGate(client, row, input.source, {
        contractId: input.contractId,
        quoteId: input.quoteId,
        projectId: input.projectId || row.preliminary_project_id || undefined,
      });
      if (row.preliminary_project_id && gate.projectId !== row.preliminary_project_id) {
        throw badRequest('Conversion identity mismatch');
      }
    } else {
      assertPermission(input.user, 'leads.convert');
    }

    const projectId = row.preliminary_project_id;
    if (!projectId) throw badRequest('Initialize a preliminary project before confirming a contract');

    await client.query(
      `update public.projects set commercial_status = 'contracted', updated_at = now() where id = $1::bigint`,
      [projectId]
    );
    const inserted = await client.query<{ id: string; occurred_at: string }>(
      `insert into public.lead_conversion_events (lead_id, customer_id, project_id, actor_user_id)
       values ($1::bigint,$2::uuid,$3::bigint,$4)
       returning id::text, occurred_at::text`,
      [row.id, row.customer_id, projectId, input.user.id]
    );
    await client.query(
      `update public.leads
          set status = 'contracted', converted_at = now(), converted_project_id = $2::bigint, updated_at = now()
        where id = $1::bigint`,
      [row.id, projectId]
    );
    await writeLeadHistory(client, row.id, row.code, row.status, 'contracted', input.user.id, 'contract_confirmed');
    const customer = await client.query<{ status: string; first_converted_at: string | null }>(
      `select status, first_converted_at::text from public.customers where id = $1::uuid for update`,
      [row.customer_id]
    );
    if (!customer.rows[0]?.first_converted_at) {
      await client.query(
        `update public.customers
            set status = 'actual', first_converted_at = now(), first_conversion_lead_id = $2::bigint, updated_at = now()
          where id = $1::uuid`,
        [row.customer_id, row.id]
      );
      await client.query(
        `insert into public.customer_status_history (customer_id, lead_id, old_status, new_status, changed_by_user_id, reason)
         values ($1::uuid,$2::bigint,$3,'actual',$4,'contract_confirmed')`,
        [row.customer_id, row.id, customer.rows[0]?.status || 'potential', input.user.id]
      );
    } else if (customer.rows[0].status !== 'actual') {
      await client.query(`update public.customers set status = 'actual', updated_at = now() where id = $1::uuid`, [
        row.customer_id,
      ]);
    }
    await notify(client, 'tech', `تم تأكيد تعاقد ${row.code}`, `Contract confirmed for ${row.code}`);
    await writeAudit({
      actorUserId: input.user.id,
      action: 'leads.confirm_contract',
      module: 'leads',
      entityType: 'lead_conversion_events',
      entityId: row.id,
    });
    return {
      conversion: {
        id: inserted.rows[0]?.id,
        leadId: row.id,
        projectId,
        occurredAt: inserted.rows[0]?.occurred_at,
      },
      reused: false,
    };
  };

  if (input.client) return run(input.client);
  return withTransaction((client) => run(client));
}
