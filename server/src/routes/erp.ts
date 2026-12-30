import { Router, type Request } from 'express';
import { z } from 'zod';
import { badRequest, gone } from '../errors.js';
import { markDeprecated } from '../http/deprecation.js';
import { asyncRoute, requirePermission } from '../middleware/auth.js';
import * as accounts from '../services/accounts.js';
import * as backup from '../services/backup.js';
import * as erp from '../services/erp.js';
import type { DyarBackup } from '../types.js';

function routeId(req: Request): string {
  const id = req.params.id;
  if (typeof id !== 'string' || !id) {
    throw badRequest('Invalid resource id');
  }
  return id;
}

const router = Router();

const leadSchema = z.object({
  arName: z.string().min(1),
  enName: z.string().min(1),
  phone: z.string().min(1),
  arLoc: z.string().min(1),
  enLoc: z.string().min(1),
  area: z.number().positive(),
  arFinish: z.string().min(1),
  enFinish: z.string().min(1),
  arEmp: z.string().min(1),
  enEmp: z.string().min(1),
  status: z.enum(['new', 'visit', 'drawings', 'negotiation', 'contracted']),
  followUp: z.string().min(1),
});

const drawingSchema = z.object({
  types: z.array(z.string().min(1)).min(1),
});

const followUpSchema = z.object({
  note: z.string().min(1),
});

const convertSchema = z.object({
  managerUserId: z.string().uuid(),
});

const projectSchema = z.object({
  arName: z.string().min(1).optional(),
  enName: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  arClient: z.string().min(1).optional(),
  enClient: z.string().min(1).optional(),
  arPm: z.string().min(1).optional(),
  enPm: z.string().min(1).optional(),
  contract: z.union([z.string(), z.number()]).optional(),
  cost: z.union([z.string(), z.number()]).optional(),
  profit: z.union([z.string(), z.number()]).optional().nullable(),
  completion: z.number().min(0).max(100).optional(),
  status: z.enum(['onTrack', 'delayed', 'atRisk']).optional(),
  deadline: z.string().min(1).optional().nullable(),
  managerUserId: z.string().uuid(),
  customerId: z.string().uuid().optional(),
  unitId: z.string().uuid().optional().nullable(),
  leadId: z.string().optional().nullable(),
}).refine((value) => Boolean(value.customerId || value.leadId), {
  message: 'customerId or leadId is required',
});

const checklistSchema = z.object({
  index: z.number().int().min(0),
  val: z.enum(['pass', 'fail', 'na']),
});

const decideIrSchema = z.object({
  decision: z.enum(['pending', 'approved', 'comments', 'rejected']),
  snagReason: z.string().optional(),
  reinspectionDate: z.string().optional(),
});

const approvalDecideSchema = z.object({
  action: z.enum(['approve', 'modify', 'reject', 'info']),
});

const projectRefFields = {
  projectId: z.string().min(1).optional(),
  arProj: z.string().min(1).optional(),
  enProj: z.string().min(1).optional(),
};

function withProjectRef<T extends z.ZodRawShape>(shape: T) {
  return z.object({ ...shape, ...projectRefFields }).refine(
    (body) => Boolean(body.projectId) || (Boolean(body.arProj) && Boolean(body.enProj)),
    { message: 'projectId is required' }
  );
}

const taskSchema = withProjectRef({
  empId: z.string().min(1),
  title: z.string().min(1),
});

const staffCreateSchema = withProjectRef({
  arName: z.string().trim().min(1),
  enName: z.string().trim().min(1),
  arTitle: z.string().trim().min(1),
  enTitle: z.string().trim().min(1),
  dept: z.enum(['site', 'tech', 'qc', 'sales']),
  status: z.enum(['active', 'onLeave']).optional(),
  basic: z.union([z.string(), z.number()]).optional(),
  siteAllow: z.union([z.string(), z.number()]).optional(),
  incentive: z.union([z.string(), z.number()]).optional(),
  bonus: z.union([z.string(), z.number()]).optional(),
  deduct: z.union([z.string(), z.number()]).optional(),
});

const fieldIrSchema = withProjectRef({
  workItem: z.string().min(1),
  drawingRef: z.string().min(1),
});

const dailySchema = withProjectRef({
  workers: z.number().int().nonnegative(),
  weather: z.string().min(1),
  activities: z.string().min(1),
});

const materialSchema = withProjectRef({
  material: z.string().min(1),
  qty: z.number().positive(),
});

const moduleEnum = z.enum([
  'overview', 'sales', 'tech', 'quotes', 'qc', 'projects', 'field', 'portal', 'procurement',
  'warehouse', 'contractors', 'accounting', 'hr', 'reports', 'tasks', 'settings', 'admin',
]);

const roleEnum = z.enum([
  'ceo', 'superadmin', 'sales_mgr', 'tech_mgr', 'qc_mgr', 'pm', 'site_eng', 'finance_mgr',
]);

