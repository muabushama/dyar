import type { PoolClient } from 'pg';
import { assertPermission, canAccessResource, hasPermission, loadAssignedProjectIds } from '../auth/authorize.js';
import { currentUser } from '../auth/context.js';
import type { AuthUser } from '../auth/types.js';
import { query, withTransaction } from '../db.js';
import { badRequest, notFound } from '../errors.js';
import { moneyFromInput, moneyMul, moneySub } from '../money.js';
import {
  assembleState,
  type ApprovalRow,
  type DailyRow,
  type DrawingRow,
  type FollowUpRow,
  type IrRow,
  type LeadRow,
  type MaterialRow,
  type NotificationRow,
  type ProjectRow,
  type SnagRow,
  type StaffRow,
  type TaskRow,
} from '../mappers.js';
import type { CheckVal, DyarErpState, IRStatus, Lead, NewProjectInput } from '../types.js';

const PM_MAP: Record<string, { ar: string; en: string }> = {
  ahmed: { ar: 'م. أحمد سليم', en: 'Eng. Ahmed Selim' },
  sara: { ar: 'م. سارة نبيل', en: 'Eng. Sara Nabil' },
  mahmoud: { ar: 'م. محمود فتحي', en: 'Eng. Mahmoud Fathy' },
};

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

async function nextCode(client: PoolClient, entity: string): Promise<string> {
  const result = await client.query<{ next_display_code: string }>(
    'select public.next_display_code($1) as next_display_code',
    [entity]
  );
  const code = result.rows[0]?.next_display_code;
  if (!code) {
    throw badRequest(`Failed to generate code for ${entity}`);
  }
  return code;
}

const LIST_LIMIT = 100;

export async function getState(user: AuthUser = currentUser()): Promise<DyarErpState> {
  assertPermission(user, 'erp.state.read');
  const limit = LIST_LIMIT;
  const [
    projects,
    leads,
    followUps,
    drawings,
    approvals,
    irs,
    staff,
    tasks,
    snags,
    dailyReports,
    materialRequests,
    notifications,
  ] = await Promise.all([
    query<ProjectRow>('select * from public.projects order by id desc limit $1', [limit]),
    query<LeadRow>('select * from public.leads order by id desc limit $1', [limit]),
    query<FollowUpRow>('select * from public.lead_follow_ups order by id desc limit $1', [limit]),
    query<DrawingRow>('select * from public.drawing_requests order by id desc limit $1', [limit]),
    query<ApprovalRow>('select * from public.approvals order by id desc limit $1', [limit]),
    query<IrRow>('select * from public.inspection_requests order by id desc limit $1', [limit]),
    query<StaffRow>('select * from public.staff order by id asc limit $1', [limit]),
    query<TaskRow>('select * from public.tasks order by id desc limit $1', [limit]),
    query<SnagRow>('select * from public.snags order by id desc limit $1', [limit]),
    query<DailyRow>('select * from public.daily_site_reports order by id desc limit $1', [limit]),
    query<MaterialRow>('select * from public.material_requests order by id desc limit $1', [limit]),
    query<NotificationRow>('select * from public.notifications order by id desc limit $1', [limit]),
  ]);

  const assigned = await loadAssignedProjectIds(user.id);
  const filteredProjects = projects.rows.filter((row) =>
    canAccessResource(user, {
      projectId: String(row.uid || row.id),
      assignedProjectIds: assigned,
    })
  );
  const allowedNames = new Set(filteredProjects.flatMap((row) => [row.ar_name, row.en_name, row.code]));
  const scoped = (rows: Array<{ ar_proj?: string; en_proj?: string }>) =>
    user.scopes.length === 0 || user.scopes.some((scope) => scope.scopeType === 'all_resources')
      ? rows
      : rows.filter((row) => allowedNames.has(row.ar_proj || '') || allowedNames.has(row.en_proj || ''));

  const state = assembleState({
    projects: filteredProjects,
    leads: leads.rows,
    followUps: followUps.rows,
    drawings: drawings.rows,
    approvals: hasPermission(user, 'approvals.decide') || hasPermission(user, 'overview.read') ? approvals.rows : [],
    irs: scoped(irs.rows as Array<{ ar_proj?: string; en_proj?: string }>) as IrRow[],
    staff: hasPermission(user, 'hr.read') ? staff.rows : [],
    tasks: tasks.rows,
    snags: scoped(snags.rows as Array<{ ar_proj?: string; en_proj?: string }>) as SnagRow[],
    dailyReports: scoped(dailyReports.rows as Array<{ ar_proj?: string; en_proj?: string }>) as DailyRow[],
    materialRequests: scoped(materialRequests.rows as Array<{ ar_proj?: string; en_proj?: string }>) as MaterialRow[],
    notifications: notifications.rows,
  });
  return redactFinancials(state, user);
}

