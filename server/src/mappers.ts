import { moneyFromInput } from './money.js';
import type {
  ApprovalItem,
  DailySiteReport,
  DrawingRequest,
  DyarErpState,
  InspectionRequest,
  Lead,
  LeadFollowUp,
  MaterialRequest,
  NotificationItem,
  ProjectItem,
  SnagItem,
  StaffMember,
  TaskItem,
} from './types.js';

function moneyField(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  try {
    return moneyFromInput(value);
  } catch {
    return null;
  }
}

function isoStamp(value: unknown): string | undefined {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString();
}

export interface ProjectRow {
  id: string;
  uid?: string;
  code: string;
  ar_name: string;
  en_name: string;
  ar_client: string;
  en_client: string;
  ar_pm: string;
  en_pm: string;
  contract: string | number | null;
  revised_contract?: string | number | null;
  cost: string | number | null;
  profit: string | number | null;
  completion: number;
  status: ProjectItem['status'];
  deadline: string;
  created_at?: Date | string;
  updated_at?: Date | string;
}

export interface LeadRow {
  id: string;
  code: string;
  ar_name: string;
  en_name: string;
  phone: string;
  ar_loc: string;
  en_loc: string;
  area: number;
  ar_finish: string;
  en_finish: string;
  ar_emp: string;
  en_emp: string;
  status: Lead['status'];
  follow_up: string;
  created_at?: Date | string;
  updated_at?: Date | string;
}

export interface FollowUpRow {
  id: string;
  code: string;
  lead_id: string;
  follow_date: string;
  ar_note: string;
  en_note: string;
  by_ar: string;
  by_en: string;
  created_at?: Date | string;
}

export interface DrawingRow {
  id: string;
  code: string;
  lead_id: string;
  lead_code?: string;
  ar_client: string;
  en_client: string;
  ar_loc: string;
  en_loc: string;
  types: string[];
  requested_at: string;
  status: DrawingRequest['status'];
  created_at?: Date | string;
  updated_at?: Date | string;
}

export interface ApprovalRow {
  code: string;
  ar_title: string;
  en_title: string;
  ar_desc: string;
  en_desc: string;
  amount: number;
  created_at?: Date | string;
}

export interface IrRow {
  code: string;
  ar_proj: string;
  en_proj: string;
  ar_item: string;
  en_item: string;
  ar_eng: string;
  en_eng: string;
  status: InspectionRequest['status'];
  signed_scan: boolean;
  drawing_ref: string | null;
  snag_reason: string | null;
  reinspection_date: string | null;
  checklist: InspectionRequest['checklist'];
  created_at?: Date | string;
  updated_at?: Date | string;
}

export interface StaffRow {
  code: string;
  ar_name: string;
  en_name: string;
  ar_title: string;
  en_title: string;
  dept: StaffMember['dept'];
  ar_proj: string;
  en_proj: string;
  status: StaffMember['status'];
  check_in: string;
  check_out: string;
  hours: number;
  att_status: StaffMember['attStatus'];
  basic: number;
  site_allow: number;
  incentive: number;
  bonus: number;
  deduct: number;
  pay_status: StaffMember['payStatus'];
  kpi_att: number;
  kpi_qc: number;
  kpi_task: number;
  created_at?: Date | string;
  updated_at?: Date | string;
}

export interface TaskRow {
  code: string;
  ar_title: string;
  en_title: string;
  emp_code: string;
  ar_proj: string;
  en_proj: string;
  deadline: string;
  status: TaskItem['status'];
  created_at?: Date | string;
  updated_at?: Date | string;
}

export interface SnagRow {
  code: string;
  ar_title: string;
  en_title: string;
  ar_proj: string;
  en_proj: string;
  status: SnagItem['status'];
  snag_date: string;
  created_at?: Date | string;
  updated_at?: Date | string;
}

export interface DailyRow {
  code: string;
  ar_proj: string;
  en_proj: string;
  workers: number;
  weather: string;
  activities: string;
  report_date: string;
  created_at?: Date | string;
}

