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
  const source = raw.source ? String(raw.source) : null;
  const customerType = raw.customerType ? String(raw.customerType) : null;
  const lifecycleStatus = raw.status ? String(raw.status) : null;
  const assignedUserId = raw.assignedUserId ? String(raw.assignedUserId) : null;
  const leadStatus = raw.leadStatus ? String(raw.leadStatus) : null;
  const platform = raw.platform ? String(raw.platform) : null;
  const unitType = raw.unitType ? String(raw.unitType) : null;
  const location = raw.location ? String(raw.location) : null;
  const finishingStatus = raw.finishingStatus ? String(raw.finishingStatus) : null;
  const customerAll = crmAccessSql(access, 'c.assigned_user_id', 1);
  const customerDated = crmAccessSql(access, 'c.assigned_user_id', 3);
  const leadDated = crmAccessSql(access, 'l.assigned_user_id', 4);
  const leadFollow = crmAccessSql(access, 'l.assigned_user_id', 3);
  const leadParams = [from, to, campaignId, ...leadDated.params];
  const extraLeadFilters = `
       and ($${leadDated.next}::text is null or l.source = $${leadDated.next})
       and ($${leadDated.next + 1}::text is null or l.status = $${leadDated.next + 1})
       and ($${leadDated.next + 2}::uuid is null or l.assigned_user_id = $${leadDated.next + 2}::uuid)
       and ($${leadDated.next + 3}::text is null or exists (
         select 1 from public.ad_campaigns camp where camp.id = l.campaign_id and camp.platform = $${leadDated.next + 3}
       ))
       and ($${leadDated.next + 4}::text is null or exists (
         select 1 from public.units u where u.id = l.unit_id and u.unit_type = $${leadDated.next + 4}
       ))
       and ($${leadDated.next + 5}::text is null or l.ar_loc ilike '%' || $${leadDated.next + 5} || '%' or l.en_loc ilike '%' || $${leadDated.next + 5} || '%')
       and ($${leadDated.next + 6}::text is null or l.ar_finish = $${leadDated.next + 6} or l.en_finish = $${leadDated.next + 6})
  `;
  const extraLeadParams = [source, leadStatus, assignedUserId, platform, unitType, location, finishingStatus];
  const datedLeadParams = [...leadParams, ...extraLeadParams];

  const customerExtraStart = customerAll.next;
  const customerExtraSql = `
       and ($${customerExtraStart}::text is null or c.customer_type = $${customerExtraStart})
       and ($${customerExtraStart + 1}::text is null or c.status = $${customerExtraStart + 1})
       and ($${customerExtraStart + 2}::text is null or c.source = $${customerExtraStart + 2})
       and ($${customerExtraStart + 3}::uuid is null or c.assigned_user_id = $${customerExtraStart + 3}::uuid)
       and ($${customerExtraStart + 4}::uuid is null or c.campaign_id = $${customerExtraStart + 4}::uuid
            or exists (select 1 from public.leads l where l.customer_id = c.id and l.campaign_id = $${customerExtraStart + 4}::uuid))
       and ($${customerExtraStart + 5}::text is null or exists (
         select 1 from public.units u where u.customer_id = c.id and u.archived_at is null and u.unit_type = $${customerExtraStart + 5}
       ))
       and ($${customerExtraStart + 6}::text is null or exists (
         select 1 from public.units u where u.customer_id = c.id and u.archived_at is null
           and (u.area_name ilike '%' || $${customerExtraStart + 6} || '%' or u.address ilike '%' || $${customerExtraStart + 6} || '%')
       ))
       and ($${customerExtraStart + 7}::text is null or exists (
         select 1 from public.units u where u.customer_id = c.id and u.archived_at is null and u.finishing_status = $${customerExtraStart + 7}
       ))
  `;
  const customerExtraParams = [customerType, lifecycleStatus, source, assignedUserId, campaignId, unitType, location, finishingStatus];
  const customerAllParams = [...customerAll.params, ...customerExtraParams];
  const customerDatedExtraStart = customerDated.next;
  const customerDatedExtraSql = `
       and ($${customerDatedExtraStart}::text is null or c.customer_type = $${customerDatedExtraStart})
       and ($${customerDatedExtraStart + 1}::text is null or c.status = $${customerDatedExtraStart + 1})
       and ($${customerDatedExtraStart + 2}::text is null or c.source = $${customerDatedExtraStart + 2})
       and ($${customerDatedExtraStart + 3}::uuid is null or c.assigned_user_id = $${customerDatedExtraStart + 3}::uuid)
       and ($${customerDatedExtraStart + 4}::uuid is null or c.campaign_id = $${customerDatedExtraStart + 4}::uuid
            or exists (select 1 from public.leads l where l.customer_id = c.id and l.campaign_id = $${customerDatedExtraStart + 4}::uuid))
  `;
  const customerDatedParams = [from, to, ...customerDated.params, ...customerExtraParams.slice(0, 5)];

  const uniqueCustomers = await query<{ n: string }>(
    `select count(*)::text as n
     from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and not exists (select 1 from public.legacy_lead_customer_map m where m.customer_id = c.id and m.ambiguous)
       and ${customerAll.sql}
       ${customerExtraSql}`,
    customerAllParams
  );
  const lifecycle = await query<{ status: string; n: string }>(
    `select c.status, count(*)::text as n
     from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and not exists (select 1 from public.legacy_lead_customer_map m where m.customer_id = c.id and m.ambiguous)
       and ${customerAll.sql}
       ${customerExtraSql}
     group by c.status`,
    customerAllParams
  );
  const newlyRegistered = await query<{ n: string }>(
    `select count(*)::text as n
     from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and c.created_at >= $1::timestamptz and c.created_at < $2::timestamptz
       and ${customerDated.sql}
       ${customerDatedExtraSql}`,
    customerDatedParams
  );
  const cohortLeads = await query<{ n: string }>(
    `select count(*)::text as n from public.leads l
     where l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       ${extraLeadFilters}
       and ${leadDated.sql}`,
    datedLeadParams
  );
  const cohortConverted = await query<{ n: string }>(
    `select count(*)::text as n from public.leads l
     where l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz
       and l.status = 'contracted'
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       ${extraLeadFilters}
       and ${leadDated.sql}`,
    datedLeadParams
  );
  const periodConversions = await query<{ n: string }>(
    `select count(*)::text as n
     from public.lead_conversion_events e
     join public.leads l on l.id = e.lead_id
     where e.occurred_at >= $1::timestamptz and e.occurred_at < $2::timestamptz
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       ${extraLeadFilters}
       and ${leadDated.sql}`,
    datedLeadParams
  );
  const lostLeads = await query<{ n: string }>(
    `select count(*)::text as n from public.leads l
     where l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz
       and l.status = 'lost'
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       ${extraLeadFilters}
       and ${leadDated.sql}`,
    datedLeadParams
  );
  const newlyAcquired = await query<{ n: string }>(
    `select count(*)::text as n from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and c.first_converted_at >= $1::timestamptz and c.first_converted_at < $2::timestamptz
       and ${customerDated.sql}
       ${customerDatedExtraSql}`,
    customerDatedParams
  );
  const returningCustomers = await query<{ n: string }>(
    `select count(*)::text as n from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and c.first_converted_at is not null and c.first_converted_at < $1::timestamptz
       and (
         exists (select 1 from public.leads l where l.customer_id = c.id and l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz)
         or exists (select 1 from public.lead_conversion_events e where e.customer_id = c.id and e.occurred_at >= $1::timestamptz and e.occurred_at < $2::timestamptz)
       )
       and ${customerDated.sql}
       ${customerDatedExtraSql}`,
    customerDatedParams
  );
  const repeatInquiries = await query<{ n: string }>(
    `select count(*)::text as n from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and (select count(*) from public.leads l where l.customer_id = c.id) >= 2
       and ${customerAll.sql}
       ${customerExtraSql}`,
    customerAllParams
  );
  const repeatContracts = await query<{ n: string }>(
    `select count(*)::text as n from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and (select count(*) from public.lead_conversion_events e where e.customer_id = c.id) >= 2
       and ${customerAll.sql}
       ${customerExtraSql}`,
    customerAllParams
  );
  const multipleProjects = await query<{ n: string }>(
    `select count(*)::text as n from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and (select count(*) from public.projects p where p.customer_id = c.id and p.commercial_status = 'contracted') >= 2
       and ${customerAll.sql}
       ${customerExtraSql}`,
    customerAllParams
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
       ${extraLeadFilters}
       and ${leadDated.sql}
     group by 1 order by 2 desc`,
    datedLeadParams
  );
  const byEmployee = await query<{ assigned_user_id: string | null; n: string }>(
    `select l.assigned_user_id::text, count(*)::text as n
     from public.leads l
     where l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       ${extraLeadFilters}
       and ${leadDated.sql}
     group by 1 order by 2 desc`,
    datedLeadParams
  );
  const byCampaign = await query<{ campaign_id: string | null; campaign_name: string | null; captured: string; contracted: string }>(
    `select l.campaign_id::text, camp.name as campaign_name,
            count(*)::text as captured,
            count(*) filter (where l.status = 'contracted')::text as contracted
     from public.leads l
     left join public.ad_campaigns camp on camp.id = l.campaign_id
     where l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       ${extraLeadFilters}
       and ${leadDated.sql}
     group by 1, 2`,
    datedLeadParams
  );
  const trend = await query<{ bucket: string; captured: string; contracted: string }>(
    `select date_trunc('${grain}', l.created_at)::date::text as bucket,
            count(*)::text as captured,
            count(*) filter (where l.status = 'contracted')::text as contracted
     from public.leads l
     where l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       ${extraLeadFilters}
       and ${leadDated.sql}
     group by 1 order by 1`,
    datedLeadParams
  );
  const periodTrend = await query<{ bucket: string; n: string }>(
    `select date_trunc('${grain}', e.occurred_at)::date::text as bucket, count(*)::text as n
     from public.lead_conversion_events e
     join public.leads l on l.id = e.lead_id
     where e.occurred_at >= $1::timestamptz and e.occurred_at < $2::timestamptz
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       ${extraLeadFilters}
       and ${leadDated.sql}
     group by 1 order by 1`,
    datedLeadParams
  );
  const classification = await query<{ customer_type: string | null; n: string }>(
    `select c.customer_type, count(*)::text as n
     from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and ${customerAll.sql}
       ${customerExtraSql}
     group by 1 order by 2 desc`,
    customerAllParams
  );
  const acquisitionTrend = await query<{ bucket: string; n: string }>(
    `select date_trunc('${grain}', c.created_at)::date::text as bucket, count(*)::text as n
     from public.customers c
     where c.archived_at is null and c.merged_into_id is null
       and c.created_at >= $1::timestamptz and c.created_at < $2::timestamptz
       and ${customerDated.sql}
       ${customerDatedExtraSql}
     group by 1 order by 1`,
    customerDatedParams
  );
  const unitTypes = await query<{ unit_type: string; n: string }>(
    `select u.unit_type, count(*)::text as n
     from public.units u
     join public.customers c on c.id = u.customer_id
     where u.archived_at is null and c.archived_at is null and ${customerAll.sql}
       ${customerExtraSql}
     group by 1 order by 2 desc`,
    customerAllParams
  );
  const locations = await query<{ area_name: string | null; n: string }>(
    `select coalesce(u.area_name, u.address) as area_name, count(*)::text as n
     from public.units u
     join public.customers c on c.id = u.customer_id
     where u.archived_at is null and c.archived_at is null and ${customerAll.sql}
       ${customerExtraSql}
     group by 1 order by 2 desc
     limit 20`,
    customerAllParams
  );
  const finishing = await query<{ finishing_status: string | null; n: string }>(
    `select u.finishing_status, count(*)::text as n
     from public.units u
     join public.customers c on c.id = u.customer_id
     where u.archived_at is null and c.archived_at is null and ${customerAll.sql}
       ${customerExtraSql}
     group by 1 order by 2 desc`,
    customerAllParams
  );
  const funnel = await query<{ status: string; n: string }>(
    `select l.status, count(*)::text as n
     from public.leads l
     where l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz
       and ($3::uuid is null or l.campaign_id = $3::uuid)
       ${extraLeadFilters}
       and ${leadDated.sql}
     group by 1
     order by case l.status
       when 'new' then 1
       when 'visit' then 2
       when 'drawings' then 3
       when 'negotiation' then 4
       when 'contracted' then 5
       when 'lost' then 6
       else 9
     end, l.status`,
    datedLeadParams
  );
  const contractedProjects = await query<{ n: string }>(
    `select count(*)::text as n from public.projects p
     where p.commercial_status = 'contracted'`
  );

  const cohortCaptured = Number(cohortLeads.rows[0]?.n || 0);
  const cohortContracted = Number(cohortConverted.rows[0]?.n || 0);
  const conversionRate = cohortCaptured === 0 ? null : cohortContracted / cohortCaptured;

  const canFinance = hasPermission(user, 'advertising.financials.read');
  let lifetimeCostPerLead: string | null = null;
  let lifetimeCostPerAcquiredCustomer: string | null = null;
  if (canFinance) {
    const campaignFilter = crmAccessSql(access, 'c.owner_user_id', 4);
    const acquired = Number(uniqueCustomers.rows[0]?.n || 0);
    const lifetimeLeadAccess = crmAccessSql(access, 'l.assigned_user_id', 1);
    const lifetimeLeads = await query<{ n: string }>(
      `select count(*)::text as n from public.leads l where ${lifetimeLeadAccess.sql}`,
      lifetimeLeadAccess.params
    );
    const spend = await query<{ cost_per_lead: string | null; cost_per_acquired: string | null }>(
      `select
         case when $2::int = 0 then null else (sum(c.actual_spend) / $2::numeric)::text end as cost_per_lead,
         case when $3::int = 0 then null else (sum(c.actual_spend) / $3::numeric)::text end as cost_per_acquired
       from public.ad_campaigns c
       where c.archived_at is null
         and c.actual_spend is not null
         and ($1::uuid is null or c.id = $1::uuid)
         and ${campaignFilter.sql}`,
      [campaignId, Number(lifetimeLeads.rows[0]?.n || 0), acquired, ...campaignFilter.params]
    );
    lifetimeCostPerLead = spend.rows[0]?.cost_per_lead ?? null;
    lifetimeCostPerAcquiredCustomer = spend.rows[0]?.cost_per_acquired ?? null;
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
      campaignName: row.campaign_name,
      captured: Number(row.captured),
      contractedInCohort: Number(row.contracted),
      conversionRate: Number(row.captured) === 0 ? null : Number(row.contracted) / Number(row.captured),
    })),
    trend: trend.rows.map((row) => ({
      ...row,
      periodConversions: periodTrend.rows.find((item) => item.bucket === row.bucket)?.n || '0',
    })),
    customersByClassification: classification.rows.map((row) => ({
      classification: row.customer_type,
      count: Number(row.n),
    })),
    acquisitionTrend: acquisitionTrend.rows.map((row) => ({ bucket: row.bucket, count: Number(row.n) })),
    unitTypeDistribution: unitTypes.rows.map((row) => ({ unitType: row.unit_type, count: Number(row.n) })),
    locationDistribution: locations.rows.map((row) => ({ location: row.area_name, count: Number(row.n) })),
    finishingDistribution: finishing.rows.map((row) => ({ finishing: row.finishing_status, count: Number(row.n) })),
    conversionFunnel: funnel.rows.map((row) => ({ status: row.status, count: Number(row.n) })),
    conversionFunnelMode: 'current_stage_distribution',
    funnelDenominator: cohortCaptured,
    conversionCumulative: {
      captured: cohortCaptured,
      contracted: cohortContracted,
      lost: Number(lostLeads.rows[0]?.n || 0),
    },
    contractedProjectCount: Number(contractedProjects.rows[0]?.n || 0),
    metricScope: {
      uniqueCustomers: 'lifetime',
      newlyRegistered: 'selected-period',
      totalLeadsInCohort: 'selected-period',
      conversionFunnel: 'current-stage distribution of the capture cohort',
      leadConversionRate: 'selected-period capture cohort',
      periodConversions: 'selected-period',
    },
    formulas: {
      conversionFunnel: 'current-stage lead counts / totalLeadsInCohort (same capture window; not status=new only)',
      leadConversionRate: 'convertedLeadsInCohort / totalLeadsInCohort (same capture window)',
      periodConversions: 'lead_conversion_events.occurred_at in range',
      newlyAcquiredCustomers: 'customers.first_converted_at in range',
      returningCustomers: 'first_converted_at before range and activity in range',
      multipleProjects: 'count of contracted projects >= 2 (preliminary excluded)',
      costMetrics: 'lifetime campaign spend divided by lifetime populations; period spend is unavailable',
    },
    periodSpendAvailable: false,
    ...(canFinance
      ? {
          lifetimeCostPerLead,
          lifetimeCostPerAcquiredCustomer,
          periodCostPerLead: null,
          periodCostPerAcquiredCustomer: null,
        }
      : {}),
  };
}
