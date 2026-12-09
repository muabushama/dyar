import { Router, type Request } from 'express';
import { z } from 'zod';
import { badRequest } from '../errors.js';
import * as erp from '../services/erp.js';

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
  pmKey: z.string().min(1),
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

const taskSchema = z.object({
  empId: z.string().min(1),
  title: z.string().min(1),
  arProj: z.string().min(1),
  enProj: z.string().min(1),
});

const fieldIrSchema = z.object({
  workItem: z.string().min(1),
  drawingRef: z.string().min(1),
});

const dailySchema = z.object({
  workers: z.number().int().nonnegative(),
  weather: z.string().min(1),
  activities: z.string().min(1),
});

const materialSchema = z.object({
  material: z.string().min(1),
  qty: z.number().positive(),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw badRequest(result.error.issues.map((issue) => issue.message).join('; '));
  }
  return result.data;
}

router.get('/state', async (_req, res) => {
  res.json(await erp.getState());
});

router.post('/approvals/:id/decide', async (req, res) => {
  res.json(await erp.decideApproval(routeId(req)));
});

router.post('/leads', async (req, res) => {
  res.status(201).json(await erp.addLead(parse(leadSchema, req.body)));
});

router.post('/leads/:id/drawing-requests', async (req, res) => {
  const body = parse(drawingSchema, req.body);
  res.status(201).json(await erp.sendDrawingRequest(routeId(req), body.types));
});

router.post('/leads/:id/follow-ups', async (req, res) => {
  const body = parse(followUpSchema, req.body);
  res.status(201).json(await erp.addLeadFollowUp(routeId(req), body.note));
});

router.post('/leads/:id/convert', async (req, res) => {
  const body = parse(convertSchema, req.body);
  res.json(await erp.convertLeadToProject(routeId(req), body.pmKey));
});

router.patch('/irs/:id/checklist', async (req, res) => {
  const body = parse(checklistSchema, req.body);
  res.json(await erp.updateIRChecklist(routeId(req), body.index, body.val));
});

router.post('/irs/:id/decide', async (req, res) => {
  const body = parse(decideIrSchema, req.body);
  res.json(await erp.decideIR(routeId(req), body.decision, body.snagReason, body.reinspectionDate));
});

router.patch('/irs/:id/signed-scan', async (req, res) => {
  res.json(await erp.toggleIRSignedScan(routeId(req)));
});

router.post('/irs', async (req, res) => {
  const body = parse(fieldIrSchema, req.body);
  res.status(201).json(await erp.submitFieldIR(body.workItem, body.drawingRef));
});

router.patch('/staff/:id/attendance', async (req, res) => {
  res.json(await erp.toggleAttendance(routeId(req)));
});

router.patch('/staff/:id/payroll', async (req, res) => {
  res.json(await erp.approvePayroll(routeId(req)));
});

router.post('/tasks', async (req, res) => {
  const body = parse(taskSchema, req.body);
  res.status(201).json(await erp.assignTask(body.empId, body.title, body.arProj, body.enProj));
});

router.patch('/tasks/:id/complete', async (req, res) => {
  res.json(await erp.completeTask(routeId(req)));
});

router.post('/daily-reports', async (req, res) => {
  const body = parse(dailySchema, req.body);
  res.status(201).json(await erp.submitDailyReport(body.workers, body.weather, body.activities));
});

router.patch('/snags/:id/resolve', async (req, res) => {
  res.json(await erp.resolveSnag(routeId(req)));
});

router.post('/material-requests', async (req, res) => {
  const body = parse(materialSchema, req.body);
  res.status(201).json(await erp.submitMaterialRequest(body.material, body.qty));
});

router.post('/notifications/read-all', async (_req, res) => {
  res.json(await erp.markAllNotificationsRead());
});

router.post('/reset-demo', async (_req, res) => {
  res.json(await erp.resetDemoData());
});

export { router as erpRouter };
