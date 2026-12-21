import { requireUnrestrictedResources } from '../auth/delegation.js';
import { currentUser } from '../auth/context.js';
import { query, withTransaction } from '../db.js';
import type { DyarBackup, DyarErpState } from '../types.js';
import { listAccounts, replaceAccounts } from './accounts.js';
import { getState } from './erp.js';

const ERP_TABLES = [
  'lead_follow_ups',
  'drawing_requests',
  'tasks',
  'leads',
  'projects',
  'approvals',
  'inspection_requests',
  'staff',
  'snags',
  'daily_site_reports',
  'material_requests',
  'notifications',
] as const;

async function wipeErpTables(): Promise<void> {
  await query(
    `delete from public.lead_follow_ups;
     delete from public.drawing_requests;
     delete from public.tasks;
     delete from public.leads;
     delete from public.projects;
     delete from public.approvals;
     delete from public.inspection_requests;
     delete from public.staff;
     delete from public.snags;
     delete from public.daily_site_reports;
     delete from public.material_requests;
     delete from public.notifications;`
  );
}

function suffixMax(codes: string[], prefix: string): number {
  let max = 0;
  for (const code of codes) {
    if (!code.startsWith(prefix)) continue;
    const raw = code.slice(prefix.length).replace(/^0+/, '');
    const n = Number(raw || 0);
    if (!Number.isNaN(n) && n > max) max = n;
  }
  return max;
}

async function syncCounters(state: DyarErpState): Promise<void> {
  const values: Array<[string, number]> = [
    ['leads', suffixMax(state.leads.map((item) => item.id), 'LD-2026-')],
    ['drawing_requests', suffixMax(state.drawingRequests.map((item) => item.id), 'DRQ-2026-')],
    ['projects', suffixMax(state.projects.map((item) => item.id), 'PRJ-')],
    ['irs', suffixMax(state.irs.map((item) => item.id), 'IR-2026-')],
    ['tasks', suffixMax(state.tasks.map((item) => item.id), 'TSK-')],
    ['daily_reports', suffixMax(state.dailyReports.map((item) => item.id), 'DSR-')],
    ['material_requests', suffixMax(state.materialRequests.map((item) => item.id), 'MR-2026-')],
    ['follow_ups', suffixMax(state.leads.flatMap((lead) => (lead.followUps || []).map((item) => item.id)), 'FU-')],
    ['snags', suffixMax(state.snags.map((item) => item.id), 'SNG-')],
    ['notifications', suffixMax(state.notifications.map((item) => item.id), 'N-')],
  ];
  for (const [entity, last] of values) {
    await query('update public.id_counters set last_value = $2 where entity = $1', [entity, last]);
  }
}

export async function exportBackup(): Promise<DyarBackup> {
  requireUnrestrictedResources(currentUser());
  const [state, accounts] = await Promise.all([getState(), listAccounts(true)]);
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    state,
    accounts,
  };
}

export async function wipeOperationalData(): Promise<DyarErpState> {
  requireUnrestrictedResources(currentUser());
  await wipeErpTables();
  await query(
    `update public.id_counters set last_value = 0
     where entity <> 'accounts'`
  );
  return getState();
}