export interface MaterialRow {
  code: string;
  ar_proj: string;
  en_proj: string;
  material: string;
  qty: number;
  request_date: string;
  status: MaterialRequest['status'];
  created_at?: Date | string;
  updated_at?: Date | string;
}

export interface NotificationRow {
  code: string;
  ar_text: string;
  en_text: string;
  time_ar: string;
  time_en: string;
  module: NotificationItem['module'];
  is_read: boolean;
  created_at?: Date | string;
}

function mapProject(row: ProjectRow): ProjectItem {
  return {
    id: row.code,
    arName: row.ar_name,
    enName: row.en_name,
    arClient: row.ar_client,
    enClient: row.en_client,
    arPm: row.ar_pm,
    enPm: row.en_pm,
    contract: moneyField(row.contract),
    revisedContract: moneyField(row.revised_contract ?? row.contract),
    cost: moneyField(row.cost),
    profit: moneyField(row.profit),
    completion: Number(row.completion),
    status: row.status,
    deadline: row.deadline,
    createdAt: isoStamp(row.created_at),
    updatedAt: isoStamp(row.updated_at),
  };
}

function mapFollowUp(row: FollowUpRow): LeadFollowUp {
  return {
    id: row.code,
    date: row.follow_date,
    arNote: row.ar_note,
    enNote: row.en_note,
    byAr: row.by_ar,
    byEn: row.by_en,
    createdAt: isoStamp(row.created_at),
  };
}

function mapLead(row: LeadRow, followUps: LeadFollowUp[]): Lead {
  return {
    id: row.code,
    arName: row.ar_name,
    enName: row.en_name,
    phone: row.phone,
    arLoc: row.ar_loc,
    enLoc: row.en_loc,
    area: Number(row.area),
    arFinish: row.ar_finish,
    enFinish: row.en_finish,
    arEmp: row.ar_emp,
    enEmp: row.en_emp,
    status: row.status,
    followUp: row.follow_up,
    followUps,
    createdAt: isoStamp(row.created_at),
    updatedAt: isoStamp(row.updated_at),
  };
}

function mapDrawing(row: DrawingRow, leadCode: string): DrawingRequest {
  return {
    id: row.code,
    leadId: leadCode,
    arClient: row.ar_client,
    enClient: row.en_client,
    arLoc: row.ar_loc,
    enLoc: row.en_loc,
    types: row.types || [],
    requestedAt: row.requested_at,
    status: row.status,
    createdAt: isoStamp(row.created_at),
    updatedAt: isoStamp(row.updated_at),
  };
}

function mapApproval(row: ApprovalRow): ApprovalItem {
  return {
    id: row.code,
    arTitle: row.ar_title,
    enTitle: row.en_title,
    arDesc: row.ar_desc,
    enDesc: row.en_desc,
    amount: moneyField(row.amount),
    createdAt: isoStamp(row.created_at),
  };
}

function mapIr(row: IrRow): InspectionRequest {
  return {
    id: row.code,
    arProj: row.ar_proj,
    enProj: row.en_proj,
    arItem: row.ar_item,
    enItem: row.en_item,
    arEng: row.ar_eng,
    enEng: row.en_eng,
    status: row.status,
    signedScan: row.signed_scan,
    drawingRef: row.drawing_ref || undefined,
    snagReason: row.snag_reason || undefined,
    reinspectionDate: row.reinspection_date || undefined,
    checklist: Array.isArray(row.checklist) ? row.checklist : [],
    createdAt: isoStamp(row.created_at),
    updatedAt: isoStamp(row.updated_at),
  };
}