export async function getReportSummary(user: AuthUser = currentUser()) {
  assertPermission(user, 'reports.read');
  const canCosts = hasPermission(user, 'finance.costs.read');
  const canProfits = hasPermission(user, 'finance.profits.read');
  const projects = await query<{ n: string; contract: string; cost: string; profit: string }>(
    `select count(*)::text as n,
            coalesce(sum(contract),0)::text as contract,
            coalesce(sum(cost),0)::text as cost,
            coalesce(sum(profit),0)::text as profit
     from public.projects`
  );
  const leads = await query<{ n: string }>(`select count(*)::text as n from public.leads`);
  return {
    projectCount: Number(projects.rows[0]?.n || 0),
    leadCount: Number(leads.rows[0]?.n || 0),
    contractTotal: canCosts ? projects.rows[0]?.contract || '0' : null,
    costTotal: canCosts ? projects.rows[0]?.cost || '0' : null,
    profitTotal: canProfits ? projects.rows[0]?.profit || '0' : null,
  };
}

function redactFinancials(state: DyarErpState, user: AuthUser): DyarErpState {
  const costs = hasPermission(user, 'finance.costs.read');
  const profits = hasPermission(user, 'finance.profits.read');
  const payroll = hasPermission(user, 'hr.payroll.approve');
  return {
    ...state,
    projects: state.projects.map((project) => ({
      ...project,
      contract: costs ? project.contract : null,
      cost: costs ? project.cost : null,
      profit: profits ? project.profit : null,
    })),
    approvals: state.approvals.map((item) => ({
      ...item,
      amount: costs ? item.amount : null,
    })),
    staff: state.staff.map((member) => ({
      ...member,
      basic: payroll ? member.basic : null,
      siteAllow: payroll ? member.siteAllow : null,
      incentive: payroll ? member.incentive : null,
      bonus: payroll ? member.bonus : null,
      deduct: payroll ? member.deduct : null,
    })),
  };
}

export async function decideApproval(code: string): Promise<DyarErpState> {
  const result = await query('delete from public.approvals where code = $1', [code]);
  if (!result.rowCount) {
    throw notFound('Approval', code);
  }
  return getState();
}