const accountSchema = z.object({
  username: z.string().min(2),
  password: z.string().min(6),
  arName: z.string().min(1),
  enName: z.string().min(1),
  email: z.string().optional(),
  phone: z.string().optional(),
  role: roleEnum,
  modules: z.array(moduleEnum).min(1),
  initialsAr: z.string().optional(),
  initialsEn: z.string().optional(),
});

const accountUpdateSchema = accountSchema.partial().extend({
  isActive: z.boolean().optional(),
});

const backupSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string(),
  state: z.object({
    approvals: z.array(z.any()),
    projects: z.array(z.any()),
    leads: z.array(z.any()),
    drawingRequests: z.array(z.any()),
    irs: z.array(z.any()),
    staff: z.array(z.any()),
    tasks: z.array(z.any()),
    snags: z.array(z.any()),
    dailyReports: z.array(z.any()),
    materialRequests: z.array(z.any()),
    notifications: z.array(z.any()),
  }),
  accounts: z.array(z.any()).optional(),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw badRequest(result.error.issues.map((issue) => issue.message).join('; '));
  }
  return result.data;
}

router.get(
  '/state',
  requirePermission('erp.state.read'),
  asyncRoute(async (_req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.json(await erp.getState());
  })
);

router.get(
  '/reports/summary',
  requirePermission('reports.read'),
  asyncRoute(async (_req, res) => {
    res.json(await erp.getReportSummary());
  })
);

router.get(
  '/projects',
  requirePermission('projects.read'),
  asyncRoute(async (req, res) => {
    res.json(await erp.listProjectsPage(req.query as Record<string, unknown>));
  })
);

router.get(
  '/projects/:id',
  requirePermission('projects.read'),
  asyncRoute(async (req, res) => {
    res.json(await erp.getProjectByCode(routeId(req)));
  })
);

router.get(
  '/warehouses/:id',
  requirePermission('inventory.read'),
  asyncRoute(async (req, res) => {
    res.json(await erp.getWarehouseById(routeId(req)));
  })
);

router.post(
  '/approvals/:id/decide',
  requirePermission('approvals.decide'),
  asyncRoute(async (req, res) => {
    const body = parse(approvalDecideSchema, req.body ?? {});
    res.json(await erp.decideApproval(routeId(req), body.action));
  })
);

router.post(
  '/leads',
  requirePermission('leads.create'),
  asyncRoute(async (req, res) => {
    markDeprecated(res, '/api/crm/leads');
    res.status(201).json(await erp.addLead(parse(leadSchema, req.body)));
  })
);

router.put(
  '/leads/:id',
  requirePermission('leads.update'),
  asyncRoute(async () => {
    throw gone('Use PATCH /api/crm/leads/:id', { successor: '/api/crm/leads/:id' });
  })
);

router.delete(
  '/leads/:id',
  requirePermission('leads.archive'),
  asyncRoute(async () => {
    throw gone('Use POST /api/crm/leads/:id/archive', { successor: '/api/crm/leads/:id/archive' });
  })
);

router.post(
  '/leads/:id/drawing-requests',
  requirePermission('drawings.upload'),
  asyncRoute(async (req, res) => {
    const body = parse(drawingSchema, req.body);
    res.status(201).json(await erp.sendDrawingRequest(routeId(req), body.types));
  })
);

router.post(
  '/leads/:id/follow-ups',
  requirePermission('leads.follow_up'),
  asyncRoute(async (req, res) => {
    markDeprecated(res, '/api/crm/leads/:id/follow-ups');
    const body = parse(followUpSchema, req.body);
    res.status(201).json(await erp.addLeadFollowUp(routeId(req), body.note));
  })
);

router.post(
  '/leads/:id/convert',
  requirePermission('projects.create'),
  asyncRoute(async (req, res) => {
    markDeprecated(res, '/api/crm/leads/:id/initialize-project');
    if (req.body && typeof req.body === 'object' && 'pmKey' in req.body && req.body.pmKey != null) {
      throw badRequest('pmKey is removed. Pass managerUserId of an active user.');
    }
    const body = parse(convertSchema, req.body);
    res.json(await erp.convertLeadToProject(routeId(req), body.managerUserId));
  })
);

router.post(
  '/projects',
  requirePermission('projects.create'),
  asyncRoute(async (req, res) => {
    const raw = (req.body || {}) as Record<string, unknown>;
    if (raw.commercialStatus === 'contracted' || raw.commercial_status === 'contracted') {
      throw badRequest('POST /api/projects creates a preliminary project. Confirm a contract with POST /api/crm/leads/:id/confirm-contract');
    }
    res.status(201).json(await erp.createProject(parse(projectSchema, req.body)));
  })
);

router.patch(
  '/irs/:id/checklist',
  requirePermission('quality_control.inspect'),
  asyncRoute(async (req, res) => {
    const body = parse(checklistSchema, req.body);
    res.json(await erp.updateIRChecklist(routeId(req), body.index, body.val));
  })
);

