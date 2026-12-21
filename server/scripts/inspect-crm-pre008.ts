/**
 * Read-only inspection before CRM migration 008. Does not mutate data.
 */
import { closeDatabase, query, switchDatabase } from '../src/db.js';

async function main() {
  await switchDatabase('runtime');
  const versions = await query<{ version: string }>(
    `select version from public.dyar_schema_migrations order by 1`
  );
  const customers = await query<{
    n: string;
    first_conv_set: string;
    statuses: string;
    types: string;
  }>(
    `select count(*)::text as n,
            count(first_conversion_lead_id)::text as first_conv_set,
            coalesce(string_agg(distinct status, ','), '') as statuses,
            coalesce(string_agg(distinct coalesce(customer_type, ''), ','), '') as types
     from public.customers`
  );
  const firstConvSample = await query<{ first_conversion_lead_id: string | null }>(
    `select first_conversion_lead_id::text from public.customers
     where first_conversion_lead_id is not null limit 5`
  );
  const historyLead = await query<{ n: string; typed: string }>(
    `select count(*)::text as n,
            coalesce(max(pg_typeof(lead_id)::text), '') as typed
     from public.customer_status_history`
  );
  const historyNonNull = await query<{ n: string }>(
    `select count(*)::text as n from public.customer_status_history where lead_id is not null`
  );
  const leadStatusHist = await query<{ n: string }>(`select count(*)::text as n from public.lead_status_history`);
  const units = await query<{ n: string }>(`select count(*)::text as n from public.units`);
  const campaigns = await query<{ n: string }>(`select count(*)::text as n from public.ad_campaigns`);
  const leads = await query<{ n: string; statuses: string }>(
    `select count(*)::text as n, coalesce(string_agg(distinct status, ','), '') as statuses from public.leads`
  );
  const projects = await query<{
    n: string;
    null_contract: string;
    null_deadline: string;
  }>(
    `select count(*)::text as n,
            count(*) filter (where contract is null)::text as null_contract,
            count(*) filter (where deadline is null)::text as null_deadline
     from public.projects`
  );
  const followUps = await query<{ n: string }>(`select count(*)::text as n from public.lead_follow_ups`);
  const constraints = await query<{ table_name: string; constraint_name: string; check_clause: string }>(
    `select tc.table_name, tc.constraint_name, cc.check_clause
     from information_schema.table_constraints tc
     join information_schema.check_constraints cc on cc.constraint_name = tc.constraint_name
     where tc.table_schema = 'public'
       and tc.constraint_type = 'CHECK'
       and tc.table_name in ('leads','projects','user_access_scopes','customers','drawing_requests')
     order by 1,2`
  );
  const cols = await query<{ table_name: string; column_name: string; data_type: string; is_nullable: string }>(
    `select table_name, column_name, data_type, is_nullable
     from information_schema.columns
     where table_schema='public'
       and table_name in ('customers','leads','projects','ad_campaigns','lead_follow_ups','units','customer_status_history')
       and column_name in (
         'first_conversion_lead_id','lead_id','customer_id','unit_id','campaign_id','assigned_user_id',
         'contract','cost','profit','deadline','status','phone_normalized','customer_type'
       )
     order by 1,2`
  );
  const fks = await query<{ table_name: string; column_name: string; foreign_table: string }>(
    `select tc.table_name, kcu.column_name, ccu.table_name as foreign_table
     from information_schema.table_constraints tc
     join information_schema.key_column_usage kcu
       on tc.constraint_name = kcu.constraint_name and tc.table_schema = kcu.table_schema
     join information_schema.constraint_column_usage ccu
       on ccu.constraint_name = tc.constraint_name and ccu.table_schema = tc.table_schema
     where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema = 'public'
       and (kcu.column_name = 'first_conversion_lead_id' or ccu.table_name = 'customers' and kcu.column_name = 'lead_id')
     order by 1,2`
  );
  const pgChecks = await query<{ table_name: string; conname: string; def: string }>(
    `select c.relname as table_name, con.conname, pg_get_constraintdef(con.oid) as def
     from pg_constraint con
     join pg_class c on c.oid = con.conrelid
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and con.contype = 'c'
       and c.relname in ('leads','projects','user_access_scopes','customers','drawing_requests','lead_follow_ups')
     order by 1,2`
  );
  const tableCount = await query<{ n: string }>(
    `select count(*)::text as n from information_schema.tables where table_schema='public' and table_type='BASE TABLE'`
  );
  console.log(
    JSON.stringify(
      {
        versions: versions.rows.map((row) => row.version),
        tableCount: Number(tableCount.rows[0]?.n),
        customers: customers.rows[0],
        firstConvSample: firstConvSample.rows,
        historyLead: historyLead.rows[0],
        historyNonNull: historyNonNull.rows[0],
        leadStatusHist: leadStatusHist.rows[0],
        units: units.rows[0],
        campaigns: campaigns.rows[0],
        leads: leads.rows[0],
        projects: projects.rows[0],
        followUps: followUps.rows[0],
        constraints: constraints.rows,
        pgChecks: pgChecks.rows,
        cols: cols.rows,
        fks: fks.rows,
      },
      null,
      2
    )
  );
  await closeDatabase();
}

main().catch(async (error) => {
  console.error(String(error.message || error));
  await closeDatabase().catch(() => undefined);
  process.exit(1);
});