export async function addLead(lead: Omit<Lead, 'id' | 'followUps'>): Promise<DyarErpState> {
  await withTransaction(async (client) => {
    const code = await nextCode(client, 'leads');
    await client.query(
      `insert into public.leads (
        code, ar_name, en_name, phone, ar_loc, en_loc, area, ar_finish, en_finish,
        ar_emp, en_emp, status, follow_up
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [
        code,
        lead.arName,
        lead.enName,
        lead.phone,
        lead.arLoc,
        lead.enLoc,
        lead.area,
        lead.arFinish,
        lead.enFinish,
        lead.arEmp,
        lead.enEmp,
        lead.status,
        lead.followUp,
      ]
    );
  });
  return getState();
}

export async function sendDrawingRequest(leadCode: string, types: string[]): Promise<DyarErpState> {
  await withTransaction(async (client) => {
    const lead = await client.query<LeadRow>(
      'select * from public.leads where code = $1',
      [leadCode]
    );
    const row = lead.rows[0];
    if (!row) {
      throw notFound('Lead', leadCode);
    }
    const code = await nextCode(client, 'drawing_requests');
    await client.query(
      `insert into public.drawing_requests (
        code, lead_id, ar_client, en_client, ar_loc, en_loc, types, requested_at, status
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,'pending')`,
      [code, row.id, row.ar_name, row.en_name, row.ar_loc, row.en_loc, types, todayISO()]
    );
    if (row.status === 'visit') {
      await client.query(`update public.leads set status = 'drawings' where id = $1`, [row.id]);
    }
  });
  return getState();
}

export async function addLeadFollowUp(leadCode: string, note: string): Promise<DyarErpState> {
  const trimmed = note.trim();
  if (!trimmed) {
    throw badRequest('Follow-up note is required');
  }
  await withTransaction(async (client) => {
    const lead = await client.query<{ id: string }>(
      'select id from public.leads where code = $1',
      [leadCode]
    );
    const row = lead.rows[0];
    if (!row) {
      throw notFound('Lead', leadCode);
    }
    const code = await nextCode(client, 'follow_ups');
    await client.query(
      `insert into public.lead_follow_ups (
        code, lead_id, follow_date, ar_note, en_note, by_ar, by_en
      ) values ($1,$2,$3,$4,$5,$6,$7)`,
      [code, row.id, todayISO(), trimmed, trimmed, 'مدير المبيعات', 'Sales Manager']
    );
  });
  return getState();
}

export async function createProject(input: NewProjectInput): Promise<DyarErpState> {
  const contract = moneyFromInput(input.contract);
  const cost = moneyFromInput(input.cost);
  const profit = input.profit !== undefined && input.profit !== null
    ? moneyFromInput(input.profit)
    : moneySub(contract, cost);
  const completion = Math.min(100, Math.max(0, Math.round(input.completion ?? 0)));
  await withTransaction(async (client) => {
    const code = await nextCode(client, 'projects');
    await client.query(
      `insert into public.projects (
        code, ar_name, en_name, ar_client, en_client, ar_pm, en_pm,
        contract, cost, profit, completion, status, deadline
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [
        code,
        input.arName.trim(),
        input.enName.trim(),
        input.arClient.trim(),
        input.enClient.trim(),
        input.arPm.trim(),
        input.enPm.trim(),
        contract,
        cost,
        profit,
        completion,
        input.status,
        input.deadline,
      ]
    );
    const notif = await nextCode(client, 'notifications');
    await client.query(
      `insert into public.notifications (code, ar_text, en_text, time_ar, time_en, module, is_read)
       values ($1,$2,$3,'الآن','just now','projects', false)`,
      [
        notif,
        `تم إنشاء مشروع جديد ${code} — ${input.arName.trim()}`,
        `New project created ${code} — ${input.enName.trim()}`,
      ]
    );
  });
  return getState();
}

export async function convertLeadToProject(leadCode: string, pmKey: string): Promise<DyarErpState> {
  const pm = PM_MAP[pmKey] || PM_MAP.ahmed;
  await withTransaction(async (client) => {
    const lead = await client.query<LeadRow>(
      'select * from public.leads where code = $1',
      [leadCode]
    );
    const row = lead.rows[0];
    if (!row) {
      throw notFound('Lead', leadCode);
    }
    const contractVal = moneyMul(moneyFromInput(row.area), '28500');
    const projectCode = await nextCode(client, 'projects');
    await client.query(
      `insert into public.projects (
        code, ar_name, en_name, ar_client, en_client, ar_pm, en_pm,
        contract, cost, profit, completion, status, deadline
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,12,'onTrack','2027-07-15')`,
      [
        projectCode,
        `${row.ar_loc} — ${row.ar_finish}`,
        `${row.en_loc} — ${row.en_finish}`,
        row.ar_name,
        row.en_name,
        pm.ar,
        pm.en,
        contractVal,
        moneyMul(contractVal, '0.2'),
        moneyMul(contractVal, '0.24'),
      ]
    );
    await client.query(`update public.leads set status = 'contracted' where id = $1`, [row.id]);
  });
  return getState();
}

export async function updateIRChecklist(
  irCode: string,
  index: number,
  val: CheckVal
): Promise<DyarErpState> {
  const current = await query<IrRow>(
    'select * from public.inspection_requests where code = $1',
    [irCode]
  );
  const row = current.rows[0];
  if (!row) {
    throw notFound('Inspection request', irCode);
  }
  const checklist = Array.isArray(row.checklist) ? [...row.checklist] : [];
  if (index < 0 || index >= checklist.length) {
    throw badRequest('Checklist index is out of range');
  }
  checklist[index] = val;
  await query('update public.inspection_requests set checklist = $2::jsonb where code = $1', [
    irCode,
    JSON.stringify(checklist),
  ]);
  return getState();
}

export async function decideIR(
  irCode: string,
  decision: IRStatus,
  snagReason?: string,
  reinspectionDate?: string
): Promise<DyarErpState> {
  const signed = decision === 'approved' || decision === 'comments';
  const result = await query(
    `update public.inspection_requests
     set status = $2,
         signed_scan = $3,
         snag_reason = case when $2 = 'rejected' then $4 else snag_reason end,
         reinspection_date = case when $2 = 'rejected' then $5::date else reinspection_date end
     where code = $1`,
    [irCode, decision, signed, snagReason ?? null, reinspectionDate ?? null]
  );
  if (!result.rowCount) {
    throw notFound('Inspection request', irCode);
  }
  return getState();
}

export async function toggleIRSignedScan(irCode: string): Promise<DyarErpState> {
  const result = await query(
    'update public.inspection_requests set signed_scan = not signed_scan where code = $1',
    [irCode]
  );
  if (!result.rowCount) {
    throw notFound('Inspection request', irCode);
  }
  return getState();
}

export async function toggleAttendance(staffCode: string): Promise<DyarErpState> {
  const result = await query(
    `update public.staff set att_status = 'present', check_in = '08:00' where code = $1`,
    [staffCode]
  );
  if (!result.rowCount) {
    throw notFound('Staff', staffCode);
  }
  return getState();
}

export async function approvePayroll(staffCode: string): Promise<DyarErpState> {
  const result = await query(`update public.staff set pay_status = 'paid' where code = $1`, [
    staffCode,
  ]);
  if (!result.rowCount) {
    throw notFound('Staff', staffCode);
  }
  return getState();
}

export async function assignTask(
  empCode: string,
  title: string,
  arProj: string,
  enProj: string
): Promise<DyarErpState> {
  await withTransaction(async (client) => {
    const staff = await client.query<{ id: string }>(
      'select id from public.staff where code = $1',
      [empCode]
    );
    const staffRow = staff.rows[0];
    if (!staffRow) {
      throw notFound('Staff', empCode);
    }
    const code = await nextCode(client, 'tasks');
    await client.query(
      `insert into public.tasks (
        code, ar_title, en_title, emp_code, staff_id, ar_proj, en_proj, deadline, status
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,'inProgress')`,
      [code, title, title, empCode, staffRow.id, arProj, enProj, '2026-12-14']
    );
  });
  return getState();
}

export async function completeTask(taskCode: string): Promise<DyarErpState> {
  const result = await query(`update public.tasks set status = 'done' where code = $1`, [taskCode]);
  if (!result.rowCount) {
    throw notFound('Task', taskCode);
  }
  return getState();
}

export async function submitFieldIR(
  workItem: string,
  drawingRef: string,
  arProj = 'فيلا ميفيدا 42',
  enProj = 'Mivida Villa 42'
): Promise<DyarErpState> {
  await withTransaction(async (client) => {
    const code = await nextCode(client, 'irs');
    await client.query(
      `insert into public.inspection_requests (
        code, ar_proj, en_proj, ar_item, en_item, ar_eng, en_eng, status, signed_scan, drawing_ref, checklist
      ) values (
        $1, $4, $5, $2, $2, 'م. أحمد سليم', 'Eng. Ahmed Selim',
        'pending', false, $3, '["pass","pass","pass","pass","pass","pass","pass"]'::jsonb
      )`,
      [code, workItem, drawingRef, arProj, enProj]
    );
  });
  return getState();
}

export async function submitDailyReport(
  workers: number,
  weather: string,
  activities: string,
  arProj = 'فيلا ميفيدا 42',
  enProj = 'Mivida Villa 42'
): Promise<DyarErpState> {
  await withTransaction(async (client) => {
    const code = await nextCode(client, 'daily_reports');
    await client.query(
      `insert into public.daily_site_reports (
        code, ar_proj, en_proj, workers, weather, activities, report_date
      ) values ($1, $6, $7, $2, $3, $4, $5)`,
      [code, workers, weather, activities, todayISO(), arProj, enProj]
    );
  });
  return getState();
}

export async function resolveSnag(snagCode: string): Promise<DyarErpState> {
  const result = await query(`update public.snags set status = 'resolved' where code = $1`, [
    snagCode,
  ]);
  if (!result.rowCount) {
    throw notFound('Snag', snagCode);
  }
  return getState();
}

export async function submitMaterialRequest(
  material: string,
  qty: number,
  arProj = 'فيلا ميفيدا 42',
  enProj = 'Mivida Villa 42'
): Promise<DyarErpState> {
  await withTransaction(async (client) => {
    const code = await nextCode(client, 'material_requests');
    await client.query(
      `insert into public.material_requests (
        code, ar_proj, en_proj, material, qty, request_date, status
      ) values ($1, $5, $6, $2, $3, $4, 'pending')`,
      [code, material, qty, todayISO(), arProj, enProj]
    );
  });
  return getState();
}

export async function markAllNotificationsRead(): Promise<DyarErpState> {
  await query('update public.notifications set is_read = true where is_read = false');
  return getState();
}

export async function resetDemoData(): Promise<DyarErpState> {
  await query('select public.reset_dyar_demo()');
  return getState();
}
