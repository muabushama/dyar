import { assertPermission } from '../auth/authorize.js';
import { currentUser } from '../auth/context.js';
import { crmAccessSql, resolveCrmAccess } from '../auth/crm-access.js';
import type { AuthUser } from '../auth/types.js';
import { query } from '../db.js';
import { forbidden } from '../errors.js';

export async function crmOverview(user: AuthUser = currentUser()) {
  if (!user.effectivePermissions.includes('customers.read') && !user.effectivePermissions.includes('leads.read')) {
    assertPermission(user, 'customers.read');
  }
  const access = resolveCrmAccess(user);
  if (access.kind === 'none') throw forbidden('Forbidden');
  const customerAf = crmAccessSql(access, 'c.assigned_user_id', 1);
  const leadAf = crmAccessSql(access, 'l.assigned_user_id', 1);
  const followAf = crmAccessSql(access, 'l.assigned_user_id', 1);

  const recentCustomers = await query(
    `select c.id::text, c.code, c.full_name, c.phone, c.status, c.created_at::text, c.source,
            au.ar_name as assigned_ar, au.en_name as assigned_en
     from public.customers c
     left join public.users au on au.id = c.assigned_user_id
     where c.archived_at is null and c.merged_into_id is null and ${customerAf.sql}
     order by c.created_at desc
     limit 8`,
    customerAf.params
  );
  const newOpportunities = await query(
    `select l.id::text, l.code, l.ar_name, l.en_name, l.status, l.created_at::text, c.full_name as customer_name
     from public.leads l
     left join public.customers c on c.id = l.customer_id
     where l.archived_at is null and l.status = 'new' and ${leadAf.sql}
     order by l.created_at desc
     limit 8`,
    leadAf.params
  );
  const todayFollowUps = await query(
    `select f.id::text, f.code, f.follow_date::text, f.follow_time::text, f.status, f.channel,
            l.code as lead_code, c.full_name as customer_name, au.ar_name as assigned_ar, au.en_name as assigned_en
     from public.lead_follow_ups f
     join public.leads l on l.id = f.lead_id
     left join public.customers c on c.id = l.customer_id
     left join public.users au on au.id = f.assigned_user_id
     where f.status = 'scheduled' and f.follow_date = current_date and ${followAf.sql}
     order by f.follow_time nulls last, f.id
     limit 12`,
    followAf.params
  );
  const overdueFollowUps = await query(
    `select f.id::text, f.code, f.follow_date::text, l.code as lead_code, c.full_name as customer_name
     from public.lead_follow_ups f
     join public.leads l on l.id = f.lead_id
     left join public.customers c on c.id = l.customer_id
     where f.status = 'scheduled' and f.follow_date < current_date and ${followAf.sql}
     order by f.follow_date
     limit 12`,
    followAf.params
  );
  const upcoming = await query(
    `select f.id::text, f.code, f.follow_date::text, l.code as lead_code, c.full_name as customer_name
     from public.lead_follow_ups f
     join public.leads l on l.id = f.lead_id
     left join public.customers c on c.id = l.customer_id
     where f.status = 'scheduled' and f.follow_date > current_date and ${followAf.sql}
     order by f.follow_date
     limit 12`,
    followAf.params
  );
  const pipeline = await query<{ status: string; n: string }>(
    `select l.status, count(*)::text as n
     from public.leads l
     where l.archived_at is null and ${leadAf.sql}
     group by l.status`,
    leadAf.params
  );
  const campaigns = await query(
    `select c.id::text, c.code, c.name, c.platform, c.status, c.starts_on::text, c.ends_on::text,
            (select count(*)::text from public.customers cu
              where cu.campaign_id = c.id and cu.archived_at is null and cu.merged_into_id is null) as customer_count
     from public.ad_campaigns c
     where c.archived_at is null and c.status = 'active'
     order by c.created_at desc
     limit 6`
  );
  const activity = await query(
    `select i.id::text, i.channel, i.notes, i.occurred_at::text, c.full_name as customer_name, c.code as customer_code
     from public.customer_interactions i
     join public.customers c on c.id = i.customer_id
     where ${customerAf.sql}
     order by i.occurred_at desc
     limit 10`,
    customerAf.params
  );

  return {
    recentCustomers: recentCustomers.rows,
    newOpportunities: newOpportunities.rows,
    todayFollowUps: todayFollowUps.rows,
    overdueFollowUps: overdueFollowUps.rows,
    upcomingAppointments: upcoming.rows,
    pipeline: Object.fromEntries(pipeline.rows.map((row) => [row.status, Number(row.n)])),
    activeCampaigns: campaigns.rows,
    recentActivity: activity.rows,
  };
}
