import { assertPermission, hasPermission } from '../auth/authorize.js';
import { currentUser } from '../auth/context.js';
import { crmAccessSql, resolveCrmAccess } from '../auth/crm-access.js';
import type { AuthUser } from '../auth/types.js';
import { query } from '../db.js';
import { forbidden } from '../errors.js';

function grainTrunc(grain: string): string {
  if (grain === 'day') return 'day';
  if (grain === 'week') return 'week';
  if (grain === 'year') return 'year';
  return 'month';
}

export async function crmAnalytics(raw: Record<string, unknown> = {}, user: AuthUser = currentUser()) {
  assertPermission(user, 'crm.analytics.read');
  const access = resolveCrmAccess(user);
  if (access.kind === 'none') throw forbidden('Forbidden');
  const from = String(raw.from || '1970-01-01');
  const to = String(raw.to || '2999-12-31');
  const grain = grainTrunc(String(raw.grain || 'month'));
  const campaignId = raw.campaignId ? String(raw.campaignId) : null;
  const customerAll = crmAccessSql(access, 'c.assigned_user_id', 1);
  const customerDated = crmAccessSql(access, 'c.assigned_user_id', 3);
  const leadDated = crmAccessSql(access, 'l.assigned_user_id', 4);
  const leadFollow = crmAccessSql(access, 'l.assigned_user_id', 3);
  const leadParams = [from, to, campaignId, ...leadDated.params];

  const uniqueCustomers = await query<{ n: string }>(
    `select count(*)::text as n
     from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and not exists (select 1 from public.legacy_lead_customer_map m where m.customer_id = c.id and m.ambiguous)
       and ${customerAll.sql}`,
    customerAll.params
  );
  const lifecycle = await query<{ status: string; n: string }>(
    `select c.status, count(*)::text as n
     from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and not exists (select 1 from public.legacy_lead_customer_map m where m.customer_id = c.id and m.ambiguous)
       and ${customerAll.sql}
     group by c.status`,
    customerAll.params
  );
  const newlyRegistered = await query<{ n: string }>(
    `select count(*)::text as n
     from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and c.created_at >= $1::timestamptz and c.created_at < $2::timestamptz
       and ${customerDated.sql}`,
    [from, to, ...customerDated.params]
  );
  const cohortLeads = await query<{ n: string }>(
    `select count(*)::text as n from public.leads l
     where l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       and ${leadDated.sql}`,
    leadParams
  );
  const cohortConverted = await query<{ n: string }>(
    `select count(*)::text as n from public.leads l
     where l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz
       and l.status = 'contracted'
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       and ${leadDated.sql}`,
    leadParams
  );
  const periodConversions = await query<{ n: string }>(
    `select count(*)::text as n
     from public.lead_conversion_events e
     join public.leads l on l.id = e.lead_id
     where e.occurred_at >= $1::timestamptz and e.occurred_at < $2::timestamptz
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       and ${leadDated.sql}`,
    leadParams
  );
  const lostLeads = await query<{ n: string }>(
    `select count(*)::text as n from public.leads l
     where l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz
       and l.status = 'lost'
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       and ${leadDated.sql}`,
    leadParams
  );
  const newlyAcquired = await query<{ n: string }>(
    `select count(*)::text as n from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and c.first_converted_at >= $1::timestamptz and c.first_converted_at < $2::timestamptz
       and ${customerDated.sql}`,
    [from, to, ...customerDated.params]
  );
  const returningCustomers = await query<{ n: string }>(
    `select count(*)::text as n from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and c.first_converted_at is not null and c.first_converted_at < $1::timestamptz
       and (
         exists (select 1 from public.leads l where l.customer_id = c.id and l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz)
         or exists (select 1 from public.lead_conversion_events e where e.customer_id = c.id and e.occurred_at >= $1::timestamptz and e.occurred_at < $2::timestamptz)
       )
       and ${customerDated.sql}`,
    [from, to, ...customerDated.params]
  );
  const repeatInquiries = await query<{ n: string }>(
    `select count(*)::text as n from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and (select count(*) from public.leads l where l.customer_id = c.id) >= 2
       and ${customerAll.sql}`,
    customerAll.params
  );
  const repeatContracts = await query<{ n: string }>(
    `select count(*)::text as n from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and (select count(*) from public.lead_conversion_events e where e.customer_id = c.id) >= 2
       and ${customerAll.sql}`,
    customerAll.params
  );
  const multipleProjects = await query<{ n: string }>(
    `select count(*)::text as n from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and (select count(*) from public.projects p where p.customer_id = c.id and p.commercial_status = 'contracted') >= 2
       and ${customerAll.sql}`,
    customerAll.params
  );
  const followUps = await query<{ completed: string; overdue: string }>(
    `select
        count(*) filter (where f.status = 'completed' and f.completed_at >= $1::timestamptz and f.completed_at < $2::timestamptz)::text as completed,
        count(*) filter (where f.status = 'scheduled' and f.follow_date < current_date)::text as overdue
     from public.lead_follow_ups f
     join public.leads l on l.id = f.lead_id
     where ${leadFollow.sql}`,
    [from, to, ...leadFollow.params]
  );
  const bySource = await query<{ source: string; n: string }>(
    `select coalesce(l.source, 'unspecified') as source, count(*)::text as n
     from public.leads l
     where l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       and ${leadDated.sql}
     group by 1 order by 2 desc`,
    leadParams
  );
  const byEmployee = await query<{ assigned_user_id: string | null; n: string }>(
    `select l.assigned_user_id::text, count(*)::text as n
     from public.leads l
     where l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       and ${leadDated.sql}
     group by 1 order by 2 desc`,
    leadParams
  );
  const byCampaign = await query<{ campaign_id: string | null; captured: string; contracted: string }>(
    `select l.campaign_id::text,
            count(*)::text as captured,
            count(*) filter (where l.status = 'contracted')::text as contracted
     from public.leads l
     where l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       and ${leadDated.sql}
     group by 1`,
    leadParams
  );
  const trend = await query<{ bucket: string; captured: string; contracted: string }>(
    `select date_trunc('${grain}', l.created_at)::date::text as bucket,
            count(*)::text as captured,
            count(*) filter (where l.status = 'contracted')::text as contracted
     from public.leads l
     where l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       and ${leadDated.sql}
     group by 1 order by 1`,
    leadParams
  );
  const periodTrend = await query<{ bucket: string; n: string }>(
    `select date_trunc('${grain}', e.occurred_at)::date::text as bucket, count(*)::text as n
     from public.lead_conversion_events e
     join public.leads l on l.id = e.lead_id
     where e.occurred_at >= $1::timestamptz and e.occurred_at < $2::timestamptz
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       and ${leadDated.sql}
     group by 1 order by 1`,
    leadParams
  );

  const cohortCaptured = Number(cohortLeads.rows[0]?.n || 0);
  const cohortContracted = Number(cohortConverted.rows[0]?.n || 0);
  const conversionRate = cohortCaptured === 0 ? null : cohortContracted / cohortCaptured;

  const canFinance = hasPermission(user, 'advertising.financials.read');
  let costPerLead: string | null = null;
  let costPerAcquiredCustomer: string | null = null;
  if (canFinance) {
    const campaignFilter = crmAccessSql(access, 'c.owner_user_id', 4);
    const acquired = Number(newlyAcquired.rows[0]?.n || 0);
    const spend = await query<{ cost_per_lead: string | null; cost_per_acquired: string | null }>(
      `select
         case when $2::int = 0 then null else (sum(c.actual_spend) / $2::numeric)::text end as cost_per_lead,
         case when $3::int = 0 then null else (sum(c.actual_spend) / $3::numeric)::text end as cost_per_acquired
       from public.ad_campaigns c
       where c.archived_at is null
         and c.actual_spend is not null
         and ($1::uuid is null or c.id = $1::uuid)
         and ${campaignFilter.sql}`,
      [campaignId, cohortCaptured, acquired, ...campaignFilter.params]
    );
    costPerLead = spend.rows[0]?.cost_per_lead ?? null;
    costPerAcquiredCustomer = spend.rows[0]?.cost_per_acquired ?? null;
  }

  const statusMap = Object.fromEntries(lifecycle.rows.map((row) => [row.status, Number(row.n)]));

  return {
    range: { from, to, grain },
    uniqueCustomers: Number(uniqueCustomers.rows[0]?.n || 0),
    potentialCustomers: statusMap.potential || 0,
    actualCustomers: statusMap.actual || 0,
    notConvertedCustomers: statusMap.not_converted || 0,
    newlyRegistered: Number(newlyRegistered.rows[0]?.n || 0),
    totalLeadsInCohort: cohortCaptured,
    convertedLeadsInCohort: cohortContracted,
    leadConversionRate: conversionRate,
    periodConversions: Number(periodConversions.rows[0]?.n || 0),
    lostLeadsInCohort: Number(lostLeads.rows[0]?.n || 0),
    newlyAcquiredCustomers: Number(newlyAcquired.rows[0]?.n || 0),
    returningCustomers: Number(returningCustomers.rows[0]?.n || 0),
    repeatInquiries: Number(repeatInquiries.rows[0]?.n || 0),
    repeatContracts: Number(repeatContracts.rows[0]?.n || 0),
    customersWithMultipleContractedProjects: Number(multipleProjects.rows[0]?.n || 0),
    followUpsCompleted: Number(followUps.rows[0]?.completed || 0),
    followUpsOverdue: Number(followUps.rows[0]?.overdue || 0),
    leadsBySource: bySource.rows,
    leadsByEmployee: byEmployee.rows,
    campaignConversion: byCampaign.rows.map((row) => ({
      campaignId: row.campaign_id,
      captured: Number(row.captured),
      contractedInCohort: Number(row.contracted),
      conversionRate: Number(row.captured) === 0 ? null : Number(row.contracted) / Number(row.captured),
    })),
    trend: trend.rows.map((row) => ({
      ...row,
      periodConversions: periodTrend.rows.find((item) => item.bucket === row.bucket)?.n || '0',
    })),
    formulas: {
      leadConversionRate: 'convertedLeadsInCohort / totalLeadsInCohort (same capture window)',
      periodConversions: 'lead_conversion_events.occurred_at in range',
      newlyAcquiredCustomers: 'customers.first_converted_at in range',
      returningCustomers: 'first_converted_at before range and activity in range',
      multipleProjects: 'count of contracted projects >= 2 (preliminary excluded)',
    },
    ...(canFinance ? { costPerLead, costPerAcquiredCustomer } : {}),
  };
}
