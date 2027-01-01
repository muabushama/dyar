export type Lang = 'ar' | 'en';

export interface Timestamped {
  createdAt?: string;
  updatedAt?: string;
}

export type RoleId =
  | 'ceo'
  | 'superadmin'
  | 'sales_mgr'
  | 'tech_mgr'
  | 'qc_mgr'
  | 'pm'
  | 'site_eng'
  | 'finance_mgr';

export type ModuleId =
  | 'overview'
  | 'sales'
  | 'tech'
  | 'quotes'
  | 'qc'
  | 'projects'
  | 'field'
  | 'portal'
  | 'procurement'
  | 'warehouse'
  | 'contractors'
  | 'accounting'
  | 'hr'
  | 'reports'
  | 'tasks'
  | 'settings'
  | 'admin';

export type LeadStatus = 'new' | 'visit' | 'drawings' | 'negotiation' | 'contracted';

export interface LeadFollowUp extends Timestamped {
  id: string;
  date: string;
  arNote: string;
  enNote: string;
  byAr: string;
  byEn: string;
}

export interface Lead extends Timestamped {
  id: string;
  arName: string;
  enName: string;
  phone: string;
  arLoc: string;
  enLoc: string;
  area: number;
  arFinish: string;
  enFinish: string;
  arEmp: string;
  enEmp: string;
  status: LeadStatus;
  followUp: string;
  followUps?: LeadFollowUp[];
}

export interface DrawingRequest extends Timestamped {
  id: string;
  leadId: string;
  arClient: string;
  enClient: string;
  arLoc: string;
  enLoc: string;
  types: string[];
  requestedAt: string;
  status: 'pending' | 'in_review' | 'issued';
}

export interface ApprovalItem extends Timestamped {
  id: string;
  arTitle: string;
  enTitle: string;
  arDesc: string;
  enDesc: string;
  amount: string | number | null;
}

export type ProjectStatus = 'onTrack' | 'delayed' | 'atRisk';

export interface ProjectItem extends Timestamped {
  id: string;
  arName: string;
  enName: string;
  arClient: string;
  enClient: string;
  arPm: string;
  enPm: string;
  contract: string | number | null;
  revisedContract?: string | number | null;
  cost: string | number | null;
  profit: string | number | null;
  completion: number;
  status: ProjectStatus;
  deadline: string;
}

export interface NewProjectInput {
  arName: string;
  enName: string;
  arClient: string;
  enClient: string;
  arPm: string;
  enPm: string;
  managerUserId?: string;
  contract?: string | number;
  cost?: string | number;
  profit?: string | number | null;
  completion?: number;
  status: ProjectStatus;
  deadline?: string | null;
}

export type IRStatus = 'pending' | 'approved' | 'comments' | 'rejected';
export type CheckVal = 'pass' | 'fail' | 'na';

export interface InspectionRequest extends Timestamped {
  id: string;
  arProj: string;
  enProj: string;
  arItem: string;
  enItem: string;
  arEng: string;
  enEng: string;
  status: IRStatus;
  signedScan: boolean;
  drawingRef?: string;
  snagReason?: string;
  reinspectionDate?: string;
  checklist: CheckVal[];
}

export type DeptId = 'site' | 'tech' | 'qc' | 'sales';

export interface NewStaffInput {
  arName: string;
  enName: string;
  arTitle: string;
  enTitle: string;
  dept: DeptId;
  projectId: string;
  status?: 'active' | 'onLeave';
  basic?: string;
  siteAllow?: string;
  incentive?: string;
  bonus?: string;
  deduct?: string;
}

export interface StaffMember extends Timestamped {
  id: string;
  arName: string;
  enName: string;
  arTitle: string;
  enTitle: string;
  dept: DeptId;
  arProj: string;
  enProj: string;
  status: 'active' | 'onLeave';
  checkIn: string;
  checkOut: string;
  hours: number;
  attStatus: 'present' | 'late';
  basic: string | number | null;
  siteAllow: string | number | null;
  incentive: string | number | null;
  bonus: string | number | null;
  deduct: string | number | null;
  payStatus: 'paid' | 'pending';
  kpiAtt: number;
  kpiQc: number;
  kpiTask: number;
}

export interface TaskItem extends Timestamped {
  id: string;
  arTitle: string;
  enTitle: string;
  empId: string;
  arProj: string;
  enProj: string;
  deadline: string;
  status: 'inProgress' | 'done';
}

export interface SnagItem extends Timestamped {
  id: string;
  arTitle: string;
  enTitle: string;
  arProj: string;
  enProj: string;
  status: 'open' | 'resolved';
  date: string;
}

export interface DailySiteReport extends Timestamped {
  id: string;
  arProj: string;
  enProj: string;
  workers: number;
  weather: string;
  activities: string;
  date: string;
}

export interface MaterialRequest extends Timestamped {
  id: string;
  arProj: string;
  enProj: string;
  material: string;
  qty: number;
  date: string;
  status: 'pending' | 'approved';
}

export interface NotificationItem extends Timestamped {
  id: string;
  arText: string;
  enText: string;
  timeAr: string;
  timeEn: string;
  module: ModuleId;
  read: boolean;
}

export interface DyarErpState {
  approvals: ApprovalItem[];
  projects: ProjectItem[];
  leads: Lead[];
  drawingRequests: DrawingRequest[];
  irs: InspectionRequest[];
  staff: StaffMember[];
  tasks: TaskItem[];
  snags: SnagItem[];
  dailyReports: DailySiteReport[];
  materialRequests: MaterialRequest[];
  notifications: NotificationItem[];
}

export interface AppAccount extends Timestamped {
  id: string;
  username: string;
  arName: string;
  enName: string;
  email: string;
  phone: string;
  role: RoleId;
  modules: ModuleId[];
  initialsAr: string;
  initialsEn: string;
  isActive: boolean;
  passwordHash?: string;
}

export interface AuthScope {
  id: string;
  scopeType: string;
  resourceId: string | null;
}

export interface AuthSessionUser {
  id: string;
  username: string;
  arName: string;
  enName: string;
  email: string | null;
  phone: string;
  departmentId: string | null;
  isRoot: boolean;
  mustResetPassword: boolean;
  roles: Array<{ id: string; code: string; arName: string; enName: string }>;
  permissions: string[];
  scopes: AuthScope[];
  lastLoginAt: string | null;
}

export interface DyarBackup {
  version: 1;
  exportedAt: string;
  state: DyarErpState;
  accounts: AppAccount[];
}