function mapStaff(row: StaffRow): StaffMember {
  return {
    id: row.code,
    arName: row.ar_name,
    enName: row.en_name,
    arTitle: row.ar_title,
    enTitle: row.en_title,
    dept: row.dept,
    arProj: row.ar_proj,
    enProj: row.en_proj,
    status: row.status,
    checkIn: row.check_in,
    checkOut: row.check_out,
    hours: Number(row.hours),
    attStatus: row.att_status,
    basic: moneyField(row.basic),
    siteAllow: moneyField(row.site_allow),
    incentive: moneyField(row.incentive),
    bonus: moneyField(row.bonus),
    deduct: moneyField(row.deduct),
    payStatus: row.pay_status,
    kpiAtt: Number(row.kpi_att),
    kpiQc: Number(row.kpi_qc),
    kpiTask: Number(row.kpi_task),
    createdAt: isoStamp(row.created_at),
    updatedAt: isoStamp(row.updated_at),
  };
}

function mapTask(row: TaskRow): TaskItem {
  return {
    id: row.code,
    arTitle: row.ar_title,
    enTitle: row.en_title,
    empId: row.emp_code,
    arProj: row.ar_proj,
    enProj: row.en_proj,
    deadline: row.deadline,
    status: row.status,
    createdAt: isoStamp(row.created_at),
    updatedAt: isoStamp(row.updated_at),
  };
}

function mapSnag(row: SnagRow): SnagItem {
  return {
    id: row.code,
    arTitle: row.ar_title,
    enTitle: row.en_title,
    arProj: row.ar_proj,
    enProj: row.en_proj,
    status: row.status,
    date: row.snag_date,
    createdAt: isoStamp(row.created_at),
    updatedAt: isoStamp(row.updated_at),
  };
}

function mapDaily(row: DailyRow): DailySiteReport {
  return {
    id: row.code,
    arProj: row.ar_proj,
    enProj: row.en_proj,
    workers: Number(row.workers),
    weather: row.weather,
    activities: row.activities,
    date: row.report_date,
    createdAt: isoStamp(row.created_at),
  };
}

function mapMaterial(row: MaterialRow): MaterialRequest {
  return {
    id: row.code,
    arProj: row.ar_proj,
    enProj: row.en_proj,
    material: row.material,
    qty: Number(row.qty),
    date: row.request_date,
    status: row.status,
    createdAt: isoStamp(row.created_at),
    updatedAt: isoStamp(row.updated_at),
  };
}

function mapNotification(row: NotificationRow): NotificationItem {
  return {
    id: row.code,
    arText: row.ar_text,
    enText: row.en_text,
    timeAr: row.time_ar,
    timeEn: row.time_en,
    module: row.module,
    read: row.is_read,
    createdAt: isoStamp(row.created_at),
  };
}

export function assembleState(input: {
  projects: ProjectRow[];
  leads: LeadRow[];
  followUps: FollowUpRow[];
  drawings: DrawingRow[];
  approvals: ApprovalRow[];
  irs: IrRow[];
  staff: StaffRow[];
  tasks: TaskRow[];
  snags: SnagRow[];
  dailyReports: DailyRow[];
  materialRequests: MaterialRow[];
  notifications: NotificationRow[];
}): DyarErpState {
  const followUpsByLead = new Map<string, LeadFollowUp[]>();
  for (const row of input.followUps) {
    const list = followUpsByLead.get(row.lead_id) ?? [];
    list.push(mapFollowUp(row));
    followUpsByLead.set(row.lead_id, list);
  }

  const leadCodeById = new Map(input.leads.map((lead) => [lead.id, lead.code]));

  return {
    approvals: input.approvals.map(mapApproval),
    projects: input.projects.map(mapProject),
    leads: input.leads.map((lead) => mapLead(lead, followUpsByLead.get(lead.id) ?? [])),
    drawingRequests: input.drawings.map((row) =>
      mapDrawing(row, row.lead_code || leadCodeById.get(row.lead_id) || '')
    ),
    irs: input.irs.map(mapIr),
    staff: input.staff.map(mapStaff),
    tasks: input.tasks.map(mapTask),
    snags: input.snags.map(mapSnag),
    dailyReports: input.dailyReports.map(mapDaily),
    materialRequests: input.materialRequests.map(mapMaterial),
    notifications: input.notifications.map(mapNotification),
  };
}