router.post(
  '/irs/:id/decide',
  requirePermission('quality_control.approve'),
  asyncRoute(async (req, res) => {
    const body = parse(decideIrSchema, req.body);
    res.json(await erp.decideIR(routeId(req), body.decision, body.snagReason, body.reinspectionDate));
  })
);

router.patch(
  '/irs/:id/signed-scan',
  requirePermission('quality_control.inspect'),
  asyncRoute(async (req, res) => {
    res.json(await erp.toggleIRSignedScan(routeId(req)));
  })
);

router.post(
  '/irs',
  requirePermission('quality_control.inspect'),
  asyncRoute(async (req, res) => {
    const body = parse(fieldIrSchema, req.body);
    res.status(201).json(
      await erp.submitFieldIR(body.workItem, body.drawingRef, {
        projectId: body.projectId,
        arProj: body.arProj,
        enProj: body.enProj,
      })
    );
  })
);

router.post(
  '/staff',
  requirePermission('hr.create'),
  asyncRoute(async (req, res) => {
    const body = parse(staffCreateSchema, req.body);
    res.status(201).json(await erp.createStaff(body));
  })
);

router.patch(
  '/staff/:id/attendance',
  requirePermission('hr.attendance'),
  asyncRoute(async (req, res) => {
    res.json(await erp.toggleAttendance(routeId(req)));
  })
);

router.patch(
  '/staff/:id/payroll',
  requirePermission('hr.payroll.approve'),
  asyncRoute(async (req, res) => {
    res.json(await erp.approvePayroll(routeId(req)));
  })
);

router.post(
  '/tasks',
  requirePermission('tasks.assign'),
  asyncRoute(async (req, res) => {
    const body = parse(taskSchema, req.body);
    res.status(201).json(
      await erp.assignTask(body.empId, body.title, {
        projectId: body.projectId,
        arProj: body.arProj,
        enProj: body.enProj,
      })
    );
  })
);

router.patch(
  '/tasks/:id/complete',
  requirePermission('tasks.update'),
  asyncRoute(async (req, res) => {
    res.json(await erp.completeTask(routeId(req)));
  })
);

router.post(
  '/daily-reports',
  requirePermission('field.report'),
  asyncRoute(async (req, res) => {
    const body = parse(dailySchema, req.body);
    res.status(201).json(
      await erp.submitDailyReport(body.workers, body.weather, body.activities, {
        projectId: body.projectId,
        arProj: body.arProj,
        enProj: body.enProj,
      })
    );
  })
);

router.patch(
  '/snags/:id/resolve',
  requirePermission('quality_control.inspect'),
  asyncRoute(async (req, res) => {
    res.json(await erp.resolveSnag(routeId(req)));
  })
);

router.post(
  '/material-requests',
  requirePermission('inventory.issue'),
  asyncRoute(async (req, res) => {
    const body = parse(materialSchema, req.body);
    res.status(201).json(
      await erp.submitMaterialRequest(body.material, body.qty, {
        projectId: body.projectId,
        arProj: body.arProj,
        enProj: body.enProj,
      })
    );
  })
);

router.post(
  '/notifications/read-all',
  requirePermission('notifications.manage'),
  asyncRoute(async (_req, res) => {
    res.json(await erp.markAllNotificationsRead());
  })
);

router.post(
  '/reset-demo',
  requirePermission('demo.reset'),
  asyncRoute(async (_req, res) => {
    res.json(await erp.resetDemoData());
  })
);

router.get(
  '/backup',
  requirePermission('backups.export'),
  asyncRoute(async (_req, res) => {
    res.json(await backup.exportBackup());
  })
);

router.post(
  '/backup/import',
  requirePermission('backups.restore'),
  asyncRoute(async (req, res) => {
    const body = parse(backupSchema, req.body);
    res.json(await backup.importBackup(body as DyarBackup));
  })
);

router.post(
  '/data/wipe',
  requirePermission('backups.restore'),
  asyncRoute(async (_req, res) => {
    res.json(await backup.wipeOperationalData());
  })
);

router.get(
  '/accounts',
  requirePermission('users.read'),
  asyncRoute(async (_req, res) => {
    res.json(await accounts.listAccounts());
  })
);

router.post(
  '/accounts',
  requirePermission('users.create'),
  asyncRoute(async (req, res) => {
    res.status(201).json(await accounts.createAccount(parse(accountSchema, req.body)));
  })
);

router.patch(
  '/accounts/:id',
  requirePermission('users.update'),
  asyncRoute(async (req, res) => {
    res.json(await accounts.updateAccount(routeId(req), parse(accountUpdateSchema, req.body)));
  })
);

router.delete(
  '/accounts/:id',
  requirePermission('users.deactivate'),
  asyncRoute(async (req, res) => {
    res.json(await accounts.deleteAccount(routeId(req)));
  })
);

export { router as erpRouter };