export async function importBackup(backup: DyarBackup): Promise<DyarErpState> {
  requireUnrestrictedResources(currentUser());
  const state = backup.state;
  await withTransaction(async (client) => {
    await client.query(ERP_TABLES.map((table) => `delete from public.${table}`).join(';'));

    for (const project of state.projects) {
      await client.query(
        `insert into public.projects (
          code, ar_name, en_name, ar_client, en_client, ar_pm, en_pm, contract, cost, profit, completion, status, deadline
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          project.id, project.arName, project.enName, project.arClient, project.enClient,
          project.arPm, project.enPm, project.contract, project.cost, project.profit,
          project.completion, project.status, project.deadline,
        ]
      );
    }

    for (const lead of state.leads) {
      const inserted = await client.query<{ id: string }>(
        `insert into public.leads (
          code, ar_name, en_name, phone, ar_loc, en_loc, area, ar_finish, en_finish, ar_emp, en_emp, status, follow_up
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
        returning id`,
        [
          lead.id, lead.arName, lead.enName, lead.phone, lead.arLoc, lead.enLoc, lead.area,
          lead.arFinish, lead.enFinish, lead.arEmp, lead.enEmp, lead.status, lead.followUp,
        ]
      );
      const leadId = inserted.rows[0]?.id;
      for (const follow of lead.followUps || []) {
        await client.query(
          `insert into public.lead_follow_ups (
            code, lead_id, follow_date, ar_note, en_note, by_ar, by_en
          ) values ($1,$2,$3,$4,$5,$6,$7)`,
          [follow.id, leadId, follow.date, follow.arNote, follow.enNote, follow.byAr, follow.byEn]
        );
      }
    }

    for (const drawing of state.drawingRequests) {
      const lead = await client.query<{ id: string }>(
        'select id from public.leads where code = $1',
        [drawing.leadId]
      );
      const leadId = lead.rows[0]?.id;
      if (!leadId) continue;
      await client.query(
        `insert into public.drawing_requests (
          code, lead_id, ar_client, en_client, ar_loc, en_loc, types, requested_at, status
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          drawing.id, leadId, drawing.arClient, drawing.enClient,
          drawing.arLoc, drawing.enLoc, drawing.types, drawing.requestedAt, drawing.status,
        ]
      );
    }

    for (const approval of state.approvals) {
      await client.query(
        `insert into public.approvals (code, ar_title, en_title, ar_desc, en_desc, amount)
         values ($1,$2,$3,$4,$5,$6)`,
        [approval.id, approval.arTitle, approval.enTitle, approval.arDesc, approval.enDesc, approval.amount]
      );
    }

    for (const ir of state.irs) {
      await client.query(
        `insert into public.inspection_requests (
          code, ar_proj, en_proj, ar_item, en_item, ar_eng, en_eng, status, signed_scan, drawing_ref, snag_reason, reinspection_date, checklist
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)`,
        [
          ir.id, ir.arProj, ir.enProj, ir.arItem, ir.enItem, ir.arEng, ir.enEng, ir.status,
          ir.signedScan, ir.drawingRef || null, ir.snagReason || null, ir.reinspectionDate || null,
          JSON.stringify(ir.checklist || []),
        ]
      );
    }

    for (const staff of state.staff) {
      await client.query(
        `insert into public.staff (
          code, ar_name, en_name, ar_title, en_title, dept, ar_proj, en_proj, status, check_in, check_out, hours,
          att_status, basic, site_allow, incentive, bonus, deduct, pay_status, kpi_att, kpi_qc, kpi_task
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
        [
          staff.id, staff.arName, staff.enName, staff.arTitle, staff.enTitle, staff.dept, staff.arProj,
          staff.enProj, staff.status, staff.checkIn, staff.checkOut, staff.hours, staff.attStatus,
          staff.basic, staff.siteAllow, staff.incentive, staff.bonus, staff.deduct, staff.payStatus,
          staff.kpiAtt, staff.kpiQc, staff.kpiTask,
        ]
      );
    }

    for (const task of state.tasks) {
      const staff = await client.query<{ id: string }>(
        'select id from public.staff where code = $1',
        [task.empId]
      );
      await client.query(
        `insert into public.tasks (
          code, ar_title, en_title, emp_code, staff_id, ar_proj, en_proj, deadline, status
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          task.id, task.arTitle, task.enTitle, task.empId, staff.rows[0]?.id || null,
          task.arProj, task.enProj, task.deadline, task.status,
        ]
      );
    }

    for (const snag of state.snags) {
      await client.query(
        `insert into public.snags (code, ar_title, en_title, ar_proj, en_proj, status, snag_date)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [snag.id, snag.arTitle, snag.enTitle, snag.arProj, snag.enProj, snag.status, snag.date]
      );
    }

    for (const report of state.dailyReports) {
      await client.query(
        `insert into public.daily_site_reports (code, ar_proj, en_proj, workers, weather, activities, report_date)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [report.id, report.arProj, report.enProj, report.workers, report.weather, report.activities, report.date]
      );
    }

    for (const material of state.materialRequests) {
      await client.query(
        `insert into public.material_requests (code, ar_proj, en_proj, material, qty, request_date, status)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [material.id, material.arProj, material.enProj, material.material, material.qty, material.date, material.status]
      );
    }

    for (const notification of state.notifications) {
      await client.query(
        `insert into public.notifications (code, ar_text, en_text, time_ar, time_en, module, is_read)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [
          notification.id, notification.arText, notification.enText, notification.timeAr,
          notification.timeEn, notification.module, notification.read,
        ]
      );
    }
  });

  if (backup.accounts?.length) {
    await replaceAccounts(backup.accounts);
    const accountMax = suffixMax(backup.accounts.map((item) => item.id), 'ACC-');
    await query('update public.id_counters set last_value = $2 where entity = $1', ['accounts', accountMax]);
  }

  await syncCounters(state);
  return getState();
}
