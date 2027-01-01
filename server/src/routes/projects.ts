import { Router, type Request } from 'express';
import { z } from 'zod';
import { asyncRoute } from '../middleware/auth.js';
import { badRequest } from '../errors.js';
import * as projects from '../services/projects.js';

export const projectsRouter = Router();

function routeId(req: Request, name = 'id'): string {
  const value = req.params[name];
  if (typeof value !== 'string' || !value) throw badRequest('Invalid resource id');
  return value;
}

function q(req: Request): Record<string, unknown> {
  return { ...req.query, ...req.body } as Record<string, unknown>;
}

const projectSchema = z
  .object({
    arName: z.string().min(1).optional(),
    enName: z.string().min(1).optional(),
    name: z.string().min(1).optional(),
    managerUserId: z.string().uuid(),
    customerId: z.string().uuid().optional(),
    unitId: z.string().uuid().optional().nullable(),
    leadId: z.string().optional().nullable(),
  })
  .refine((value) => Boolean(value.customerId || value.leadId), {
    message: 'customerId or leadId is required',
  });

const patchProjectSchema = z.object({
  managerUserId: z.string().uuid().optional(),
  plannedStart: z.string().nullable().optional(),
  plannedEnd: z.string().nullable().optional(),
  status: z.enum(['onTrack', 'delayed', 'atRisk']).optional(),
  deadline: z.string().nullable().optional(),
});

const stageSchema = z.object({
  arName: z.string().min(1),
  enName: z.string().min(1),
  responsibleUserId: z.string().uuid().optional(),
  plannedStart: z.string().optional(),
  plannedEnd: z.string().optional(),
  notes: z.string().optional(),
});

const patchStageSchema = z.object({
  arName: z.string().min(1).optional(),
  enName: z.string().min(1).optional(),
  responsibleUserId: z.string().uuid().nullable().optional(),
  plannedStart: z.string().nullable().optional(),
  plannedEnd: z.string().nullable().optional(),
  progress: z.number().min(0).max(100).optional(),
  status: z.enum(['pending', 'in_progress', 'blocked']).optional(),
  blockerNote: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
});

const memberSchema = z.object({
  userId: z.string().uuid(),
  roleCode: z.enum(['pm', 'site_eng', 'tech_mgr', 'qc_mgr']),
});

const taskSchema = z.object({
  title: z.string().min(1),
  assigneeUserId: z.string().uuid().optional(),
  deadline: z.string().min(1),
});

projectsRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    res.json(await projects.listProjectsPage(q(req)));
  })
);

projectsRouter.post(
  '/',
  asyncRoute(async (req, res) => {
    const raw = (req.body || {}) as Record<string, unknown>;
    if (raw.commercialStatus === 'contracted' || raw.commercial_status === 'contracted') {
      throw badRequest(
        'POST /api/projects creates a preliminary project. Confirm a contract with POST /api/crm/leads/:id/confirm-contract'
      );
    }
    res.status(201).json(await projects.createProjectRecord(projectSchema.parse(req.body)));
  })
);

projectsRouter.get(
  '/:id/stages',
  asyncRoute(async (req, res) => {
    res.json(await projects.listStages(routeId(req)));
  })
);

projectsRouter.post(
  '/:id/stages',
  asyncRoute(async (req, res) => {
    res.status(201).json(await projects.createStage(routeId(req), stageSchema.parse(req.body)));
  })
);

projectsRouter.patch(
  '/:id/stages/:stageId',
  asyncRoute(async (req, res) => {
    res.json(await projects.patchStage(routeId(req), routeId(req, 'stageId'), patchStageSchema.parse(req.body)));
  })
);

projectsRouter.post(
  '/:id/stages/:stageId/complete',
  asyncRoute(async (req, res) => {
    res.json(await projects.completeStage(routeId(req), routeId(req, 'stageId')));
  })
);

projectsRouter.post(
  '/:id/stages/:stageId/handover',
  asyncRoute(async (req, res) => {
    res.json(await projects.handoverStage(routeId(req), routeId(req, 'stageId')));
  })
);

projectsRouter.post(
  '/:id/members',
  asyncRoute(async (req, res) => {
    res.status(201).json(await projects.addMember(routeId(req), memberSchema.parse(req.body)));
  })
);

projectsRouter.delete(
  '/:id/members/:memberId',
  asyncRoute(async (req, res) => {
    res.json(await projects.removeMember(routeId(req), routeId(req, 'memberId')));
  })
);

projectsRouter.get(
  '/:id/tasks',
  asyncRoute(async (req, res) => {
    res.json(await projects.listProjectTasks(routeId(req)));
  })
);

projectsRouter.post(
  '/:id/tasks',
  asyncRoute(async (req, res) => {
    res.status(201).json(await projects.createProjectTask(routeId(req), taskSchema.parse(req.body)));
  })
);

projectsRouter.post(
  '/:id/tasks/:taskId/complete',
  asyncRoute(async (req, res) => {
    res.json(await projects.completeProjectTask(routeId(req), routeId(req, 'taskId')));
  })
);

projectsRouter.get(
  '/:id',
  asyncRoute(async (req, res) => {
    res.json(await projects.getProject(routeId(req)));
  })
);

projectsRouter.patch(
  '/:id',
  asyncRoute(async (req, res) => {
    const raw = (req.body || {}) as Record<string, unknown>;
    if ('commercialStatus' in raw || 'commercial_status' in raw || 'contract' in raw || 'cost' in raw || 'profit' in raw) {
      throw badRequest('Commercial status and money fields cannot be patched on a project');
    }
    res.json(await projects.patchProject(routeId(req), patchProjectSchema.parse(req.body)));
  })
);
